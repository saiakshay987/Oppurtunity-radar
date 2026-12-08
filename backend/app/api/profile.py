"""Profile endpoints. Fixture-backed for now.

TODO(B-core): persist to Profile table, parse resume with app.profile, rescore after changes.
"""
from fastapi import APIRouter, File, HTTPException, UploadFile

from ..mock_data import store
from ..schemas import Profile, ProfileUpdate

router = APIRouter(prefix="/profile", tags=["profile"])

MAX_RESUME_BYTES = 10 * 1024 * 1024


@router.get("", response_model=Profile)
def get_profile() -> Profile:
    return store().profile


@router.put("", response_model=Profile)
def put_profile(body: ProfileUpdate) -> Profile:
    return store().update_profile(body.github_username, body.preferences)


@router.post("/resume", response_model=Profile)
async def upload_resume(file: UploadFile = File(...)) -> Profile:
    data = await file.read()
    if len(data) > MAX_RESUME_BYTES:
        raise HTTPException(status_code=413, detail="File too large (max 10 MB)")
    if not data.startswith(b"%PDF"):
        raise HTTPException(status_code=400, detail="File must be a PDF")
    return store().set_resume(file.filename or "resume.pdf")
