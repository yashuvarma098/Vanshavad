"""
utils/auth.py
─────────────
FIX: "password cannot be longer than 72 bytes" error.

Cause: passlib is incompatible with newer bcrypt releases (4.1+ / 5.x).
       During its internal self-test it hashes a >72 byte secret, and the
       new bcrypt raises ValueError. Our OTP is only 6 digits, so the
       OTP itself was never the problem.

Fix:   passlib/bcrypt is no longer used. OTPs are now stored as an
       HMAC-SHA256 digest keyed with SECRET_KEY and bound to the mobile
       number, and compared with hmac.compare_digest (constant time).
       The plaintext OTP is still never stored in production.

No new packages needed. You can remove passlib from requirements.txt.
"""

import hmac
import hashlib
import secrets
import logging
from datetime import datetime, timedelta
from typing import Optional

from jose import JWTError, jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from bson import ObjectId

from config.settings import (
    SECRET_KEY, ALGORITHM, ACCESS_TOKEN_EXPIRE_MINUTES,
    OTP_EXPIRE_MINUTES, OTP_RESEND_COOLDOWN_SECONDS, OTP_MAX_ATTEMPTS,
    APP_ENV,
)
from config.database import get_otps_collection, get_users_collection

logger   = logging.getLogger(__name__)
security = HTTPBearer(auto_error=False)


def normalize_mobile(mobile: str) -> str:
    """Strip spaces, dashes, +91 / 0 prefix and validate 10-digit mobile number."""
    m = "".join(ch for ch in (mobile or "") if ch.isdigit())
    if len(m) == 12 and m.startswith("91"):
        m = m[2:]
    elif len(m) == 11 and m.startswith("0"):
        m = m[1:]
    if len(m) != 10 or not m.isdigit():
        raise HTTPException(
            status_code=422,
            detail="Mobile number must be a valid 10-digit number.",
        )
    return m


# ── PASSWORD HASHING (PBKDF2-HMAC-SHA256, no passlib dependency) ──

def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"pbkdf2_sha256$120000${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    if not stored_hash or "$" not in stored_hash:
        return False
    try:
        algo, iters_str, salt, expected_hex = stored_hash.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            salt.encode("utf-8"),
            int(iters_str),
        )
        return hmac.compare_digest(dk.hex(), expected_hex)
    except Exception:
        return False


# ── JWT ───────────────────────────────────────────────────────

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    expire    = datetime.utcnow() + (
        expires_delta or timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    to_encode["exp"] = expire
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)


def verify_token(token: str) -> dict:
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        if not payload.get("user_id"):
            raise HTTPException(status_code=401, detail="Invalid token payload")
        return payload
    except JWTError:
        raise HTTPException(status_code=401, detail="Token invalid or expired")


async def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
) -> dict:
    if credentials is None:
        raise HTTPException(status_code=401, detail="Authentication is required.")

    payload   = verify_token(credentials.credentials)
    if not ObjectId.is_valid(payload["user_id"]):
        raise HTTPException(status_code=401, detail="Invalid token user.")

    users_col = get_users_collection()
    user      = await users_col.find_one({"_id": ObjectId(payload["user_id"])})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    user["id"] = str(user["_id"])
    del user["_id"]
    return user


# ── OTP ───────────────────────────────────────────────────────

def generate_otp(length: int = 6) -> str:
    """Cryptographically random numeric OTP."""
    return "".join(str(secrets.randbelow(10)) for _ in range(length))


def _hash_otp(mobile: str, otp: str) -> str:
    """
    HMAC-SHA256 of "mobile:otp" keyed with SECRET_KEY.
    Bound to the mobile number so a hash cannot be reused for another number.
    """
    msg = f"{mobile}:{otp}".encode("utf-8")
    return hmac.new(SECRET_KEY.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def _verify_otp_hash(mobile: str, otp: str, stored_hash: str) -> bool:
    return hmac.compare_digest(_hash_otp(mobile, otp), stored_hash)


async def store_otp(mobile: str, otp: str) -> None:
    """
    Stores the hashed OTP in MongoDB with expiry, resend cooldown and
    attempt tracking. Writes plaintext dev_otp ONLY when APP_ENV != production.
    """
    otps_col   = get_otps_collection()
    now        = datetime.utcnow()
    expires_at = now + timedelta(minutes=OTP_EXPIRE_MINUTES)

    existing = await otps_col.find_one({"mobile": mobile})
    if existing and not existing.get("used", False):
        last_sent = existing.get("last_sent_at")
        if last_sent:
            elapsed = (now - last_sent).total_seconds()
            if elapsed < OTP_RESEND_COOLDOWN_SECONDS:
                wait = int(OTP_RESEND_COOLDOWN_SECONDS - elapsed)
                raise HTTPException(
                    status_code=429,
                    detail=f"Please wait {wait} seconds before requesting a new OTP.",
                )

    resend_count = (existing.get("resend_count", 0) + 1) if existing else 1

    doc = {
        "mobile":          mobile,
        "otp_hash":        _hash_otp(mobile, otp),
        "expires_at":      expires_at,
        "used":            False,
        "resend_count":    resend_count,
        "last_sent_at":    now,
        "failed_attempts": 0,
    }

    if APP_ENV != "production":
        doc["dev_otp"] = otp
        logger.warning(f"[DEV] OTP for {mobile}: {otp}  (not sent via SMS)")

    await otps_col.update_one({"mobile": mobile}, {"$set": doc}, upsert=True)


async def verify_otp(mobile: str, otp: str) -> bool:
    """
    True only if: record exists, not used, not expired, attempts not
    exhausted, and the HMAC matches. Marks the OTP used on success.
    """
    otps_col = get_otps_collection()
    record   = await otps_col.find_one({"mobile": mobile})

    if not record:
        return False
    if record.get("used"):
        return False
    if datetime.utcnow() > record["expires_at"]:
        return False

    if record.get("failed_attempts", 0) >= OTP_MAX_ATTEMPTS:
        raise HTTPException(
            status_code=429,
            detail="Too many wrong attempts. Request a new OTP.",
        )

    if not _verify_otp_hash(mobile, otp, record["otp_hash"]):
        await otps_col.update_one({"mobile": mobile}, {"$inc": {"failed_attempts": 1}})
        return False

    await otps_col.update_one({"mobile": mobile}, {"$set": {"used": True}})
    return True


async def get_otp_status(mobile: str) -> dict:
    """Cooldown info for the frontend resend timer."""
    otps_col = get_otps_collection()
    record   = await otps_col.find_one({"mobile": mobile})
    now      = datetime.utcnow()

    if not record:
        return {"can_resend": True, "wait_seconds": 0, "expired": True,
                "resend_count": 0, "used": False}

    last_sent = record.get("last_sent_at")
    elapsed   = (now - last_sent).total_seconds() if last_sent else 9999
    wait      = max(0, int(OTP_RESEND_COOLDOWN_SECONDS - elapsed))

    return {
        "can_resend":   wait == 0,
        "wait_seconds": wait,
        "expired":      now > record["expires_at"],
        "resend_count": record.get("resend_count", 0),
        "used":         record.get("used", False),
    }


async def get_dev_otp(mobile: str) -> Optional[str]:
    """Plaintext OTP for on-screen display. Returns None in production."""
    if APP_ENV == "production":
        return None

    otps_col = get_otps_collection()
    record   = await otps_col.find_one({"mobile": mobile})

    if not record or record.get("used"):
        return None
    if datetime.utcnow() > record["expires_at"]:
        return None

    return record.get("dev_otp")