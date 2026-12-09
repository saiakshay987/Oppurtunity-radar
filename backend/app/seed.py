"""Seed the (mock) database from shared/fixtures when USE_FIXTURES=true.

Fixture mode uses its own SQLite file (oppradar_mock.db) that is wiped and re-seeded on every startup, so the
frontend gets realistic data through the exact same DB-backed endpoints as production. Every fixture datetime is
rebased by floor_days(now - anchor) so deadlines stay in the future (shared/contract.md section 4).
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete
from sqlmodel import Session

from .config import FIXTURES_DIR
from .models import (
    AppMeta,
    EmbeddingRow,
    MatchRow,
    Opportunity,
    Profile,
    RefreshRun,
    SourceStatus,
    UserState,
    utcnow,
)
from .pipeline import LAST_REFRESH_KEY, _content_hash
from .schemas import Opportunity as OppSchema

_OPP_DT = ("posted_at", "deadline", "starts_at", "ends_at", "fetched_at")
_OPP_FIELDS = (
    "source", "type", "title", "org", "org_logo", "url", "contact", "description", "location", "is_remote", "countries",
    "compensation", "tags", "deadline_source", "eligibility",
)


def _parse(s: str | None) -> datetime | None:
    if not s:
        return None
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def _shift(s: str | None, delta: timedelta) -> datetime | None:
    d = _parse(s)
    return (d + delta).astimezone(timezone.utc) if d else None


def wipe(session: Session) -> None:
    for model in (EmbeddingRow, MatchRow, UserState, Opportunity, SourceStatus, RefreshRun, AppMeta, Profile):
        session.exec(delete(model))  # type: ignore[call-overload]
    session.commit()


def seed_fixtures(session: Session) -> int:
    """Wipe the DB and load shared/fixtures. Returns the number of opportunities."""
    wipe(session)
    raw = json.loads((FIXTURES_DIR / "opportunities.json").read_text(encoding="utf-8"))
    anchor = _parse(raw["anchor"])
    assert anchor is not None
    delta = timedelta(days=(datetime.now(timezone.utc) - anchor).days)

    sources: dict[str, set[str]] = {}
    for it in raw["items"]:
        dts = {f: _shift(it.get(f), delta) for f in _OPP_DT}
        fetched = dts["fetched_at"] or utcnow()
        schema_obj = OppSchema.model_validate({**{k: it.get(k) for k in _OPP_FIELDS}, "id": it["id"], **dts, "fetched_at": fetched})
        session.add(
            Opportunity(
                id=it["id"],
                **{k: it.get(k) for k in _OPP_FIELDS},
                posted_at=dts["posted_at"],
                deadline=dts["deadline"],
                starts_at=dts["starts_at"],
                ends_at=dts["ends_at"],
                fetched_at=fetched,
                first_seen_at=fetched,
                content_hash=_content_hash(schema_obj),
            )
        )
    session.flush()  # parents first: MatchRow/UserState have FKs but no ORM relationships to order the inserts
    for it in raw["items"]:
        m = it["match"]
        session.add(
            MatchRow(
                opportunity_id=it["id"],
                score=m["score"],
                reasons=m["reasons"],
                missing_skills=m["missing_skills"],
                llm_summary=m.get("llm_summary"),
                profile_hash=None,
            )
        )
        st = it["state"]
        if st["status"] != "new" or st.get("notes"):
            session.add(UserState(opportunity_id=it["id"], status=st["status"], notes=st.get("notes", ""), updated_at=_shift(st.get("updated_at"), delta)))
        sources.setdefault(it["source"], set()).add(it["type"])

    now = utcnow()
    counts = {k: sum(1 for i in raw["items"] if i["source"] == k) for k in sources}
    for key in sorted(sources):
        types = sources[key]
        session.add(
            SourceStatus(
                key=key,
                name=key.capitalize() + " (mock)",
                type=next(iter(types)) if len(types) == 1 else "mixed",
                enabled=True,
                last_run=now - timedelta(hours=2),
                last_count=counts[key],
                last_error=None,
            )
        )
    session.add(AppMeta(key=LAST_REFRESH_KEY, value=(now - timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M:%SZ")))

    prof = json.loads((FIXTURES_DIR / "profile.json").read_text(encoding="utf-8"))
    p = Profile(
        id=1,
        github_username=prof.get("github_username"),
        resume_filename=prof.get("resume_filename"),
        resume_uploaded_at=_shift(prof.get("resume_uploaded_at"), delta),
        resume_text=prof.get("resume_text_preview"),
        skills=prof.get("skills", []),
        github_languages=prof.get("github_languages", []),
        github_topics=prof.get("github_topics", []),
        preferences=prof.get("preferences", {}),
        updated_at=_shift(prof.get("updated_at"), delta),
    )
    session.add(p)
    session.commit()
    return len(raw["items"])
