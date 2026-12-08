from datetime import datetime, timedelta

from fastapi import APIRouter

from ..mock_data import now_utc, store
from ..schemas import OppType, Stats, Status, to_utc

router = APIRouter(tags=["stats"])


@router.get("/stats", response_model=Stats)
def get_stats(since: datetime | None = None) -> Stats:
    s = store()
    now = now_utc()
    since_utc = to_utc(since) if since else now - timedelta(hours=24)
    by_type = {t: 0 for t in OppType}
    by_status = {st: 0 for st in Status}
    total = due = new = 0
    for o in s.items.values():
        by_status[o.state.status] += 1
        if o.state.status == Status.hidden:
            continue
        total += 1
        by_type[o.type] += 1
        if o.deadline and now <= to_utc(o.deadline) <= now + timedelta(days=7):
            due += 1
        if to_utc(o.fetched_at) > since_utc:
            new += 1
    return Stats(
        total=total,
        by_type=by_type,
        by_status=by_status,
        due_this_week=due,
        new_since_last_visit=new,
        last_refresh_at=s.last_refresh_at,
    )
