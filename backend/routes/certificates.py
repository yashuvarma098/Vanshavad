"""
routes/certificates.py
──────────────────────
Certificate generation endpoint:
  POST /api/certificate/generate  — Generate Vanshavali PDF
"""

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from datetime import datetime

from config.database import get_members_collection, get_users_collection, get_certificates_collection
from utils.auth import get_current_user
from utils.pdf_generator import generate_vanshavali_pdf
from models.schemas import CertificateRequest

router = APIRouter(prefix="/api/certificate", tags=["Certificate"])


# ══════════════════════════════════════════════════════════════
# POST /api/certificate/generate
# ══════════════════════════════════════════════════════════════
@router.post("/generate")
async def generate_certificate(
    body: CertificateRequest,
    current_user: dict = Depends(get_current_user)
):
    """
    Generates a Vanshavali PDF certificate and streams it
    as a downloadable file to the browser.

    Steps:
    1. Fetch all members for this user from MongoDB
    2. Fetch user profile (for family name and head name)
    3. Call generate_vanshavali_pdf() to build the PDF
    4. Log the certificate generation in certificates collection
    5. Return PDF bytes with Content-Disposition: attachment header
       so browser downloads it automatically

    Frontend:
        const response = await API.post('/certificate/generate', body,
            { responseType: 'blob' });
        const url = URL.createObjectURL(response.data);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'Vanshavali_Certificate.pdf';
        a.click();
    """
    members_col      = get_members_collection()
    users_col        = get_users_collection()
    certificates_col = get_certificates_collection()

    # Fetch user for family name
    from bson import ObjectId
    user = await users_col.find_one({"_id": ObjectId(current_user["id"])})

    family_name = body.family_name or user.get("family_name", "Family")
    head_name   = user.get("head_name", "Head of Family")

    # Fetch all members
    cursor  = members_col.find({"user_id": current_user["id"]}).sort("created_at", 1)
    members = []
    async for m in cursor:
        members.append(m)

    if not members:
        raise HTTPException(
            status_code=400,
            detail="No family members found. Add members before generating certificate."
        )

    # Generate PDF bytes
    pdf_bytes = generate_vanshavali_pdf(
        family_name=family_name,
        head_name=head_name,
        members=members,
        generated_by=current_user["mobile"],
    )

    # Log certificate generation
    await certificates_col.insert_one({
        "user_id":      current_user["id"],
        "family_name":  family_name,
        "member_count": len(members),
        "generated_at": datetime.utcnow(),
    })

    # Return PDF as downloadable file
    filename = f"Vanshavali_{family_name}_{datetime.now().strftime('%Y%m%d')}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"'
        }
    )