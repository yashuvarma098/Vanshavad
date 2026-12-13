"""
models/schemas.py — All Pydantic request/response models.
Added: RegisterRequest, AadhaarVerifyRequest, ResendOTPRequest, OTPStatusResponse
"""

from pydantic import BaseModel, Field, EmailStr, field_validator
from typing import Optional, List
from datetime import datetime
from enum import Enum


class GenderEnum(str, Enum):
    male   = "Male"
    female = "Female"
    other  = "Other"

class StatusEnum(str, Enum):
    unmarried = "Unmarried"
    married   = "Married"
    widowed   = "Widowed"
    divorced  = "Divorced"

class RelationEnum(str, Enum):
    son           = "Son"
    daughter      = "Daughter"
    father        = "Father"
    mother        = "Mother"
    spouse        = "Spouse"
    brother       = "Brother"
    sister        = "Sister"
    grandfather   = "Grandfather"
    grandmother   = "Grandmother"
    grandson      = "Grandson"
    granddaughter = "Granddaughter"
    uncle         = "Uncle"
    aunt          = "Aunt"
    nephew        = "Nephew"
    niece         = "Niece"


# ══ AUTH ══════════════════════════════════════════════════════

class SendOTPRequest(BaseModel):
    mobile: str = Field(..., min_length=10, max_length=10,
                        pattern=r"^\d{10}$",
                        description="10-digit Indian mobile number")

class ResendOTPRequest(BaseModel):
    mobile: str = Field(..., min_length=10, max_length=10, pattern=r"^\d{10}$")

class VerifyOTPRequest(BaseModel):
    mobile: str = Field(..., min_length=10, max_length=10)
    otp:    str = Field(..., min_length=6,  max_length=6)

class RegisterRequest(BaseModel):
    """Registration — full details collected before OTP."""
    mobile:      str = Field(..., min_length=10, max_length=10, pattern=r"^\d{10}$")
    full_name:   str = Field(..., min_length=2, max_length=100)
    family_name: Optional[str] = Field(None, min_length=2, max_length=50)
    head_name:   Optional[str] = Field(None, min_length=2, max_length=100)
    email: Optional[EmailStr] = None
    password: Optional[str] = Field(None, min_length=8, max_length=128)

    aadhaar_ref: Optional[str] = None   # demo verification reference
    gender:      Optional[GenderEnum] = None   # used for the auto-created root member
    dob:         Optional[str] = None          # YYYY-MM-DD, from the identity step

    @field_validator("password")
    @classmethod
    def _password_strength(cls, v):
        if v is not None and not (any(c.isalpha() for c in v) and any(c.isdigit() for c in v)):
            raise ValueError("Password must contain atleast one letter and one digit")
        return v

class LoginPasswordRequest(BaseModel):
    """Optional password login. identifier = registered email or 10 digit mobile."""
    identifier: str = Field(..., min_length=3, max_length=120)
    password: str = Field(..., min_length=1, max_length=128)

class AadhaarVerifyRequest(BaseModel):
    """Demo Aadhaar identity verification (synthetic data only)."""
    aadhaar_number: str = Field(..., min_length=12, max_length=12, pattern=r"^\d{12}$")
    full_name:      str
    dob:            str   # YYYY-MM-DD

class TokenResponse(BaseModel):
    access_token: str
    token_type:   str = "bearer"
    user_id:      str
    mobile:       str
    full_name:    Optional[str] = None
    family_name:  Optional[str] = None
    is_new_user:  bool = False

class OTPStatusResponse(BaseModel):
    can_resend:   bool
    wait_seconds: int
    expired:      bool
    resend_count: int

class UserCreate(BaseModel):
    mobile:      str
    family_name: str = Field(..., min_length=2, max_length=50)
    head_name:   str = Field(..., min_length=2, max_length=100)

class UserResponse(BaseModel):
    id:          str
    mobile:      str
    aadhaar_verified: bool = False
    email:       Optional[str] = None
    full_name:   Optional[str]
    family_name: Optional[str]
    head_name:   Optional[str]
    is_verified: bool = False
    created_at:  datetime


# ══ MEMBERS ═══════════════════════════════════════════════════

class MemberCreate(BaseModel):
    first_name:  str        = Field(..., min_length=1, max_length=50)
    last_name:   str        = Field(..., min_length=1, max_length=50)
    gender:      GenderEnum
    dob:         str
    mobile:      Optional[str]      = None
    email:       Optional[EmailStr] = None
    occupation:  Optional[str]      = None
    status:      StatusEnum
    city:        Optional[str]      = None
    state:       Optional[str]      = None
    notes:       Optional[str]      = None
    relation:    Optional[RelationEnum] = None
    related_to:  Optional[str]          = None

class MemberUpdate(BaseModel):
    first_name:  Optional[str]        = None
    last_name:   Optional[str]        = None
    gender:      Optional[GenderEnum] = None
    dob:         Optional[str]        = None
    mobile:      Optional[str]        = None
    email:       Optional[EmailStr]   = None
    occupation:  Optional[str]        = None
    status:      Optional[StatusEnum] = None
    city:        Optional[str]        = None
    state:       Optional[str]        = None
    notes:       Optional[str]        = None

class RelationshipCreate(BaseModel):
    from_member_id: str
    to_member_id:   str
    relation_type:  RelationEnum

class MemberResponse(BaseModel):
    id:          str
    first_name:  str
    last_name:   str
    gender:      str
    dob:         str
    mobile:      Optional[str]
    email:       Optional[str]
    occupation:  Optional[str]
    status:      str
    city:        Optional[str]
    state:       Optional[str]
    notes:       Optional[str]
    photo_url:   Optional[str]
    relations:   List[dict] = []
    user_id:     str
    is_self:     bool = False        # True for the logged-in user (tree root)
    tree_id:     Optional[str] = None
    created_at:  datetime

class MemberListResponse(BaseModel):
    members: List[MemberResponse]
    total:   int
    page:    int
    limit:   int


# ══ TREE ══════════════════════════════════════════════════════

class CertificateRequest(BaseModel):
    family_name:    str
    head_member_id: str = ""
    generations:    int = Field(3, ge=1, le=6)


# ══ COMMON ════════════════════════════════════════════════════

class SuccessResponse(BaseModel):
    message: str
    data:    Optional[dict] = None

class ErrorResponse(BaseModel):
    detail: str