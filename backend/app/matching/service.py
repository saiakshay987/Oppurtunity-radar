"""Scoring orchestration: DB -> (embeddings + rules) -> MatchRow.

`rescore()` is synchronous and CPU/IO heavy (first call may load the embedding model); call it from a worker
thread (`asyncio.to_thread`) with its own Session, never directly on the event loop.
"""
from __future__ import annotations

import hashlib
import logging
import threading
from datetime import datetime

from sqlmodel import Session, select

from ..config import settings
from ..models import MatchRow, Opportunity, utcnow
from ..profile.service import build_profile_document, get_profile_row, profile_hash
from .embedder import compute_similarities, opportunity_text, text_hash
from .scoring import ProfileView, rank_missing_skills, score_opportunity

log = logging.getLogger("oppradar.matching")

_RESCORE_LOCK = threading.Lock()


def build_view(row) -> ProfileView:
    from ..profile.skills import slugify

    skills = set(row.skills or []) | {slugify(x) for x in (row.github_languages or [])} | {slugify(x) for x in (row.github_topics or [])}
    return ProfileView.from_preferences(skills, row.preferences or {})


def llm_key(phash: str, opp: Opportunity) -> str:
    """Identifies (profile version, opportunity content) a stored LLM verdict belongs to."""
    return hashlib.sha1(f"{phash}:{text_hash(opportunity_text(opp))}".encode("utf-8")).hexdigest()[:16]


def current_profile_hash(session: Session) -> str:
    return profile_hash(get_profile_row(session))


def rescore(session: Session, only_ids: list[str] | None = None, *, now: datetime | None = None) -> int:
    """(Re)compute MatchRow for every opportunity (or only `only_ids`) against the current profile.

    Always scores the whole corpus (cheap thanks to the embedding cache) because the missing-skill ranking and the
    TF-IDF fallback depend on all items; only rows for `only_ids` are written when given.
    Returns the number of rows written.
    """
    with _RESCORE_LOCK:
        now = now or utcnow()
        row = get_profile_row(session)
        doc = build_profile_document(row)
        phash = profile_hash(row)
        view = build_view(row)
        opps = list(session.exec(select(Opportunity)))
        if not opps:
            return 0

        sims = compute_similarities(session, doc, opps)
        results = {o.id: score_opportunity(o, view, sims.values.get(o.id, 0.0), now) for o in opps}
        ranked_ids = [o.id for o in sorted(opps, key=lambda o: (-results[o.id].score, o.id))]
        missing = rank_missing_skills({oid: r.missing_candidates for oid, r in results.items()}, ranked_ids)

        wanted = set(only_ids) if only_ids is not None else None
        existing = {m.opportunity_id: m for m in session.exec(select(MatchRow))}
        keep_llm = settings.llm_enabled
        written = 0
        for o in opps:
            if wanted is not None and o.id not in wanted:
                continue
            r = results[o.id]
            key = llm_key(phash, o)
            old = existing.get(o.id)
            has_verdict = keep_llm and old is not None and old.llm_key == key
            adjust, summary = (old.llm_adjust, old.llm_summary) if has_verdict else (0, None)  # type: ignore[union-attr]
            score = int(min(100, max(0, r.score + adjust)))
            if old is None:
                old = MatchRow(opportunity_id=o.id)
                session.add(old)
            old.score = score
            old.reasons = r.reasons[:4]
            old.missing_skills = missing.get(o.id, [])[:5]
            old.llm_summary = summary
            old.llm_adjust = adjust
            old.llm_key = key if has_verdict else None
            old.profile_hash = phash
            old.computed_at = utcnow()
            written += 1
        session.commit()
        log.info("scored %d opportunities (%s similarity)", written, sims.backend)
        return written


def profile_needs_rescore(session: Session) -> bool:
    """True when any stored MatchRow was computed for a different profile version."""
    phash = current_profile_hash(session)
    stale = session.exec(select(MatchRow.opportunity_id).where((MatchRow.profile_hash != phash) | (MatchRow.profile_hash.is_(None))).limit(1)).first()  # type: ignore[union-attr]
    return stale is not None
