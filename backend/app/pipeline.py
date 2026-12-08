"""Refresh pipeline: run collectors -> normalize -> dedupe -> store -> score.

Signatures + docstrings only (owner: B-core, with A-collectors providing the collectors).
"""
from __future__ import annotations

from sqlmodel import Session

from .collectors.base import Collector, PoliteClient
from .schemas import Opportunity, RefreshRunOut, SourceRunResult


def new_run_id() -> str:
    """Return a run id like `r_20261209_060000_ab12`."""
    raise NotImplementedError


async def run_refresh(run_id: str, sources: list[str] | None = None) -> RefreshRunOut:
    """Execute one full refresh and persist progress to the RefreshRun row `run_id`.

    Steps: mark run running -> `collect_all` -> `dedupe` -> `store` -> `score_all`
    -> update SourceStatus rows + AppMeta.last_refresh_at -> mark run done (or failed).
    Must never raise: errors are recorded on the run / source rows.
    """
    raise NotImplementedError


async def scheduled_refresh() -> None:
    """APScheduler entrypoint: create a RefreshRun and call `run_refresh` (skip if one is running)."""
    raise NotImplementedError


async def collect_all(
    collectors: list[Collector], client: PoliteClient, on_progress=None
) -> dict[str, tuple[list[Opportunity], SourceRunResult]]:
    """Run collectors concurrently (different hosts run in parallel; PoliteClient throttles per host).

    Returns {collector.key: (normalized items, per-source result)}. A failing collector yields
    ([], SourceRunResult(status="error", error=...)) and never breaks the run.
    `on_progress(key, SourceRunResult)` is called as each collector finishes.
    """
    raise NotImplementedError


def dedupe(items: list[Opportunity]) -> list[Opportunity]:
    """Remove duplicates: same `id` (canonical URL), then fuzzy (rapidfuzz) on org+title+type
    within the same deadline window. When merging, keep the richer record (more non-null fields,
    explicit deadline over inferred) and union tags/countries.
    """
    raise NotImplementedError


def store(session: Session, items: list[Opportunity]) -> tuple[int, int]:
    """Upsert opportunities. New rows get `first_seen_at=now`; existing rows keep user state.
    Returns (inserted_count, updated_count).
    """
    raise NotImplementedError


def score_all(session: Session, only_ids: list[str] | None = None) -> int:
    """(Re)compute MatchRow for all (or given) opportunities against the current Profile using
    app.matching. Returns number of rows scored.
    """
    raise NotImplementedError
