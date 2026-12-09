"""Profile endpoints: GET/PUT profile, resume upload. Changing the profile rescoring runs in the background."""
from __future__ import annotations

import asyncio
import logging
from pathlib import PurePath

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, UploadFile
from sqlmodel import Session

from .. import db
from ..config import settings
from ..db import get_session
from ..pipeline import rescore_async
from ..profile import github as gh
from ..profile import service
from ..profile.resume import ResumeError, parse_resume
from ..schemas import Profile, ProfileUpdate

log = logging.getLogger("oppradar.api.profile")
router = APIRouter(prefix="/profile", tags=["profile"])

MAX_RESUME_BYTES = 10 * 1024 * 1024


async def after_profile_change() -> None:
    """Background: refresh GitHub data when needed (24 h cache), then rescore everything."""
    if not settings.USE_FIXTURES:  # mock mode never calls out (its profile has a fake GitHub username)
        try:
            with db.new_session() as s:
                await service.refresh_github(s)
        except Exception as e:  # noqa: BLE001 - never let a background failure surface
            log.warning("GitHub refresh failed: %s: %s", type(e).__name__, e)
    await rescore_async()


@router.get("", response_model=Profile)
def get_profile(session: Session = Depends(get_session)) -> Profile:
    return service.profile_to_schema(service.get_profile_row(session))


@router.put("", response_model=Profile)
def put_profile(body: ProfileUpdate, background: BackgroundTasks, session: Session = Depends(get_session)) -> Profile:
    name = body.github_username
    if name is not None:
        cleaned = name.strip().lstrip("@")
        if cleaned and not gh.valid_username(cleaned):
            raise HTTPException(status_code=422, detail="github_username: not a valid GitHub username")
    try:
        row, _changed = service.update_profile(session, body.github_username, body.preferences, body.skills)
    except service.PreferenceError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    background.add_task(after_profile_change)
    return service.profile_to_schema(row)


@router.post("/resume", response_model=Profile)
async def upload_resume(background: BackgroundTasks, file: UploadFile = File(...), session: Session = Depends(get_session)) -> Profile:
    data = await file.read(MAX_RESUME_BYTES + 1)
    if len(data) > MAX_RESUME_BYTES:
        raise HTTPException(status_code=413, detail="File too large (max 10 MB)")
    if b"%PDF" not in data[:1024]:
        raise HTTPException(status_code=400, detail="File must be a PDF")
    try:
        info = await asyncio.to_thread(parse_resume, data)
    except ResumeError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    filename = PurePath((file.filename or "resume.pdf").replace("\\", "/")).name[:200] or "resume.pdf"
    try:
        (settings.uploads_dir / "resume.pdf").write_bytes(data)
    except OSError as e:  # keeping the original is a convenience, not a requirement
        log.warning("could not store uploaded resume: %s", e)
    row = service.apply_resume(session, info, filename)
    background.add_task(after_profile_change)
    return service.profile_to_schema(row)
