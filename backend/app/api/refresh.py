"""Refresh endpoints. Fixture mode completes instantly with zero new items.

TODO(B-core): call app.pipeline.run_refresh in a background task and persist RefreshRun rows.
"""
from fastapi import APIRouter, HTTPException

from ..mock_data import store
from ..schemas import RefreshRequest, RefreshRunOut, RefreshStarted

router = APIRouter(prefix="/refresh", tags=["refresh"])


@router.post("", response_model=RefreshStarted, status_code=202)
def start_refresh(body: RefreshRequest | None = None) -> RefreshStarted:
    run_id = store().start_refresh(body.sources if body else None)
    return RefreshStarted(run_id=run_id)


@router.get("/{run_id}", response_model=RefreshRunOut)
def get_refresh(run_id: str) -> RefreshRunOut:
    run = store().runs.get(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="Refresh run not found")
    return run
