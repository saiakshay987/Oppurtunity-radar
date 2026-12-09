"""Refresh endpoints: POST starts a background run, GET reports progress."""
from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from fastapi.responses import JSONResponse
from sqlmodel import Session

from ..db import get_session
from ..models import RefreshRun
from ..pipeline import active_run_id, create_run, run_refresh, run_to_schema
from ..schemas import RefreshRequest, RefreshRunOut, RefreshStarted

router = APIRouter(prefix="/refresh", tags=["refresh"])


@router.post("", response_model=RefreshStarted, status_code=202, responses={409: {"description": "A refresh is already running; body carries its `run_id`"}})
def start_refresh(
    background: BackgroundTasks,
    body: RefreshRequest | None = None,
    session: Session = Depends(get_session),
) -> RefreshStarted:
    run_id = create_run(session)
    if run_id is None:
        # 409 body = {"detail": str, "run_id": str | null}: the running run, so clients can attach to it
        return JSONResponse({"detail": "A refresh is already running", "run_id": active_run_id(session)}, status_code=409)  # type: ignore[return-value]
    background.add_task(run_refresh, run_id, body.sources if body else None)
    return RefreshStarted(run_id=run_id)


@router.get("/{run_id}", response_model=RefreshRunOut)
def get_refresh(run_id: str, session: Session = Depends(get_session)) -> RefreshRunOut:
    run = session.get(RefreshRun, run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="Refresh run not found")
    return run_to_schema(run)
