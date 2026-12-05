"""
settings.py — reads all .env variables into typed constants.
"""
import os
from dotenv import load_dotenv
load_dotenv()

APP_NAME = os.getenv("APP_NAME", "Vanshavad")
APP_ENV  = os.getenv("APP_ENV", "development")   # development | production

MONGODB_URL   = os.getenv("MONGODB_URL", "mongodb://localhost:27017")
DATABASE_NAME = os.getenv("DATABASE_NAME", "vanshavad")

SECRET_KEY                  = os.getenv("SECRET_KEY", "changeme")
ALGORITHM                   = os.getenv("ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", 1440))

FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:3000")

SMS_PROVIDER        = os.getenv("SMS_PROVIDER", "fast2sms")
FAST2SMS_API_KEY    = os.getenv("FAST2SMS_API_KEY", "")
TWILIO_ACCOUNT_SID  = os.getenv("TWILIO_ACCOUNT_SID", "")
TWILIO_AUTH_TOKEN   = os.getenv("TWILIO_AUTH_TOKEN", "")
TWILIO_FROM_NUMBER  = os.getenv("TWILIO_FROM_NUMBER", "")

OTP_EXPIRE_MINUTES          = int(os.getenv("OTP_EXPIRE_MINUTES", 5))
OTP_RESEND_COOLDOWN_SECONDS = int(os.getenv("OTP_RESEND_COOLDOWN_SECONDS", 30))
OTP_MAX_ATTEMPTS            = int(os.getenv("OTP_MAX_ATTEMPTS", 3))