"""Refresh pipeline: run collectors -> normalize -> dedupe -> store -> score.

Collectors are imported dynamically (`collectors.registry`) and whatever is registered at run time is used,
so Agent A's modules can land independently. Everything here is defensive: one bad collector / item never
breaks a run, and `run_refresh` never raises.

Expiry: an opportunity is "expired" when its deadline has passed. That is derived from `deadline` at query
time (api/opportunities.py, include_expired=false by default) rather than stored, so it can never go stale.
"""
from __future__ import annotations

import asyncio
import hashlib
import importlib
import json
import logging
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Callable

from rapidfuzz import fuzz
from sqlmodel import Session, select

from . import db
from .collectors.base import Collector, PoliteClient, make_id
from .config import settings
from .matching import service as matching_service
from .models import AppMeta, RefreshRun, SourceStatus, utcnow
from .models import Opportunity as OppRow
from .profile.skills import extract_skills, normalize_tags
from .schemas import (
    DeadlineSource,
    Opportunity,
    RefreshRunOut,
    RunStatus,
    SourceRunResult,
    SourceRunStatus,
    to_utc,
)

log = logging.getLogger("oppradar.pipeline")

COLLECTOR_TIMEOUT_S = 600.0
FUZZY_TITLE_RATIO = 90
FUZZY_TITLE_STRICT = 97
MAX_TAGS = 15
MAX_DESCRIPTION = 4000
LAST_REFRESH_KEY = "last_refresh_at"
_ID_RE = re.compile(r"^[0-9a-f]{40}$")


# ---------------------------------------------------------------- helpers
def new_run_id() -> str:
    """Return a run id like `r_20261209_060000_ab12`."""
    return f"r_{utcnow():%Y%m%d_%H%M%S}_{secrets.token_hex(2)}"


def _utc(dt: datetime | None) -> datetime | None:
    """Collectors may emit naive datetimes (= UTC); the DB wants aware UTC."""
    return to_utc(dt) if dt is not None else None


def _load_registry() -> list[Collector]:
    """All registered collectors (enabled or not). Import errors in Agent A's modules yield []."""
    try:
        reg = importlib.import_module("app.collectors.registry")
        return list(reg.COLLECTORS)
    except Exception as e:  # noqa: BLE001
        log.warning("could not load collector registry: %s: %s", type(e).__name__, e)
        return []


def select_collectors(keys: list[str] | None) -> tuple[list[Collector], list[Collector]]:
    """(to_run, skipped). With explicit keys, those collectors run even if disabled-by-default."""
    all_c = _load_registry()
    if keys:
        wanted = set(keys)
        return [c for c in all_c if c.key in wanted], []
    return [c for c in all_c if c.enabled], [c for c in all_c if not c.enabled]


# ---------------------------------------------------------------- run bookkeeping
def active_run_id(session: Session) -> str | None:
    r = session.exec(select(RefreshRun).where(RefreshRun.status.in_(["queued", "running"]))).first()  # type: ignore[attr-defined]
    return r.id if r else None


def create_run(session: Session) -> str | None:
    """Insert a queued RefreshRun, or None when one is already queued/running."""
    if active_run_id(session) is not None:
        return None
    run = RefreshRun(id=new_run_id(), status="queued", started_at=utcnow(), per_source={}, new_count=0)
    session.add(run)
    session.commit()
    return run.id


def mark_stale_runs() -> int:
    """After a crash/restart no refresh can still be running: fail any leftovers."""
    with db.new_session() as s:
        stale = list(s.exec(select(RefreshRun).where(RefreshRun.status.in_(["queued", "running"]))))  # type: ignore[attr-defined]
        for r in stale:
            r.status = "failed"
            r.finished_at = utcnow()
            r.error = "interrupted (server restarted)"
            s.add(r)
        s.commit()
        return len(stale)


def run_to_schema(run: RefreshRun) -> RefreshRunOut:
    return RefreshRunOut(
        run_id=run.id,
        status=RunStatus(run.status),
        started_at=run.started_at,
        finished_at=run.finished_at,
        per_source={k: SourceRunResult.model_validate(v) for k, v in (run.per_source or {}).items()},
        new_count=run.new_count,
    )


def _update_run(run_id: str, **fields) -> None:
    with db.new_session() as s:
        run = s.get(RefreshRun, run_id)
        if run is None:
            return
        for k, v in fields.items():
            setattr(run, k, v)
        s.add(run)
        s.commit()


def _set_source_result(run_id: str, key: str, result: SourceRunResult) -> None:
    with db.new_session() as s:
        run = s.get(RefreshRun, run_id)
        if run is None:
            return
        per = dict(run.per_source or {})
        per[key] = result.model_dump(mode="json")
        run.per_source = per  # reassign: SQLAlchemy does not track in-place JSON mutation
        s.add(run)
        s.commit()


def sync_source_rows(collectors: list[Collector]) -> None:
    """Make sure every registered collector has a SourceStatus row with current name/type/enabled."""
    with db.new_session() as s:
        for c in collectors:
            row = s.get(SourceStatus, c.key) or SourceStatus(key=c.key)
            row.name = c.name
            row.type = getattr(c.type, "value", c.type)
            row.enabled = bool(c.enabled)
            s.add(row)
        s.commit()


# ---------------------------------------------------------------- collect
async def collect_all(
    collectors: list[Collector], client: PoliteClient, on_progress: Callable[[str, SourceRunResult], None] | None = None
) -> dict[str, tuple[list[Opportunity], SourceRunResult]]:
    """Run collectors concurrently (different hosts run in parallel; PoliteClient throttles per host).

    Returns {collector.key: (normalized items, per-source result)}. A failing collector yields
    ([], SourceRunResult(status="error", error=...)) and never breaks the run.
    `on_progress(key, SourceRunResult)` is called as each collector finishes.
    """

    async def one(c: Collector) -> tuple[str, list[Opportunity], SourceRunResult]:
        try:
            items, err = await asyncio.wait_for(c.collect(client), timeout=COLLECTOR_TIMEOUT_S)
            if err:
                res = SourceRunResult(status=SourceRunStatus.error, count=0, error=err[:500])
                items = []
            else:
                # ATS collectors report boards that failed while the collector as a whole succeeded
                partial = {str(k): str(v)[:200] for k, v in (getattr(c, "last_errors", None) or {}).items()}
                res = SourceRunResult(status=SourceRunStatus.ok, count=len(items), partial_errors=partial)
        except asyncio.TimeoutError:
            items, res = [], SourceRunResult(status=SourceRunStatus.error, error=f"timed out after {int(COLLECTOR_TIMEOUT_S)}s")
        except Exception as e:  # noqa: BLE001 - includes a collector that violates the never-raise contract
            log.warning("collector %s crashed: %s", c.key, e)
            items, res = [], SourceRunResult(status=SourceRunStatus.error, error=f"{type(e).__name__}: {e}"[:500])
        if on_progress is not None:
            try:
                on_progress(c.key, res)
            except Exception as e:  # noqa: BLE001
                log.debug("progress callback failed: %s", e)
        return c.key, items, res

    gathered = await asyncio.gather(*(one(c) for c in collectors), return_exceptions=True)
    out: dict[str, tuple[list[Opportunity], SourceRunResult]] = {}
    for c, g in zip(collectors, gathered):
        if isinstance(g, BaseException):  # defensive: `one` should not raise
            out[c.key] = ([], SourceRunResult(status=SourceRunStatus.error, error=f"{type(g).__name__}: {g}"[:500]))
        else:
            out[g[0]] = (g[1], g[2])
    return out


# ---------------------------------------------------------------- normalize
def normalize(item: Opportunity) -> Opportunity | None:
    """Final clean-up of one collector item into contract shape (None = drop it)."""
    title = (item.title or "").strip()
    url = (item.url or "").strip()
    if not title or not url:
        return None
    oid = item.id if _ID_RE.match(item.id or "") else make_id(url)
    tags = normalize_tags(item.tags or [])
    if len(tags) < 6:  # sparse tags: add skills mentioned in the title/description (helps overlap + missing skills)
        for s in extract_skills(f"{title}\n{item.description or ''}"):
            if s not in tags:
                tags.append(s)
    countries = list(dict.fromkeys(c.strip().upper() for c in item.countries or [] if c and c.strip()))
    deadline = item.deadline
    source = item.deadline_source
    if deadline is None:
        source = DeadlineSource.none
    elif source == DeadlineSource.none:
        source = DeadlineSource.inferred
    contact = item.contact
    if contact is not None and not any((contact.email, contact.website, contact.linkedin, contact.person)):
        contact = None
    return item.model_copy(
        update={
            "id": oid,
            "title": title,
            "org": (item.org or "").strip() or "Unknown",
            "url": url,
            "description": (item.description or "")[:MAX_DESCRIPTION],
            "tags": tags[:MAX_TAGS],
            "countries": countries,
            "deadline_source": source,
            "contact": contact,
        }
    )


# ---------------------------------------------------------------- dedupe
def _richness(o: Opportunity) -> tuple[int, int, int]:
    filled = sum(
        1
        for v in (
            o.org_logo, o.contact, o.location, o.compensation, o.posted_at, o.deadline, o.starts_at, o.ends_at, o.eligibility,
            o.description, o.tags, o.countries,
        )
        if v
    )
    explicit = 1 if (o.deadline is not None and o.deadline_source == DeadlineSource.explicit) else 0
    return (explicit, filled, len(o.description or ""))


def _merge(a: Opportunity, b: Opportunity) -> Opportunity:
    """Keep the richer record; union tags/countries; fill its empty fields from the other."""
    rich, poor = (a, b) if _richness(a) >= _richness(b) else (b, a)
    upd: dict = {
        "tags": list(dict.fromkeys([*rich.tags, *poor.tags]))[:MAX_TAGS],
        "countries": list(dict.fromkeys([*rich.countries, *poor.countries])),
    }
    for f in ("org_logo", "contact", "location", "compensation", "posted_at", "starts_at", "ends_at", "eligibility"):
        if getattr(rich, f) in (None, "") and getattr(poor, f) not in (None, ""):
            upd[f] = getattr(poor, f)
    if rich.deadline is None and poor.deadline is not None:
        upd["deadline"], upd["deadline_source"] = poor.deadline, poor.deadline_source
    if not rich.description and poor.description:
        upd["description"] = poor.description
    if rich.is_remote is False and poor.is_remote:
        upd["is_remote"] = True
    return rich.model_copy(update=upd)


def _org_key(org: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", org.lower())


_CITY_ALIASES = {
    "nyc": "new york", "ny": "new york", "sf": "san francisco", "la": "los angeles", "gurgaon": "gurugram",
    "bangalore": "bengaluru", "bombay": "mumbai", "madras": "chennai", "calcutta": "kolkata",
}


def _place_parts(loc: str) -> list[str]:
    """'SF; NYC' -> ['san francisco', 'new york']; 'Gurgaon, Haryana' -> ['gurugram haryana'] (aliases applied)."""
    out = []
    for part in re.split(r"[;|/]", loc.lower()):
        words = [_CITY_ALIASES.get(w, w) for w in re.sub(r"[^\w ]+", " ", part).split()]
        if words:
            out.append(" ".join(words))
    return out


def _same_place(a: Opportunity, b: Opportunity) -> bool:
    """Two postings of the same title in different (non-remote) cities are different postings."""
    if a.is_remote or b.is_remote or not a.location or not b.location:
        return True
    for la in _place_parts(a.location):
        for lb in _place_parts(b.location):
            if la == lb or la in lb or lb in la or fuzz.ratio(la, lb) >= 80:
                return True
    return False


def _numbers(title: str) -> list[str]:
    return re.findall(r"\d+", title)


def _title_tokens(title: str) -> frozenset[str]:
    return frozenset(re.findall(r"[a-z0-9+#.]+", title.lower()))


def _same_title(a: str, b: str) -> bool:
    """Same wording (ignoring case, punctuation, word order) or a near-identical typo/plural variant.

    A bare "ratio > 90" merged different roles whose titles differ by one word ("Software Engineering Intern, Frontend"
    vs "..., iOS"), so a differing word now blocks the merge unless the strings are almost identical (ratio >= 97).
    """
    if _title_tokens(a) == _title_tokens(b):
        return True
    return fuzz.ratio(a.lower(), b.lower()) >= FUZZY_TITLE_STRICT


def _is_duplicate(a, b) -> bool:
    """Fuzzy "same posting" test for two records of the same org + type (duck-typed: title, location, is_remote)."""
    return fuzz.ratio(a.title.lower(), b.title.lower()) > FUZZY_TITLE_RATIO and _same_title(a.title, b.title) and _numbers(a.title) == _numbers(b.title) and _same_place(a, b)


def dedupe(items: list[Opportunity]) -> list[Opportunity]:
    """Remove duplicates: same `id` (canonical URL), then fuzzy: same org + same type + rapidfuzz title ratio > 90
    (unless the titles carry different numbers - "Summer 2026" vs "Summer 2027", "Round 1" vs "Round 2" - or the
    postings are in different cities). When merging, the richer record wins (explicit deadline over inferred, more filled
    fields, longer description) and tags/countries are unioned. Output order is stable (first occurrence).
    """
    by_id: dict[str, Opportunity] = {}
    for it in items:
        by_id[it.id] = _merge(by_id[it.id], it) if it.id in by_id else it

    groups: dict[tuple[str, str], list[Opportunity]] = {}
    for it in by_id.values():
        groups.setdefault((_org_key(it.org), it.type.value), []).append(it)

    out: list[Opportunity] = []
    for grp in groups.values():
        kept: list[Opportunity] = []
        for it in grp:
            for i, k in enumerate(kept):
                if _is_duplicate(it, k):
                    kept[i] = _merge(k, it)
                    break
            else:
                kept.append(it)
        out.extend(kept)
    order = {it.id: i for i, it in enumerate(by_id.values())}
    out.sort(key=lambda o: order.get(o.id, 1_000_000))
    return out


def reconcile_with_db(session: Session, items: list[Opportunity]) -> tuple[list[Opportunity], int]:
    """Cross-run dedupe: an item whose id is new but which is a fuzzy duplicate (same guards as `dedupe`) of a row
    already stored under another URL is folded into that row, so the stored id/url/source (and the user's state on
    it) stay stable and the richer data enriches it. Rows whose id is itself in `items` are independent postings and
    are never matched. Returns (items, number folded)."""
    if not items:
        return items, 0
    batch_ids = {it.id for it in items}
    known: set[str] = set()
    ids = list(batch_ids)
    for i in range(0, len(ids), 500):
        known.update(session.exec(select(OppRow.id).where(OppRow.id.in_(ids[i : i + 500]))).all())  # type: ignore[attr-defined]
    fresh = [it for it in items if it.id not in known]
    if not fresh:
        return items, 0
    wanted = {(_org_key(it.org), it.type.value) for it in fresh}
    index: dict[tuple[str, str], list[OppRow]] = {}
    for row in session.exec(select(OppRow)):
        if row.id in batch_ids:
            continue
        key = (_org_key(row.org), row.type)
        if key in wanted:
            index.setdefault(key, []).append(row)
    if not index:
        return items, 0
    out: list[Opportunity] = []
    folded = 0
    for it in items:
        match = None
        if it.id not in known:
            match = next((r for r in index.get((_org_key(it.org), it.type.value), []) if _is_duplicate(it, r)), None)
        if match is None:
            out.append(it)
            continue
        folded += 1
        stored = Opportunity.model_validate(match)
        merged = _merge(stored, it)
        out.append(merged.model_copy(update={"id": stored.id, "url": stored.url, "source": stored.source, "fetched_at": it.fetched_at}))
    # two fresh items can fold into the same stored row
    final: dict[str, Opportunity] = {}
    for o in out:
        final[o.id] = _merge(final[o.id], o) if o.id in final else o
    return list(final.values()), folded


# ---------------------------------------------------------------- store
def _content_hash(o: Opportunity) -> str:
    payload = o.model_dump(mode="json", exclude={"fetched_at"})
    return hashlib.sha1(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()


def _to_row_fields(o: Opportunity) -> dict:
    return {
        "source": o.source,
        "type": o.type.value,
        "title": o.title,
        "org": o.org,
        "org_logo": o.org_logo,
        "url": o.url,
        "contact": o.contact.model_dump() if o.contact else None,
        "description": o.description,
        "location": o.location,
        "is_remote": o.is_remote,
        "countries": list(o.countries),
        "compensation": o.compensation,
        "tags": list(o.tags),
        "posted_at": _utc(o.posted_at),
        "deadline": _utc(o.deadline),
        "deadline_source": o.deadline_source.value,
        "starts_at": _utc(o.starts_at),
        "ends_at": _utc(o.ends_at),
        "eligibility": o.eligibility,
        "content_hash": _content_hash(o),
    }


def upsert(session: Session, items: list[Opportunity]) -> tuple[list[str], list[str]]:
    """Upsert; returns (inserted ids, updated ids). User state (UserState rows) is never touched."""
    inserted: list[str] = []
    updated: list[str] = []
    now = utcnow()
    existing: dict[str, OppRow] = {}
    ids = [o.id for o in items]
    for i in range(0, len(ids), 500):
        for row in session.exec(select(OppRow).where(OppRow.id.in_(ids[i : i + 500]))):  # type: ignore[attr-defined]
            existing[row.id] = row
    for o in items:
        fields = _to_row_fields(o)
        row = existing.get(o.id)
        if row is None:
            session.add(OppRow(id=o.id, first_seen_at=now, fetched_at=now, **fields))
            inserted.append(o.id)
        else:
            row.fetched_at = now
            if row.content_hash != fields["content_hash"]:
                for k, v in fields.items():
                    setattr(row, k, v)
                updated.append(o.id)
            session.add(row)
    session.commit()
    return inserted, updated


def store(session: Session, items: list[Opportunity]) -> tuple[int, int]:
    """Upsert opportunities. New rows get `first_seen_at=now`; existing rows keep user state.
    Returns (inserted_count, updated_count).
    """
    ins, upd = upsert(session, items)
    return len(ins), len(upd)


# ---------------------------------------------------------------- score
def score_all(session: Session, only_ids: list[str] | None = None) -> int:
    """(Re)compute MatchRow for all (or given) opportunities against the current Profile using
    app.matching. Returns number of rows scored.
    """
    return matching_service.rescore(session, only_ids)


async def rescore_async() -> int:
    """Rescore everything off the event loop (own Session), then kick the optional LLM re-rank."""

    def _work() -> int:
        with db.new_session() as s:
            return score_all(s)

    try:
        n = await asyncio.to_thread(_work)
    except Exception as e:  # noqa: BLE001 - scoring must never take the app down
        log.exception("rescoring failed: %s", e)
        return 0
    from .matching.llm import schedule_rerank

    schedule_rerank()
    return n


# ---------------------------------------------------------------- run
def _persist_sources(per_source: dict[str, SourceRunResult], collectors: list[Collector], finished: datetime) -> None:
    with db.new_session() as s:
        by_key = {c.key: c for c in collectors}
        for key, res in per_source.items():
            if res.status == SourceRunStatus.skipped:
                continue
            row = s.get(SourceStatus, key) or SourceStatus(key=key)
            c = by_key.get(key)
            if c is not None:
                row.name, row.type, row.enabled = c.name, getattr(c.type, "value", c.type), bool(c.enabled)
            row.last_run = finished
            row.last_count = res.count if res.status == SourceRunStatus.ok else 0
            row.last_error = res.error if res.status == SourceRunStatus.error else None
            row.partial_errors = dict(res.partial_errors) if res.status == SourceRunStatus.ok else None
            s.add(row)
        meta = s.get(AppMeta, LAST_REFRESH_KEY) or AppMeta(key=LAST_REFRESH_KEY)
        meta.value = finished.strftime("%Y-%m-%dT%H:%M:%SZ")
        s.add(meta)
        s.commit()


async def run_refresh(run_id: str, sources: list[str] | None = None) -> RefreshRunOut:
    """Execute one full refresh and persist progress to the RefreshRun row `run_id`.

    Steps: mark run running -> `collect_all` -> `dedupe` -> `store` -> `score_all`
    -> update SourceStatus rows + AppMeta.last_refresh_at -> mark run done (or failed).
    Must never raise: errors are recorded on the run / source rows.
    """
    # One-at-a-time is enforced by `create_run` (DB check for a queued/running row), not by an in-process lock.
    try:
        await _run(run_id, sources)
    except Exception as e:  # noqa: BLE001
        log.exception("refresh %s crashed", run_id)
        _update_run(run_id, status="failed", finished_at=utcnow(), error=f"{type(e).__name__}: {e}"[:500])
    with db.new_session() as s:
        run = s.get(RefreshRun, run_id)
        if run is None:  # run row vanished (e.g. DB reset): report an empty failed run
            return RefreshRunOut(run_id=run_id, status=RunStatus.failed)
        return run_to_schema(run)


async def _run(run_id: str, sources: list[str] | None) -> None:
    to_run, skipped = select_collectors(sources)
    await asyncio.to_thread(sync_source_rows, to_run + skipped)
    per_source: dict[str, SourceRunResult] = {c.key: SourceRunResult(status=SourceRunStatus.running) for c in to_run}
    per_source.update({c.key: SourceRunResult(status=SourceRunStatus.skipped) for c in skipped})
    _update_run(run_id, status="running", started_at=utcnow(), per_source={k: v.model_dump(mode="json") for k, v in per_source.items()})

    def on_progress(key: str, res: SourceRunResult) -> None:
        per_source[key] = res
        _set_source_result(run_id, key, res)

    results: dict[str, tuple[list[Opportunity], SourceRunResult]] = {}
    if to_run:
        async with PoliteClient() as client:
            results = await collect_all(to_run, client, on_progress)

    collected: list[Opportunity] = []
    key_of: dict[str, str] = {}  # opportunity id -> key of the collector that returned it (first wins)
    for key, (items, res) in results.items():
        per_source[key] = res
        for it in items:
            try:
                n = normalize(it)
            except Exception as e:  # noqa: BLE001
                log.debug("normalize failed for %s item: %s", key, e)
                continue
            if n is not None:
                collected.append(n)
                key_of.setdefault(n.id, key)
    unique = dedupe(collected)

    def _store_all() -> tuple[list[str], list[str]]:
        nonlocal unique
        with db.new_session() as s:
            unique, folded = reconcile_with_db(s, unique)
            if folded:
                log.info("cross-run dedupe: folded %d new posting(s) into rows already stored under another URL", folded)
            return upsert(s, unique)

    inserted, _updated = await asyncio.to_thread(_store_all)
    new_by_source: dict[str, int] = {}
    for oid in inserted:
        k = key_of.get(oid, "")
        new_by_source[k] = new_by_source.get(k, 0) + 1
    for key, res in per_source.items():
        if res.status == SourceRunStatus.ok:
            res.new = new_by_source.get(key, 0)

    finished = utcnow()
    await asyncio.to_thread(_persist_sources, per_source, to_run + skipped, finished)

    await rescore_async()

    attempted = [r for r in per_source.values() if r.status in (SourceRunStatus.ok, SourceRunStatus.error)]
    all_failed = bool(attempted) and all(r.status == SourceRunStatus.error for r in attempted)
    _update_run(
        run_id,
        status="failed" if all_failed else "done",
        finished_at=utcnow(),
        per_source={k: v.model_dump(mode="json") for k, v in per_source.items()},
        new_count=len(inserted),
        error="all sources failed" if all_failed else None,
    )


# ---------------------------------------------------------------- scheduler
def last_refresh_at() -> datetime | None:
    with db.new_session() as s:
        meta = s.get(AppMeta, LAST_REFRESH_KEY)
        if meta is None or not meta.value:
            return None
        try:
            return datetime.strptime(meta.value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        except ValueError:
            return None


def refresh_is_due() -> bool:
    last = last_refresh_at()
    return last is None or utcnow() - last >= timedelta(hours=settings.REFRESH_INTERVAL_HOURS)


async def scheduled_refresh() -> None:
    """APScheduler entrypoint: create a RefreshRun and call `run_refresh` (skip if one is running)."""
    with db.new_session() as s:
        run_id = create_run(s)
    if run_id is None:
        log.info("scheduled refresh skipped: a refresh is already running")
        return
    await run_refresh(run_id)
