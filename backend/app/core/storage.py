"""Cloudinary uploads (images, documents and large videos)."""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
import asyncio
import os
import re
import secrets
from typing import Optional

from fastapi import HTTPException

from core.config import _cloudinary_available, cloudinary, cloudinary_url, logger
from core.roles import CANONICAL_ROLES
from core.serialization import MongoSerializer
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: Extension → Cloudinary resource_type lookup
# ==============================================================================
_VIDEO_EXTENSIONS: frozenset = frozenset({
    ".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v",
    ".flv", ".wmv", ".3gp", ".ogv", ".ts", ".mts", ".mpg", ".mpeg",
})


_IMAGE_EXTENSIONS: frozenset = frozenset({
    ".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp",
    ".tiff", ".tif", ".svg", ".heic", ".heif", ".avif",
})


_DOC_EXTENSIONS: frozenset = frozenset({
    ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".txt",
})


def _detect_cloudinary_resource_type(filename: str) -> str:
    """Return the Cloudinary resource_type for the given filename."""
    ext = os.path.splitext((filename or "").lower())[1]
    if ext in _VIDEO_EXTENSIONS:
        return "video"
    if ext in _IMAGE_EXTENSIONS:
        return "image"
    if ext in _DOC_EXTENSIONS:
        return "raw"
    return "auto"


# Large-file threshold: use upload_large (chunked) above this limit.
_CLOUDINARY_LARGE_FILE_THRESHOLD = 15 * 1024 * 1024  # 15 MB
_CLOUDINARY_CHUNK_SIZE            =  6 * 1024 * 1024  #  6 MB chunks


async def upload_to_cloudinary(
    file_content: bytes,
    filename: str = "",
    folder: str = "enejistats",
    resource_type: str = "auto",
    public_id: Optional[str] = None,
    user_type: Optional[str] = None,
    file_category: str = "general",
) -> str:
    """
    Upload *bytes* to Cloudinary **asynchronously**.

    Key fixes vs. original implementation
    ──────────────────────────────────────
    1. The blocking ``cloudinary.uploader.upload`` / ``upload_large`` SDK calls
       are executed in a thread-pool via ``asyncio.to_thread`` so the async
       event loop is never blocked — critical for large video uploads.

    2. ``resource_type`` is auto-detected from the filename extension when the
       caller leaves it at ``"auto"``.  Videos are uploaded as
       ``resource_type="video"``, images as ``"image"``, documents as ``"raw"``.
       Explicit detection prevents Cloudinary from misclassifying raw video bytes.

    3. The caller-supplied ``folder`` is used **as-is** when ``user_type`` is
       not provided.  The previous code appended ``/general`` unconditionally,
       corrupting paths like ``"enejistats/venues/photos"``.

    4. Files above 15 MB are uploaded with ``cloudinary.uploader.upload_large``
       in 6 MB chunks to avoid memory pressure and request timeouts.

    5. Empty byte strings are rejected early with a clear error.

    Supported ``user_type`` values:
        player, club, scout, dco, agent, supervisor, communication_officer,
        customer_care, admin, content_manager, sub_admin

    Resulting folder layout (when user_type is supplied):
        enejistats/players/<file_category>/
        enejistats/clubs/<file_category>/
        enejistats/scouts/<file_category>/
        enejistats/dco/<file_category>/
        enejistats/agents/<file_category>/
        enejistats/supervisors/<file_category>/
        enejistats/admin/<file_category>/

    When user_type is None the ``folder`` argument is used verbatim
    (e.g. ``"enejistats/venues/photos"``).

    Raises:
        HTTPException 503 — Cloudinary not configured.
        HTTPException 400 — empty file_content.
        HTTPException 500 — any upload error.
    """
    import functools
    import io as _io

    if not cloudinary_url or not _cloudinary_available:
        logger.error("Cloudinary not configured — cannot upload file")
        raise HTTPException(
            status_code=503,
            detail="File storage service not configured",
        )

    if not file_content:
        raise HTTPException(
            status_code=400,
            detail="Cannot upload an empty file.",
        )

    try:
        VALID_USER_TYPES = {
            *CANONICAL_ROLES,
        }

        safe_filename = (
            re.sub(r"[^a-zA-Z0-9._-]", "_", filename)
            if filename
            else "file"
        )

        # ── Auto-detect resource_type from filename extension ─────────────
        if resource_type == "auto" and filename:
            resource_type = _detect_cloudinary_resource_type(filename)

        # ── Build folder structure ─────────────────────────────────────────
        if user_type:
            user_type = user_type.lower().strip()
            if user_type not in VALID_USER_TYPES:
                raise ValueError(f"Unsupported user type: {user_type}")
            folder_names = {
                "player": "players",
                "club":   "clubs",
                "scout":  "scouts",
                "dco":    "dco",
                "agent":  "agents",
                "supervisor": "supervisors",
                "communication_officer": "communication_officers",
                "customer_care": "customer-care",
                "admin":  "admin",
                "content_manager": "content-managers",
                "sub_admin": "sub-admins",
            }
            folder = (
                f"enejistats/"
                f"{folder_names[user_type]}/"
                f"{file_category.lower()}"
            )
        # ── When no user_type, use the caller-supplied folder verbatim ────
        # Do NOT append "/general" — the caller already provides a complete
        # path (e.g. "enejistats/venues/photos", "enejistats/clubs/logos").

        # ── Generate a unique public_id ────────────────────────────────────
        if public_id is None:
            timestamp = MongoSerializer.now_utc().strftime("%Y%m%d%H%M%S")
            prefix    = user_type or "file"
            public_id = (
                f"{prefix}_{safe_filename}_{timestamp}_{secrets.token_hex(4)}"
            )

        upload_kwargs = {
            "folder":        folder,
            "resource_type": resource_type,
            "overwrite":     True,
            "public_id":     public_id,
            "use_filename":  False,   # we control public_id ourselves
        }

        # ── Choose upload method based on file size ────────────────────────
        # Cloudinary recommends upload_large (chunked) for files > 20 MB;
        # we threshold at 15 MB for headroom.
        if len(file_content) > _CLOUDINARY_LARGE_FILE_THRESHOLD:
            logger.info(
                "Large file detected (%d bytes) — using chunked upload for '%s'",
                len(file_content), safe_filename,
            )
            upload_kwargs["chunk_size"] = _CLOUDINARY_CHUNK_SIZE
            _uploader_fn   = cloudinary.uploader.upload_large
            _upload_target = _io.BytesIO(file_content)
        else:
            _uploader_fn   = cloudinary.uploader.upload
            _upload_target = file_content

        # ── Off-load the blocking SDK call to a thread-pool executor ──────
        # cloudinary.uploader.upload / upload_large are synchronous.
        # Calling them directly in an async def blocks the event loop,
        # causing timeouts on video uploads and starving concurrent requests.
        upload_result = await asyncio.to_thread(
            functools.partial(_uploader_fn, _upload_target, **upload_kwargs)
        )

        secure_url = upload_result.get("secure_url")
        if not secure_url:
            raise ValueError("Cloudinary returned no secure_url.")

        logger.info(
            "Uploaded '%s' → folder='%s' resource_type=%s size=%d bytes",
            safe_filename, folder, resource_type, len(file_content),
        )
        return secure_url

    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Cloudinary upload failed for '%s'", filename)
        raise HTTPException(
            status_code=500,
            detail=f"File upload failed: {str(e)}",
        )
# SECTION END: Extension → Cloudinary resource_type lookup
