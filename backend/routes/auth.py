"""
routes/auth.py
──────────────
FIXES:
  1. register() no longer rolls back user on SMS failure in dev mode
     (dev mode always succeeds anyway after otp_service.py fix)
  2. Exact error detail from exception now returned to frontend
     instead of generic "Registration failed"
  3. send-otp login route returns clearer errors
  4. All existing endpoints unchanged
"""

import logging
from datetime import datetime
from fastapi import APIRouter, HTTPException, status, Depends, Query
from bson import ObjectId

from models.schemas import (
    SendOTPRequest, ResendOTPRequest, VerifyOTPRequest,
    RegisterRequest, AadhaarVerifyRequest, LoginPasswordRequest,
    TokenResponse, UserResponse, OTPStatusResponse, SuccessResponse,
)
from config.database import get_users_collection
from config.settings import APP_ENV
from utils.auth import (
    generate_otp, store_otp, verify_otp, get_otp_status,
    create_access_token, get_current_user, get_dev_otp,
)
from utils.otp_service import send_otp_sms
from utils.self_member import ensure_self_member
from utils.tree_scope import ensure_default_tree
from utils.passwords import hash_password, verify_password, DUMMY_HASH
from pymongo.errors import DuplicateKeyError

router = APIRouter(prefix="/api/auth", tags=["Authentication"])
logger = logging.getLogger(__name__)


def _ser(user: dict) -> dict:
    user["id"] = str(user["_id"])
    del user["_id"]
    return user


# ══════════════════════════════════════════════════════════════
# DEMO AADHAAR (synthetic data only — NOT UIDAI)
# ══════════════════════════════════════════════════════════════

DEMO_AADHAAR_DB = {
    "234567890123": {"name": "Ramkumar Sharma", "dob": "1945-01-05"},
    "345678901234": {"name": "Arvind Sharma",   "dob": "1965-10-30"},
    "456789012345": {"name": "Sunil Sharma",    "dob": "1968-06-14"},
    "567890123456": {"name": "Priya Sharma",    "dob": "1972-10-18"},
    "678901234567": {"name": "Rohit Sharma",    "dob": "1995-03-14"},
    "452684588554": {"name": "Meera Sharma",    "dob": "1999-12-08"},
    "789012345678": {"name": "Ravindra Jogelar", "dob": "1979-06-24"},
}


@router.post("/verify-aadhaar", response_model=SuccessResponse)
async def verify_aadhaar(body: AadhaarVerifyRequest):
    """
    DEMO Aadhaar verification — synthetic data only.
    NOT connected to UIDAI or any real government database.
    """
    record = DEMO_AADHAAR_DB.get(body.aadhaar_number)
    if not record:
        raise HTTPException(
            status_code=400,
            detail="[DEMO] Aadhaar number not found. Use one of the demo numbers shown on the page."
        )

    name_match = (
        body.full_name.strip().lower().replace(" ", "") ==
        record["name"].lower().replace(" ", "")
    )
    dob_match = body.dob == record["dob"]

    if not name_match or not dob_match:
        raise HTTPException(
            status_code=400,
            detail="[DEMO] Name or date of birth does not match the synthetic Aadhaar record."
        )

    demo_ref = f"DEMO-{body.aadhaar_number[-4:]}-{datetime.utcnow().strftime('%Y%m%d%H%M%S')}"
    return SuccessResponse(
        message="[DEMO] Identity verified using synthetic data.",
        data={
            "verified": True,
            "demo_ref": demo_ref,
            "name":     record["name"],
            "note":     "This is demo verification only. Not connected to UIDAI."
        }
    )


# ══════════════════════════════════════════════════════════════
# REGISTER
# ══════════════════════════════════════════════════════════════

@router.post("/register", response_model=SuccessResponse)
async def register(body: RegisterRequest):
    """
    Registration flow:
    1. Check mobile not already registered
    2. Create user in MongoDB (is_verified=False)
    3. Generate OTP → store hashed in otps collection
    4. Send SMS (in dev mode: always succeeds, OTP stored for /dev-otp)
    5. Return success — frontend moves to OTP step

    FIX: No longer deletes user on SMS failure.
    In dev mode, send_otp_sms() always returns True.
    In production, if SMS fails we raise 503 but keep the user document
    so they can retry without re-registering.
    """
    users_col = get_users_collection()

    # Validate mobile format
    mobile = body.mobile.strip()
    if not mobile.isdigit() or len(mobile) != 10:
        raise HTTPException(
            status_code=422,
            detail="Mobile number must be exactly 10 digits."
        )

    # Derived / normalised values (family_name and head_name are optional now)
    full_name   = body.full_name.strip()
    _parts      = full_name.split()
    family_name = (body.family_name or (_parts[-1] if len(_parts) > 1 else full_name)).strip()
    head_name   = (body.head_name or full_name).strip()
    email       = str(body.email).strip().lower() if body.email else None
    pw_hash     = hash_password(body.password) if body.password else None

    # Another VERIFIED account already uses this email?
    if email and await users_col.find_one({"email": email, "is_verified": True, "mobile": {"$ne": mobile}}):
        raise HTTPException(status_code=409,
                            detail="This email is already registered. Please login or use another email.")

    # Check duplicate mobile
    existing = await users_col.find_one({"mobile": mobile})
    if existing:
        if existing.get("is_verified"):
            raise HTTPException(
                status_code=409,
                detail="This mobile number is already registered. Please login instead."
            )
        else:
            # Unverified user from previous attempt — refresh details, resend OTP
            logger.info(f"Resending OTP to unverified user: {mobile}")
            await users_col.update_one(
                {"_id": existing["_id"]},
                {"$set": {
                    "full_name":   full_name,
                    "family_name": family_name,
                    "head_name":   head_name,
                    "gender":      body.gender.value if body.gender else existing.get("gender"),
                    "dob":         body.dob or existing.get("dob"),
                    "email":       email or existing.get("email"),
                    "password_hash": pw_hash or existing.get("password_hash"),
                    "aadhaar_ref": body.aadhaar_ref or existing.get("aadhaar_ref"),
                    "aadhaar_verified": bool(body.aadhaar_ref or existing.get("aadhaar_ref")),
                    "updated_at":  datetime.utcnow(),
                }}
            )
            otp  = generate_otp()
            try:
                await store_otp(mobile, otp)
            except HTTPException as e:
                raise e
            sent = await send_otp_sms(mobile, otp)
            if not sent:
                raise HTTPException(
                    status_code=503,
                    detail=(
                        "SMS delivery failed. "
                        "Check your FAST2SMS_API_KEY in backend/.env "
                        "or set APP_ENV=development for testing without SMS."
                    )
                )
            return SuccessResponse(
                message=f"OTP resent to +91{mobile}. Enter it to complete registration.",
                data={"mobile": mobile, "expires_in_minutes": 5}
            )

    # Create new user document
    new_user = {
        "mobile":      mobile,
        "full_name":   full_name,
        "family_name": family_name,
        "head_name":   head_name,
        "email":       email,
        "email_verified": False,            # only the mobile number is verified (by OTP)
        "password_hash":  pw_hash,
        "aadhaar_ref": body.aadhaar_ref,    # None when the user chose "Skip for Now"
        "aadhaar_verified": bool(body.aadhaar_ref),
        "gender":      body.gender.value if body.gender else None,
        "dob":         body.dob,
        "is_verified": False,
        "created_at":  datetime.utcnow(),
        "updated_at":  datetime.utcnow(),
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

    # Generate and store OTP
    otp = generate_otp()
    try:
        await store_otp(mobile, otp)
    except HTTPException as e:
        raise e
    except Exception as e:
        logger.error(f"store_otp failed for {mobile}: {e}")
        raise HTTPException(
            status_code=500,
            detail=f"Failed to store OTP: {str(e)}"
        )

    # Send SMS (dev mode always returns True)
    sent = await send_otp_sms(mobile, otp)
    if not sent:
        # Production SMS failure — keep user, raise 503 with helpful message
        raise HTTPException(
            status_code=503,
            detail=(
                "Your account was created but SMS delivery failed. "
                "Check FAST2SMS_API_KEY or TWILIO_* in backend/.env. "
                "Set APP_ENV=development to test without SMS."
            )
        )

    msg = (
        f"OTP sent to +91{mobile}. Enter it to complete registration."
        if APP_ENV == "production"
        else f"[DEV] OTP generated for +91{mobile}. Check the yellow box on screen."
    )

    return SuccessResponse(
        message=msg,
        data={"mobile": mobile, "expires_in_minutes": 5}
    )


# ══════════════════════════════════════════════════════════════
# SEND OTP (Login)
# ══════════════════════════════════════════════════════════════

@router.post("/send-otp", response_model=SuccessResponse)
async def send_otp(body: SendOTPRequest):
    """
    Login Step 1 — sends OTP to registered mobile.
    FIX: better error messages, returns exact failure reason.
    """
    users_col = get_users_collection()
    mobile    = body.mobile.strip()

    user = await users_col.find_one({"mobile": mobile})
    if not user:
        raise HTTPException(
            status_code=404,
            detail="Mobile number not registered. Please register first."
        )

    if not user.get("is_verified"):
        raise HTTPException(
            status_code=403,
            detail="Account not yet verified. Please complete registration first."
        )

    otp = generate_otp()
    try:
        await store_otp(mobile, otp)
    except HTTPException as e:
        raise e
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to generate OTP: {str(e)}")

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

    msg = (
        f"OTP sent to +91{mobile}"
        if APP_ENV == "production"
        else f"[DEV] OTP generated for +91{mobile}. Check the yellow box on screen."
    )

    return SuccessResponse(
        message=msg,
        data={"mobile": mobile, "expires_in_minutes": 5}
    )


# ══════════════════════════════════════════════════════════════
# RESEND OTP
# ══════════════════════════════════════════════════════════════

@router.post("/resend-otp", response_model=SuccessResponse)
async def resend_otp(body: ResendOTPRequest):
    """
    Resend OTP. store_otp() enforces 30s cooldown automatically.
    """
    mobile = body.mobile.strip()
    otp    = generate_otp()

    try:
        await store_otp(mobile, otp)
    except HTTPException as e:
        raise e

    sent = await send_otp_sms(mobile, otp)
    if not sent:
        raise HTTPException(
            status_code=503,
            detail="SMS delivery failed. Please try again."
        )

    return SuccessResponse(
        message=f"[DEV] New OTP generated for +91{mobile}. Check the yellow box."
        if APP_ENV != "production"
        else f"New OTP sent to +91{mobile}"
    )


# ══════════════════════════════════════════════════════════════
# OTP STATUS
# ══════════════════════════════════════════════════════════════

@router.get("/otp-status", response_model=OTPStatusResponse)
async def otp_status(mobile: str = Query(..., min_length=10, max_length=10)):
    """Returns cooldown info for the frontend resend timer."""
    s = await get_otp_status(mobile)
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
    mobile = body.mobile.strip()

    is_valid = await verify_otp(mobile, body.otp)
    if not is_valid:
        raise HTTPException(
            status_code=400,
            detail="Invalid or expired OTP. Please check the code and try again."
        )

    users_col = get_users_collection()
    user      = await users_col.find_one({"mobile": mobile})

    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    is_new = not user.get("is_verified", False)

    try:
        await users_col.update_one(
            {"_id": user["_id"]},
            {"$set": {"is_verified": True, "updated_at": datetime.utcnow()}}
        )
    except DuplicateKeyError:
        raise HTTPException(
            status_code=409,
            detail="This email was registered by another verified account in the meantime. "
                   "Please register again with a different email."
        )

    # The user becomes the ROOT of their family tree (created once, reused later)
    await ensure_self_member({**user, "is_verified": True})
    await ensure_default_tree({**user, "id": str(user["_id"])})   # every account has its own main tree

    user_id = str(user["_id"])
    token   = create_access_token({"user_id": user_id, "mobile": mobile})

    return TokenResponse(
        access_token=token,
        token_type="bearer",
        user_id=user_id,
        mobile=mobile,
        full_name=user.get("full_name"),
        family_name=user.get("family_name"),
        is_new_user=is_new,
    )


# ══════════════════════════════════════════════════════════════
# LOGIN WITH PASSWORD  (optional — the OTP login above is unchanged)
# ══════════════════════════════════════════════════════════════

MAX_FAILED_LOGINS = 5
LOCK_MINUTES      = 15

@router.post("/login-password", response_model=TokenResponse)
async def login_with_password(body: LoginPasswordRequest):
    """Email-or-mobile + password. Locks the account for 15 minutes after 5 wrong passwords."""
    from datetime import timedelta
    users_col  = get_users_collection()
    ident      = body.identifier.strip()
    query      = {"mobile": ident} if ident.isdigit() else {"email": ident.lower()}
    user       = await users_col.find_one({**query, "is_verified": True})
    wrong      = HTTPException(status_code=401, detail="Incorrect email / mobile or password.")

    if not user or not user.get("password_hash"):
        verify_password(body.password, DUMMY_HASH)        # same response time either way
        raise wrong

    now = datetime.utcnow()
    if user.get("locked_until") and user["locked_until"] > now:
        mins = int((user["locked_until"] - now).total_seconds() // 60) + 1
        raise HTTPException(status_code=429, detail=f"Too many wrong attempts. Try again in {mins} minutes.")

    if not verify_password(body.password, user["password_hash"]):
        fails = user.get("failed_logins", 0) + 1
        update = {"failed_logins": fails}
        if fails >= MAX_FAILED_LOGINS:
            update = {"failed_logins": 0, "locked_until": now + timedelta(minutes=LOCK_MINUTES)}
        await users_col.update_one({"_id": user["_id"]}, {"$set": update})
        raise wrong

    await users_col.update_one({"_id": user["_id"]},
                               {"$set": {"failed_logins": 0, "locked_until": None, "last_login_at": now}})
    await ensure_self_member(user)
    await ensure_default_tree({**user, "id": str(user["_id"])})
    user_id = str(user["_id"])
    return TokenResponse(
        access_token=create_access_token({"user_id": user_id, "mobile": user["mobile"]}),
        token_type="bearer", user_id=user_id, mobile=user["mobile"],
        full_name=user.get("full_name"), family_name=user.get("family_name"), is_new_user=False,
    )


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
        email=current_user.get("email"),
        aadhaar_verified=bool(current_user.get("aadhaar_verified") or current_user.get("aadhaar_ref")),
        mobile=current_user["mobile"],
        full_name=current_user.get("full_name"),
        family_name=current_user.get("family_name"),
        head_name=current_user.get("head_name"),
        is_verified=current_user.get("is_verified", False),
        created_at=current_user["created_at"],
    )


# ══════════════════════════════════════════════════════════════
# DEV OTP — development only
# ══════════════════════════════════════════════════════════════

@router.get("/dev-otp")
async def dev_otp_peek(mobile: str = Query(..., min_length=10, max_length=10)):
    """
    Returns plaintext OTP for development testing.
    HTTP 403 in production. HTTP 404 if OTP used/expired/not found.
    """
    if APP_ENV == "production":
        raise HTTPException(
            status_code=403,
            detail="This endpoint is disabled in production."
        )

    otp = await get_dev_otp(mobile)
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
        "dev_mode":          True,
        "mobile":            mobile,
        "otp":               otp,
        "warning":           "Development only. Never expose in production.",
        "expires_in_minutes": 5,
    }