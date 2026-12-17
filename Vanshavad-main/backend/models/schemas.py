"""
models/schemas.py — All Pydantic request/response models.
Added: RegisterRequest, AadhaarVerifyRequest, ResendOTPRequest, OTPStatusResponse
"""

from pydantic import BaseModel, Field, EmailStr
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
    mobile: str = Field(..., min_length=10, max_length=15,
                        description="10-digit Indian mobile number")

class ResendOTPRequest(BaseModel):
    mobile: str = Field(..., min_length=10, max_length=15)

class VerifyOTPRequest(BaseModel):
    mobile: str = Field(..., min_length=10, max_length=15)
    otp:    str = Field(..., min_length=6,  max_length=6)

class PasswordLoginRequest(BaseModel):
    mobile:   str = Field(..., min_length=10, max_length=15)
    password: str = Field(..., min_length=1, max_length=128)

class ChangePasswordRequest(BaseModel):
    current_password: Optional[str] = None
    new_password:     str = Field(..., min_length=6, max_length=128)

class RegisterRequest(BaseModel):
    """Registration — full details + password collected before OTP."""
    mobile:        str = Field(..., min_length=10, max_length=15)
    full_name:     str = Field(..., min_length=2, max_length=100)
    family_name:   str = Field(..., min_length=2, max_length=50)
    head_name:     str = Field(..., min_length=2, max_length=100)
    password:      str = Field(..., min_length=6, max_length=128)
    aadhaar_ref:   Optional[str] = None   # verification reference
    aadhaar_last4: Optional[str] = None   # last 4 digits for display
    gender:        Optional[GenderEnum] = None   # used for the auto-created root member
    dob:           Optional[str] = None          # YYYY-MM-DD, from the identity step

class AadhaarVerifyRequest(BaseModel):
    """Aadhaar identity verification (supports demo profiles and any valid 12-digit number)."""
    aadhaar_number: str = Field(..., min_length=12, max_length=12, pattern=r"^\d{12}$")
    full_name:      str
    dob:            str   # YYYY-MM-DD

class TokenResponse(BaseModel):
    access_token:     str
    token_type:       str = "bearer"
    user_id:          str
    id:               Optional[str] = None
    mobile:           str
    full_name:        Optional[str] = None
    family_name:      Optional[str] = None
    head_name:        Optional[str] = None
    is_new_user:      bool = False
    is_verified:      bool = True
    aadhaar_verified: bool = False
    aadhaar_last4:    Optional[str] = None
    has_password:     bool = True
    created_at:       Optional[datetime] = None
    last_login_at:    Optional[datetime] = None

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
    id:               str
    mobile:           str
    full_name:        Optional[str]
    family_name:      Optional[str]
    head_name:        Optional[str]
    is_verified:      bool = False
    aadhaar_verified: bool = False
    aadhaar_last4:    Optional[str] = None
    has_password:     bool = False
    created_at:       datetime
    last_login_at:    Optional[datetime] = None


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