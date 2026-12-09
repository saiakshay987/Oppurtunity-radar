"""GET /stats.

Counting rule: an *expired* opportunity (deadline passed) that the user never touched (status `new`) is noise and
is left out of every count; expired items the user tracks (saved/applied/...) still count in `by_status`.
`total` / `by_type` exclude hidden (and the expired-untouched) items. `new_since_last_visit` counts items first
seen after `since` (fetched_at is refreshed on every run, so first-seen is the meaningful clock).
"""
from __future__ import annotations

from datetime import datetime, timedelta

from fastapi import APIRouter, Depends
from sqlmodel import Session, select

from ..db import get_session
from ..models import Opportunity, UserState, utcnow
from ..pipeline import last_refresh_at
from ..schemas import OppType, Stats, Status, to_utc

router = APIRouter(tags=["stats"])


@router.get("/stats", response_model=Stats)
def get_stats(since: datetime | None = None, session: Session = Depends(get_session)) -> Stats:
    now = utcnow()
    since_utc = to_utc(since) if since else now - timedelta(hours=24)
    week = now + timedelta(days=7)

    by_type = {t: 0 for t in OppType}
    by_status = {st: 0 for st in Status}
    total = due = new = 0
    rows = session.exec(
        select(Opportunity.type, Opportunity.deadline, Opportunity.first_seen_at, UserState.status)
        .select_from(Opportunity)
        .outerjoin(UserState, UserState.opportunity_id == Opportunity.id)
    ).all()
    for typ, deadline, first_seen, status in rows:
        status = status or "new"
        deadline = to_utc(deadline) if deadline is not None else None
        expired = deadline is not None and deadline < now
        if expired and status == "new":
            continue
        by_status[Status(status)] += 1
        if status == "hidden":
            continue
        total += 1
        by_type[OppType(typ)] += 1
        if deadline is not None and not expired and deadline <= week:
            due += 1
        if not expired and to_utc(first_seen) > since_utc:
            new += 1
    return Stats(
        total=total,
        by_type=by_type,
        by_status=by_status,
        due_this_week=due,
        new_since_last_visit=new,
        last_refresh_at=last_refresh_at(),
    )
