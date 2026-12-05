"""
routes/photos.py
────────────────
Photo upload and retrieval using GridFS:
  POST /api/photos/upload/{member_id}  — Upload profile photo
  GET  /api/photos/{member_id}         — Get profile photo
  DELETE /api/photos/{member_id}       — Delete profile photo
"""

from fastapi import APIRouter, UploadFile, File, HTTPException, Depends
from fastapi.responses import StreamingResponse
from bson import ObjectId
import io

from config.database import get_database, get_members_collection
from utils.auth import get_current_user
from models.schemas import SuccessResponse

router = APIRouter(prefix="/api/photos", tags=["Photos"])


def get_gridfs(db):
    """Returns AsyncIOMotorGridFSBucket instance for file storage."""
    import motor.motor_asyncio
    return motor.motor_asyncio.AsyncIOMotorGridFSBucket(db)


# ══════════════════════════════════════════════════════════════
# POST /api/photos/upload/{member_id}
# ══════════════════════════════════════════════════════════════
@router.post("/upload/{member_id}", response_model=SuccessResponse)
async def upload_photo(
    member_id: str,
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user)
):
    """
    Uploads a profile photo for a family member using GridFS.

    GridFS is MongoDB's way of storing files larger than 16MB.
    It splits the file into chunks and stores them in:
      - fs.files   — file metadata (name, size, upload date)
      - fs.chunks  — actual binary chunks

    Steps:
    1. Validate file type (only images allowed)
    2. Verify member belongs to this user
    3. Read file bytes
    4. Upload to GridFS
    5. Store GridFS file_id in the member document as photo_url
    6. Return success

    Request: multipart/form-data with image file
    """
    # Validate file type
    allowed = ["image/jpeg", "image/png", "image/webp", "image/jpg"]
    if file.content_type not in allowed:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid file type. Allowed: {allowed}"
        )

    # Max 5MB
    contents = await file.read()
    if len(contents) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File too large. Max 5MB.")

    members_col = get_members_collection()

    # Verify member exists and belongs to this user
    try:
        oid = ObjectId(member_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid member ID")

    member = await members_col.find_one({"_id": oid})
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    if member["user_id"] != current_user["id"]:
        raise HTTPException(status_code=403, detail="Access denied")

    # Delete existing photo from GridFS if present
    if member.get("photo_gridfs_id"):
        try:
            db  = get_database()
            gfs = get_gridfs(db)
            await gfs.delete(ObjectId(member["photo_gridfs_id"]))
        except Exception:
            pass   # ignore if already deleted

    # Upload to GridFS
    db          = get_database()
    gfs         = get_gridfs(db)
    file_stream = io.BytesIO(contents)
    file_id     = await gfs.upload_from_stream(
        filename=f"{member_id}_{file.filename}",
        source=file_stream,
        metadata={"content_type": file.content_type, "member_id": member_id}
    )

    # Store GridFS ID in member document
    photo_url = f"/api/photos/{member_id}"
    await members_col.update_one(
        {"_id": oid},
        {"$set": {
            "photo_url":       photo_url,
            "photo_gridfs_id": str(file_id),
        }}
    )

    return SuccessResponse(
        message="Photo uploaded successfully",
        data={"photo_url": photo_url}
    )


# ══════════════════════════════════════════════════════════════
# GET /api/photos/{member_id}
# ══════════════════════════════════════════════════════════════
@router.get("/{member_id}")
async def get_photo(member_id: str):
    """
    Streams the member's profile photo from GridFS.

    Returns the image as a StreamingResponse so the browser
    can display it directly in an <img> tag.

    No auth required — photo URLs can be embedded in <img src="...">
    """
    members_col = get_members_collection()

    try:
        oid = ObjectId(member_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid member ID")

    member = await members_col.find_one({"_id": oid})
    if not member or not member.get("photo_gridfs_id"):
        raise HTTPException(status_code=404, detail="Photo not found")

    db  = get_database()
    gfs = get_gridfs(db)

    try:
        stream = await gfs.open_download_stream(
            ObjectId(member["photo_gridfs_id"])
        )
        contents = await stream.read()
        return StreamingResponse(
            io.BytesIO(contents),
            media_type="image/jpeg"
        )
    except Exception:
        raise HTTPException(status_code=404, detail="Photo file not found in storage")


# ══════════════════════════════════════════════════════════════
# DELETE /api/photos/{member_id}
# ══════════════════════════════════════════════════════════════
@router.delete("/{member_id}", response_model=SuccessResponse)
async def delete_photo(
    member_id: str,
    current_user: dict = Depends(get_current_user)
):
    """
    Deletes the member's profile photo from GridFS
    and clears photo_url from the member document.
    """
    members_col = get_members_collection()

    try:
        oid = ObjectId(member_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid member ID")

    member = await members_col.find_one({"_id": oid})
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    if member["user_id"] != current_user["id"]:
        raise HTTPException(status_code=403, detail="Access denied")

    if member.get("photo_gridfs_id"):
        db  = get_database()
        gfs = get_gridfs(db)
        await gfs.delete(ObjectId(member["photo_gridfs_id"]))

    await members_col.update_one(
        {"_id": oid},
        {"$set": {"photo_url": None, "photo_gridfs_id": None}}
    )

    return SuccessResponse(message="Photo deleted successfully")