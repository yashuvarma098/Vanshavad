"""
utils/otp_service.py
────────────────────
FIXES:
  1. Dev fallback now triggers when APP_ENV=development regardless of
     whether FAST2SMS_API_KEY is set. In development, OTP is always
     stored in MongoDB and shown on screen — no SMS needed.
  2. Fast2SMS is only called when APP_ENV=production AND key is configured.
  3. Twilio is only called when APP_ENV=production AND Twilio vars are set.
  4. Clear error messages for every failure mode.
"""

import httpx
import logging
from config.settings import (
    APP_ENV, SMS_PROVIDER,
    FAST2SMS_API_KEY,
    TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER,
)

logger = logging.getLogger(__name__)


def _clean_mobile(mobile: str) -> str | None:
    """Strip spaces, dashes, country code. Return 10-digit string or None."""
    m = mobile.strip().replace(" ", "").replace("-", "")
    if m.startswith("+91"):
        m = m[3:]
    if m.startswith("91") and len(m) == 12:
        m = m[2:]
    return m if (m.isdigit() and len(m) == 10) else None


def _fast2sms_configured() -> bool:
    """Returns True only if a real (non-placeholder) Fast2SMS key is set."""
    bad = {"", "your_fast2sms_api_key_here", "CHANGEME", "changeme",
           "your_fast2sms_api_key", "paste_your_key_here"}
    return bool(FAST2SMS_API_KEY and FAST2SMS_API_KEY.strip() not in bad)


def _twilio_configured() -> bool:
    """Returns True only if all Twilio vars are set and non-placeholder."""
    bad = {"", "your_twilio_account_sid_here", "CHANGEME",
           "your_twilio_sid_here", "ACxxxxxxxxxxxxxxxx"}
    return bool(
        TWILIO_ACCOUNT_SID and TWILIO_ACCOUNT_SID not in bad
        and TWILIO_AUTH_TOKEN and TWILIO_AUTH_TOKEN not in {"", "your_twilio_auth_token_here"}
        and TWILIO_FROM_NUMBER and TWILIO_FROM_NUMBER not in {"", "+1xxxxxxxxxx"}
    )


async def send_otp_sms(mobile: str, otp: str) -> bool:
    """
    Send OTP SMS. Returns True on success, False on failure.

    Routing logic:
    ─────────────
    APP_ENV=development (any key config):
      → Always use dev fallback (print to console + store in MongoDB)
      → Returns True immediately — no SMS sent
      → Frontend fetches OTP from GET /api/auth/dev-otp and shows it

    APP_ENV=production + Fast2SMS configured:
      → Call Fast2SMS API (route=q)

    APP_ENV=production + Twilio configured:
      → Call Twilio API

    APP_ENV=production + nothing configured:
      → Log critical error, return False → caller raises 503
    """
    clean = _clean_mobile(mobile)
    if not clean:
        logger.error(f"send_otp_sms: invalid mobile number format: '{mobile}'")
        return False

    # ── DEVELOPMENT MODE: always skip SMS ────────────────────
    # OTP is stored in MongoDB with dev_otp field by store_otp().
    # Frontend fetches it from GET /api/auth/dev-otp and shows on screen.
    if APP_ENV != "production":
        logger.warning(
            f"[DEV] OTP for +91{clean} → {otp} "
            f"(no SMS sent — check browser or GET /api/auth/dev-otp)"
        )
        print(f"\n{'='*54}")
        print(f"  [DEV MODE] OTP for +91{clean}:  {otp}")
        print(f"  Open browser → Registration/Login page to see it.")
        print(f"  Or: GET http://localhost:8000/api/auth/dev-otp?mobile={clean}")
        print(f"{'='*54}\n")
        return True   # always succeeds in dev

    # ── PRODUCTION: must use real SMS provider ────────────────
    f2s  = _fast2sms_configured()
    twil = _twilio_configured()

    if not f2s and not twil:
        logger.critical(
            "PRODUCTION: No SMS provider configured! "
            "Set FAST2SMS_API_KEY or TWILIO_* vars in backend/.env"
        )
        return False

    if SMS_PROVIDER == "twilio" and twil:
        return await _twilio(clean, otp)
    if f2s:
        return await _fast2sms(clean, otp)
    if twil:
        return await _twilio(clean, otp)

    return False


async def _fast2sms(mobile: str, otp: str) -> bool:
    """
    Fast2SMS Quick SMS (route=q).
    Use route=q NOT route=otp (otp route needs DLT registration).
    Get API key: https://www.fast2sms.com/dashboard → Dev API
    """
    msg = f"Your Vanshavad OTP is {otp}. Valid for 5 minutes. Do not share."
    try:
        async with httpx.AsyncClient(timeout=12.0) as c:
            r    = await c.get(
                "https://www.fast2sms.com/dev/bulkV2",
                headers={"authorization": FAST2SMS_API_KEY},
                params={
                    "route":    "q",
                    "message":  msg,
                    "language": "english",
                    "flash":    "0",
                    "numbers":  mobile,
                },
            )
            data = r.json()
            logger.info(f"Fast2SMS response for +91{mobile}: {data}")

            if data.get("return") is True:
                logger.info(f"Fast2SMS: OTP sent to +91{mobile}")
                return True

            # Diagnose common errors
            errmsg = str(data.get("message", data)).lower()
            if "authorization" in errmsg:
                logger.error("Fast2SMS: API key is invalid. Regenerate at fast2sms.com/dashboard")
            elif "insufficient" in errmsg or "balance" in errmsg:
                logger.error("Fast2SMS: Wallet balance is zero. Recharge at fast2sms.com")
            elif "dnd" in errmsg or "block" in errmsg:
                logger.error(f"Fast2SMS: +91{mobile} is on DND list. Try another number.")
            else:
                logger.error(f"Fast2SMS: Unknown error: {data}")
            return False

    except httpx.TimeoutException:
        logger.error("Fast2SMS: Request timed out after 12s")
        return False
    except Exception as e:
        logger.error(f"Fast2SMS: Unexpected error: {e}")
        return False


async def _twilio(mobile: str, otp: str) -> bool:
    """
    Twilio SMS API.
    Trial accounts can only send to verified numbers.
    """
    msg = f"Your Vanshavad OTP is {otp}. Valid for 5 minutes."
    url = f"https://api.twilio.com/2010-04-01/Accounts/{TWILIO_ACCOUNT_SID}/Messages.json"
    try:
        async with httpx.AsyncClient(timeout=12.0) as c:
            r    = await c.post(
                url,
                auth=(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN),
                data={"From": TWILIO_FROM_NUMBER, "To": f"+91{mobile}", "Body": msg}
            )
            data = r.json()
            if r.status_code in (200, 201) and data.get("sid"):
                logger.info(f"Twilio: OTP sent to +91{mobile}, SID={data['sid']}")
                return True
            logger.error(f"Twilio error: {data.get('message', data)}")
            return False
    except httpx.TimeoutException:
        logger.error("Twilio: Request timed out")
        return False
    except Exception as e:
        logger.error(f"Twilio: Unexpected error: {e}")
        return False