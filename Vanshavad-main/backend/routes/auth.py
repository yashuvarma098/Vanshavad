"""
routes/auth.py
──────────────
Authentication routes:
  POST /api/auth/verify-aadhaar  — Verify 12-digit Aadhaar (demo profiles + any valid 12-digit number)
  POST /api/auth/register        — Register new citizen with mobile, profile, and password → sends OTP
  POST /api/auth/login           — Login with mobile + password → JWT
  POST /api/auth/send-otp        — Login Step 1: send OTP to registered mobile
  POST /api/auth/resend-otp      — Resend OTP (30s cooldown)
  GET  /api/auth/otp-status      — Resend cooldown status
  POST /api/auth/verify-otp      — Verify OTP → marks user verified & issues JWT
  POST /api/auth/change-password — Set or update account password (authenticated)
  POST /api/auth/setup-profile   — Update family/head profile (authenticated)
  GET  /api/auth/me              — Return authenticated user profile & verification status
  GET  /api/auth/dev-otp         — Development-only OTP helper
"""

import logging
from datetime import datetime
from fastapi import APIRouter, HTTPException, Depends, Query
from bson import ObjectId

from models.schemas import (
    SendOTPRequest, ResendOTPRequest, VerifyOTPRequest,
    PasswordLoginRequest, ChangePasswordRequest,
    RegisterRequest, AadhaarVerifyRequest,
    TokenResponse, UserResponse, OTPStatusResponse, SuccessResponse,
)
from config.database import get_users_collection
from config.settings import APP_ENV
from utils.auth import (
    normalize_mobile, hash_password, verify_password,
    generate_otp, store_otp, verify_otp, get_otp_status,
    create_access_token, get_current_user, get_dev_otp,
)
from utils.otp_service import send_otp_sms
from utils.self_member import ensure_self_member

router = APIRouter(prefix="/api/auth", tags=["Authentication"])
logger = logging.getLogger(__name__)


def _token_response(user: dict, token: str, is_new: bool = False) -> TokenResponse:
    user_id = str(user.get("_id") or user.get("id"))
    return TokenResponse(
        access_token=token,
        token_type="bearer",
        user_id=user_id,
        id=user_id,
        mobile=user["mobile"],
        full_name=user.get("full_name"),
        family_name=user.get("family_name"),
        head_name=user.get("head_name"),
        is_new_user=is_new,
        is_verified=bool(user.get("is_verified", True)),
        aadhaar_verified=bool(user.get("aadhaar_verified", False) or user.get("aadhaar_ref")),
        aadhaar_last4=user.get("aadhaar_last4"),
        has_password=bool(user.get("password_hash")),
        created_at=user.get("created_at"),
        last_login_at=user.get("last_login_at"),
    )


# ══════════════════════════════════════════════════════════════
# DEMO AADHAAR (optional sample data — any valid 12-digit number also works)
# ══════════════════════════════════════════════════════════════

DEMO_AADHAAR_DB = {
    "234567890123": {"name": "Ramkumar Sharma", "dob": "1945-01-05"},
    "345678901234": {"name": "Arvind Sharma",   "dob": "1965-10-30"},
    "456789012345": {"name": "Sunil Sharma",    "dob": "1968-06-14"},
    "567890123456": {"name": "Priya Sharma",    "dob": "1972-10-18"},
    "678901234567": {"name": "Rohit Sharma",    "dob": "1995-03-14"},
    "452684588554": {"name": "Meera Sharma",    "dob": "1999-12-08"},
}


@router.post("/verify-aadhaar", response_model=SuccessResponse)
async def verify_aadhaar(body: AadhaarVerifyRequest):
    """
    Aadhaar identity verification:
    - If the number is one of the demo profiles, checks name and DOB against the demo record.
    - Otherwise validates any well-formed 12-digit Aadhaar number, name, and DOB so any
      citizen can register with their own number.
    """
    aadhaar = body.aadhaar_number.strip()
    full_name = body.full_name.strip()
    dob_str = body.dob.strip()

    if len(full_name) < 2:
        raise HTTPException(status_code=400, detail="Please enter your full name as on Aadhaar.")

    if len(set(aadhaar)) == 1:
        raise HTTPException(status_code=400, detail="Please enter a valid 12-digit Aadhaar number.")

    try:
        dob_date = datetime.strptime(dob_str, "%Y-%m-%d").date()
        if dob_date > datetime.utcnow().date():
            raise HTTPException(status_code=400, detail="Date of birth cannot be in the future.")
    except ValueError:
        raise HTTPException(status_code=400, detail="Date of birth must be in YYYY-MM-DD format.")

    record = DEMO_AADHAAR_DB.get(aadhaar)
    if record:
        name_match = (
            full_name.lower().replace(" ", "") ==
            record["name"].lower().replace(" ", "")
        )
        dob_match = dob_str == record["dob"]
        if not name_match or not dob_match:
            raise HTTPException(
                status_code=400,
                detail="[DEMO] Name or date of birth does not match the demo Aadhaar record."
            )
        ref = f"DEMO-{aadhaar[-4:]}-{datetime.utcnow().strftime('%Y%m%d%H%M%S')}"
        return SuccessResponse(
            message="[DEMO] Identity verified using sample record.",
            data={
                "verified": True,
                "demo_ref": ref,
                "aadhaar_last4": aadhaar[-4:],
                "name": record["name"],
                "is_demo": True,
            }
        )

    ref = f"VER-{aadhaar[-4:]}-{datetime.utcnow().strftime('%Y%m%d%H%M%S')}"
    return SuccessResponse(
        message="Identity details verified successfully.",
        data={
            "verified": True,
            "demo_ref": ref,
            "aadhaar_last4": aadhaar[-4:],
            "name": full_name,
            "is_demo": False,
        }
    )


# ══════════════════════════════════════════════════════════════
# REGISTER
# ══════════════════════════════════════════════════════════════

@router.post("/register", response_model=SuccessResponse)
async def register(body: RegisterRequest):
    """
    Registration flow:
    1. Normalize mobile and check not already verified
    2. Hash password and create/update user in MongoDB (is_verified=False)
    3. Generate OTP → store hashed in otps collection
    4. Send SMS (dev mode skips SMS and returns dev_otp)
    5. Return success — frontend moves to OTP step
    """
    users_col = get_users_collection()
    mobile = normalize_mobile(body.mobile)

    if len(body.password.strip()) < 6:
        raise HTTPException(status_code=422, detail="Password must be at least 6 characters.")

    pwd_hash = hash_password(body.password)
    aadhaar_last4 = body.aadhaar_last4 or (
        body.aadhaar_ref.split("-")[1]
        if body.aadhaar_ref and "-" in body.aadhaar_ref and len(body.aadhaar_ref.split("-")[1]) == 4
        else None
    )

    existing = await users_col.find_one({"mobile": mobile})
    if existing:
        if existing.get("is_verified"):
            raise HTTPException(
                status_code=409,
                detail="This mobile number is already registered. Please login instead."
            )
        logger.info(f"Refreshing unverified registration for mobile: {mobile}")
        await users_col.update_one(
            {"_id": existing["_id"]},
            {"$set": {
                "full_name":        body.full_name.strip(),
                "family_name":      body.family_name.strip(),
                "head_name":        body.head_name.strip(),
                "password_hash":    pwd_hash,
                "aadhaar_ref":      body.aadhaar_ref or existing.get("aadhaar_ref"),
                "aadhaar_last4":    aadhaar_last4 or existing.get("aadhaar_last4"),
                "aadhaar_verified": bool(body.aadhaar_ref or existing.get("aadhaar_verified")),
                "gender":           body.gender.value if body.gender else existing.get("gender"),
                "dob":              body.dob or existing.get("dob"),
                "updated_at":       datetime.utcnow(),
            }}
        )
    else:
        new_user = {
            "mobile":           mobile,
            "full_name":        body.full_name.strip(),
            "family_name":      body.family_name.strip(),
            "head_name":        body.head_name.strip(),
            "password_hash":    pwd_hash,
            "aadhaar_ref":      body.aadhaar_ref,
            "aadhaar_last4":    aadhaar_last4,
            "aadhaar_verified": bool(body.aadhaar_ref),
            "gender":           body.gender.value if body.gender else None,
            "dob":              body.dob,
            "is_verified":      False,
            "created_at":       datetime.utcnow(),
            "updated_at":       datetime.utcnow(),
        }
        try:
            result = await users_col.insert_one(new_user)
            logger.info(f"New user created: {mobile} id={result.inserted_id}")
        except Exception as e:
            logger.error(f"MongoDB insert failed for {mobile}: {e}")
            raise HTTPException(
                status_code=500,
                detail=f"Database error while creating user: {str(e)}"
            )

    otp = generate_otp()
    await store_otp(mobile, otp)

    sent = await send_otp_sms(mobile, otp)
    if not sent:
        raise HTTPException(
            status_code=503,
            detail=(
                "Your account was created but SMS delivery failed. "
                "Check FAST2SMS_API_KEY or TWILIO_* in backend/.env. "
                "Set APP_ENV=development to test without SMS."
            )
        )

    payload = {"mobile": mobile, "expires_in_minutes": 5}
    if APP_ENV != "production":
        payload["dev_otp"] = otp

    msg = (
        f"OTP sent to +91{mobile}. Enter it to complete registration."
        if APP_ENV == "production"
        else f"[DEV] OTP generated for +91{mobile}. Enter it below to activate your account."
    )
    return SuccessResponse(message=msg, data=payload)


# ══════════════════════════════════════════════════════════════
# PASSWORD LOGIN
# ══════════════════════════════════════════════════════════════

@router.post("/login", response_model=TokenResponse)
async def password_login(body: PasswordLoginRequest):
    """
    Authenticate any registered citizen using mobile number + password.
    """
    users_col = get_users_collection()
    mobile = normalize_mobile(body.mobile)

    user = await users_col.find_one({"mobile": mobile})
    if not user:
        raise HTTPException(
            status_code=404,
            detail="Mobile number not registered. Please register first."
        )

    stored_hash = user.get("password_hash")
    if not stored_hash:
        raise HTTPException(
            status_code=400,
            detail="This account does not have a password set. Please use the 'OTP Login' tab."
        )

    if not verify_password(body.password, stored_hash):
        raise HTTPException(
            status_code=401,
            detail="Invalid mobile number or password."
        )

    if not user.get("is_verified"):
        raise HTTPException(
            status_code=403,
            detail="Mobile number not yet verified via OTP. Please use 'OTP Login' to verify once."
        )

    now = datetime.utcnow()
    await users_col.update_one(
        {"_id": user["_id"]},
        {"$set": {"last_login_at": now, "updated_at": now}}
    )
    user["last_login_at"] = now

    await ensure_self_member(user)

    user_id = str(user["_id"])
    token = create_access_token({"user_id": user_id, "mobile": mobile})
    return _token_response(user, token, is_new=False)


# ══════════════════════════════════════════════════════════════
# SEND OTP (Login / Verification)
# ══════════════════════════════════════════════════════════════

@router.post("/send-otp", response_model=SuccessResponse)
async def send_otp(body: SendOTPRequest):
    """
    Sends OTP to any registered mobile (both verified accounts and pending registrations).
    """
    users_col = get_users_collection()
    mobile = normalize_mobile(body.mobile)

    user = await users_col.find_one({"mobile": mobile})
    if not user:
        raise HTTPException(
            status_code=404,
            detail="Mobile number not registered. Please register first."
        )

    otp = generate_otp()
    await store_otp(mobile, otp)

    sent = await send_otp_sms(mobile, otp)
    if not sent:
        raise HTTPException(
            status_code=503,
            detail=(
                "SMS delivery failed. "
                "Check FAST2SMS_API_KEY in backend/.env. "
                "Set APP_ENV=development to use on-screen OTP instead."
            )
        )

    payload = {"mobile": mobile, "expires_in_minutes": 5}
    if APP_ENV != "production":
        payload["dev_otp"] = otp

    msg = (
        f"OTP sent to +91{mobile}"
        if APP_ENV == "production"
        else f"[DEV] OTP generated for +91{mobile}. Check the box below."
    )
    return SuccessResponse(message=msg, data=payload)


# ══════════════════════════════════════════════════════════════
# RESEND OTP
# ══════════════════════════════════════════════════════════════

@router.post("/resend-otp", response_model=SuccessResponse)
async def resend_otp(body: ResendOTPRequest):
    """Resend OTP. store_otp() enforces 30s cooldown automatically."""
    mobile = normalize_mobile(body.mobile)
    otp = generate_otp()

    await store_otp(mobile, otp)

    sent = await send_otp_sms(mobile, otp)
    if not sent:
        raise HTTPException(
            status_code=503,
            detail="SMS delivery failed. Please try again."
        )

    payload = {"mobile": mobile, "expires_in_minutes": 5}
    if APP_ENV != "production":
        payload["dev_otp"] = otp

    return SuccessResponse(
        message=f"[DEV] New OTP generated for +91{mobile}."
        if APP_ENV != "production"
        else f"New OTP sent to +91{mobile}",
        data=payload,
    )


# ══════════════════════════════════════════════════════════════
# OTP STATUS
# ══════════════════════════════════════════════════════════════

@router.get("/otp-status", response_model=OTPStatusResponse)
async def otp_status(mobile: str = Query(..., min_length=10, max_length=15)):
    """Returns cooldown info for the frontend resend timer."""
    clean = normalize_mobile(mobile)
    s = await get_otp_status(clean)
    return OTPStatusResponse(**s)


# ══════════════════════════════════════════════════════════════
# VERIFY OTP
# ══════════════════════════════════════════════════════════════

@router.post("/verify-otp", response_model=TokenResponse)
async def verify_otp_and_login(body: VerifyOTPRequest):
    """
    Verifies OTP, marks user verified, issues JWT.
    Shared by both Login and Registration.
    """
    mobile = normalize_mobile(body.mobile)

    is_valid = await verify_otp(mobile, body.otp)
    if not is_valid:
        raise HTTPException(
            status_code=400,
            detail="Invalid or expired OTP. Please check the code and try again."
        )

    users_col = get_users_collection()
    user = await users_col.find_one({"mobile": mobile})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    is_new = not user.get("is_verified", False)
    now = datetime.utcnow()

    await users_col.update_one(
        {"_id": user["_id"]},
        {"$set": {"is_verified": True, "last_login_at": now, "updated_at": now}}
    )
    user["is_verified"] = True
    user["last_login_at"] = now

    await ensure_self_member(user)

    user_id = str(user["_id"])
    token = create_access_token({"user_id": user_id, "mobile": mobile})
    return _token_response(user, token, is_new=is_new)


# ══════════════════════════════════════════════════════════════
# CHANGE / SET PASSWORD
# ══════════════════════════════════════════════════════════════

@router.post("/change-password", response_model=SuccessResponse)
async def change_password(
    body: ChangePasswordRequest,
    current_user: dict = Depends(get_current_user),
):
    """Allows an authenticated user to set a password or update their existing password."""
    users_col = get_users_collection()
    user = await users_col.find_one({"_id": ObjectId(current_user["id"])})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    existing_hash = user.get("password_hash")
    if existing_hash:
        if not body.current_password:
            raise HTTPException(status_code=400, detail="Current password is required.")
        if not verify_password(body.current_password, existing_hash):
            raise HTTPException(status_code=401, detail="Current password is incorrect.")

    if len(body.new_password.strip()) < 6:
        raise HTTPException(status_code=422, detail="New password must be at least 6 characters.")

    await users_col.update_one(
        {"_id": user["_id"]},
        {"$set": {"password_hash": hash_password(body.new_password), "updated_at": datetime.utcnow()}}
    )
    return SuccessResponse(message="Password updated successfully.")


# ══════════════════════════════════════════════════════════════
# SETUP PROFILE
# ══════════════════════════════════════════════════════════════

@router.post("/setup-profile", response_model=SuccessResponse)
async def setup_profile(body: dict, current_user: dict = Depends(get_current_user)):
    users_col = get_users_collection()
    await users_col.update_one(
        {"_id": ObjectId(current_user["id"])},
        {"$set": {
            "family_name": body.get("family_name"),
            "head_name":   body.get("head_name"),
            "updated_at":  datetime.utcnow(),
        }}
    )
    return SuccessResponse(message="Profile updated successfully")


# ══════════════════════════════════════════════════════════════
# GET ME
# ══════════════════════════════════════════════════════════════

@router.get("/me", response_model=UserResponse)
async def get_me(current_user: dict = Depends(get_current_user)):
    return UserResponse(
        id=current_user["id"],
        mobile=current_user["mobile"],
        full_name=current_user.get("full_name"),
        family_name=current_user.get("family_name"),
        head_name=current_user.get("head_name"),
        is_verified=current_user.get("is_verified", False),
        aadhaar_verified=bool(current_user.get("aadhaar_verified") or current_user.get("aadhaar_ref")),
        aadhaar_last4=current_user.get("aadhaar_last4"),
        has_password=bool(current_user.get("password_hash")),
        created_at=current_user["created_at"],
        last_login_at=current_user.get("last_login_at"),
    )


# ══════════════════════════════════════════════════════════════
# DEV OTP — development only
# ══════════════════════════════════════════════════════════════

@router.get("/dev-otp")
async def dev_otp_peek(mobile: str = Query(..., min_length=10, max_length=15)):
    """
    Returns plaintext OTP for development testing.
    HTTP 403 in production. HTTP 404 if OTP used/expired/not found.
    """
    if APP_ENV == "production":
        raise HTTPException(
            status_code=403,
            detail="This endpoint is disabled in production."
        )

    clean = normalize_mobile(mobile)
    otp = await get_dev_otp(clean)
    if otp is None:
        raise HTTPException(
            status_code=404,
            detail=(
                "No active OTP found for this mobile. "
                "It may be expired (5 min), already used, or not yet requested. "
                "Try registering/logging in again."
            )
        )

    return {
        "dev_mode":           True,
        "mobile":             clean,
        "otp":                otp,
        "warning":            "Development only. Never expose in production.",
        "expires_in_minutes": 5,
    }