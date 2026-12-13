"""
utils/passwords.py   (NEW FILE)
───────────────────────────────
Password hashing with Python's built-in scrypt (no extra package — passlib/bcrypt caused
version problems in this project).

Stored format:  scrypt$<n>$<r>$<p>$<salt hex>$<hash hex>
The parameters are stored with the hash, so they can be raised later without breaking old passwords.
"""

import hashlib
import hmac
import secrets

_N, _R, _P = 2 ** 14, 8, 1


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=_N, r=_R, p=_P, dklen=32)
    return f"scrypt${_N}${_R}${_P}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, n, r, p, salt_hex, hash_hex = stored.split("$")
        if scheme != "scrypt":
            return False
        dk = hashlib.scrypt(password.encode("utf-8"), salt=bytes.fromhex(salt_hex),
                            n=int(n), r=int(r), p=int(p), dklen=len(hash_hex) // 2)
        return hmac.compare_digest(dk.hex(), hash_hex)
    except Exception:
        return False


# a real-looking hash used to keep the response time the same when the account does not exist
DUMMY_HASH = hash_password("not-a-real-password-0")