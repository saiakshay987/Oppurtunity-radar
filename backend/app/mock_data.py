"""In-memory store backed by shared/fixtures (used while settings.USE_FIXTURES is true).

Every datetime in the fixtures is rebased by floor_days(now - anchor) so deadlines stay
relative to today (see shared/contract.md section 4). State/profile edits live in memory only.
"""
from __future__ import annotations

import json
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

from .config import FIXTURES_DIR
from .schemas import (
    OpportunityWithMatch,
    OppType,
    Preferences,
    Profile,
    RefreshRunOut,
    RunStatus,
    SortKey,
    SourceStatusOut,
    Status,
    to_utc,
)

_DT_FIELDS_OPP = ("posted_at", "deadline", "starts_at", "ends_at", "fetched_at")
_DT_FIELDS_PROFILE = ("resume_uploaded_at", "updated_at")


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _parse(s: str | None) -> datetime | None:
    if not s:
        return None
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def _shift(s: str | None, delta: timedelta) -> datetime | None:
    d = _parse(s)
    return d + delta if d else None


class FixtureStore:
    def __init__(self) -> None:
        raw = json.loads((FIXTURES_DIR / "opportunities.json").read_text(encoding="utf-8"))
        anchor = _parse(raw["anchor"])
        assert anchor is not None
        self.delta = timedelta(days=(now_utc() - anchor).days)

        self.items: dict[str, OpportunityWithMatch] = {}
        for it in raw["items"]:
            it = dict(it)
            for f in _DT_FIELDS_OPP:
                it[f] = _shift(it.get(f), self.delta)
            st = dict(it["state"])
            st["updated_at"] = _shift(st.get("updated_at"), self.delta)
            it["state"] = st
            obj = OpportunityWithMatch.model_validate(it)
            self.items[obj.id] = obj

        prof = json.loads((FIXTURES_DIR / "profile.json").read_text(encoding="utf-8"))
        for f in _DT_FIELDS_PROFILE:
            prof[f] = _shift(prof.get(f), self.delta)
        self.profile = Profile.model_validate(prof)
        self.runs: dict[str, RefreshRunOut] = {}
        self.last_refresh_at = now_utc() - timedelta(hours=2)

    # ---------- opportunities
    def query(
        self,
        *,
        types: list[OppType] | None = None,
        q: str | None = None,
        remote: bool | None = None,
        country: str | None = None,
        min_score: int = 0,
        statuses: list[Status] | None = None,
        due_within_days: int | None = None,
        include_expired: bool = False,
        sort: SortKey = SortKey.score,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[OpportunityWithMatch], int]:
        now = now_utc()
        out: list[OpportunityWithMatch] = []
        ql = q.lower().strip() if q else None
        cc = country.upper() if country else None
        for o in self.items.values():
            if types and o.type not in types:
                continue
            if statuses:
                if o.state.status not in statuses:
                    continue
            elif o.state.status == Status.hidden:
                continue
            if remote is not None and o.is_remote != remote:
                continue
            if cc and not (cc in o.countries or "GLOBAL" in o.countries or (o.is_remote and not o.countries)):
                continue
            if o.match.score < min_score:
                continue
            dl = to_utc(o.deadline) if o.deadline else None
            if not include_expired and dl is not None and dl < now:
                continue
            if due_within_days is not None and (dl is None or not (now <= dl <= now + timedelta(days=due_within_days))):
                continue
            if ql:
                hay = " ".join([o.title, o.org, o.description, " ".join(o.tags)]).lower()
                if ql not in hay:
                    continue
            out.append(o)

        far = datetime.max.replace(tzinfo=timezone.utc)
        old = datetime.min.replace(tzinfo=timezone.utc)
        if sort == SortKey.score:
            out.sort(key=lambda o: (-o.match.score, to_utc(o.deadline) if o.deadline else far))
        elif sort == SortKey.deadline:
            out.sort(key=lambda o: to_utc(o.deadline) if o.deadline else far)
        else:
            out.sort(key=lambda o: to_utc(o.posted_at) if o.posted_at else old, reverse=True)
        return out[offset : offset + limit], len(out)

    def get(self, opp_id: str) -> OpportunityWithMatch | None:
        return self.items.get(opp_id)

    def update_state(self, opp_id: str, status: Status | None, notes: str | None) -> OpportunityWithMatch | None:
        o = self.items.get(opp_id)
        if o is None:
            return None
        st = o.state.model_copy(
            update={
                **({"status": status} if status is not None else {}),
                **({"notes": notes} if notes is not None else {}),
                "updated_at": now_utc(),
            }
        )
        o = o.model_copy(update={"state": st})
        self.items[opp_id] = o
        return o

    # ---------- profile
    def update_profile(self, github_username: str | None, preferences: dict[str, Any] | None) -> Profile:
        upd: dict[str, Any] = {"updated_at": now_utc()}
        if github_username is not None:
            upd["github_username"] = github_username
        if preferences:
            merged = {**self.profile.preferences.model_dump(), **preferences}
            upd["preferences"] = Preferences.model_validate(merged)
        self.profile = self.profile.model_copy(update=upd)
        return self.profile

    def set_resume(self, filename: str) -> Profile:
        self.profile = self.profile.model_copy(
            update={"resume_filename": filename, "resume_uploaded_at": now_utc(), "updated_at": now_utc()}
        )
        return self.profile

    # ---------- refresh
    def start_refresh(self, sources: list[str] | None) -> str:
        now = now_utc()
        run_id = f"r_{now:%Y%m%d_%H%M%S}_{secrets.token_hex(2)}"
        keys = sources or [s.key for s in self.sources()]
        self.runs[run_id] = RefreshRunOut.model_validate(
            {
                "run_id": run_id,
                "status": RunStatus.done,
                "started_at": now,
                "finished_at": now,
                "per_source": {k: {"status": "ok", "count": 0, "new": 0, "error": None} for k in keys},
                "new_count": 0,
            }
        )
        self.last_refresh_at = now
        return run_id

    def sources(self) -> list[SourceStatusOut]:
        counts: dict[str, int] = {}
        types: dict[str, set[str]] = {}
        for o in self.items.values():
            counts[o.source] = counts.get(o.source, 0) + 1
            types.setdefault(o.source, set()).add(o.type.value)
        out = []
        for key in sorted(counts):
            t = types[key]
            out.append(
                SourceStatusOut(
                    key=key,
                    name=key.capitalize() + " (mock)",
                    type=next(iter(t)) if len(t) == 1 else "mixed",  # type: ignore[arg-type]
                    enabled=True,
                    last_run=self.last_refresh_at,
                    last_count=counts[key],
                    last_error=None,
                )
            )
        return out


_store: FixtureStore | None = None


def store() -> FixtureStore:
    global _store
    if _store is None:
        _store = FixtureStore()
    return _store
