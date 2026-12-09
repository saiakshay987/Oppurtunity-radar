"""GET /sources: registered collectors joined with their last-run SourceStatus rows."""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlmodel import Session, select

from ..db import get_session
from ..models import SourceStatus
from ..pipeline import _load_registry
from ..schemas import SourceList, SourceStatusOut

router = APIRouter(tags=["sources"])


@router.get("/sources", response_model=SourceList)
def list_sources(session: Session = Depends(get_session)) -> SourceList:
    rows = {r.key: r for r in session.exec(select(SourceStatus))}
    out: dict[str, SourceStatusOut] = {}
    for c in _load_registry():  # live registry wins for name/type/enabled
        r = rows.get(c.key)
        out[c.key] = SourceStatusOut(
            key=c.key,
            name=c.name,
            type=getattr(c.type, "value", c.type),
            enabled=bool(c.enabled),
            last_run=r.last_run if r else None,
            last_count=r.last_count if r else 0,
            last_error=r.last_error if r else None,
            partial_errors=dict(r.partial_errors or {}) if r else {},
        )
    for key, r in rows.items():  # rows without a live collector (e.g. fixture sources, removed collectors)
        if key not in out:
            out[key] = SourceStatusOut(
                key=key, name=r.name or key, type=r.type, enabled=r.enabled, last_run=r.last_run, last_count=r.last_count, last_error=r.last_error, partial_errors=dict(r.partial_errors or {})  # type: ignore[arg-type]
            )
    return SourceList(items=sorted(out.values(), key=lambda s: s.key))
