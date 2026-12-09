"""Semantic similarity between the profile document and opportunities.

Primary backend: sentence-transformers `all-MiniLM-L6-v2` on CPU, lazy-loaded once per process.
Fallback: scikit-learn TF-IDF (used when sentence-transformers/torch cannot be imported, the model cannot be
loaded (e.g. offline first run), or EMBEDDING_BACKEND=tfidf). Nothing in here may crash the app: every failure
degrades to TF-IDF and, as a last resort, to zero similarity.

Opportunity embeddings are cached in SQLite (EmbeddingRow) keyed by opportunity id + sha1(text) + model.
"""
from __future__ import annotations

import hashlib
import logging
import threading
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

import numpy as np
from sqlmodel import Session, select

from ..config import settings
from ..models import EmbeddingRow, Opportunity

log = logging.getLogger("oppradar.embedder")

MODEL_NAME = "all-MiniLM-L6-v2"
BACKEND_MINILM = "minilm"
BACKEND_TFIDF = "tfidf"

# raw cosine similarity -> 0..1. Cosines are not comparable across models, so each backend has its own
# calibration: "unrelated" ~ lo, "clearly the same domain" ~ hi.
CALIBRATION = {BACKEND_MINILM: (0.10, 0.60), BACKEND_TFIDF: (0.0, 0.30)}

OPP_TEXT_DESC_CHARS = 1200
PROFILE_CHUNK_CHARS = 900
PROFILE_MAX_CHUNKS = 6
BATCH_SIZE = 32

_lock = threading.Lock()
_model: Any = None
_model_failed = False


def reset_model_state() -> None:
    """Forget a cached load failure / model (tests)."""
    global _model, _model_failed
    with _lock:
        _model = None
        _model_failed = False


def _load_model() -> Any | None:
    """The shared SentenceTransformer, or None when unavailable (then TF-IDF is used)."""
    global _model, _model_failed
    if settings.EMBEDDING_BACKEND == "tfidf":
        return None
    if _model is not None:
        return _model
    with _lock:
        if _model is not None:
            return _model
        if _model_failed:
            return None
        try:
            from sentence_transformers import SentenceTransformer  # noqa: PLC0415 - heavy, keep lazy

            _model = SentenceTransformer(MODEL_NAME, device="cpu")
            log.info("loaded embedding model %s", MODEL_NAME)
        except Exception as e:  # noqa: BLE001 - ImportError, OSError (offline), torch issues...
            _model_failed = True
            log.warning("sentence-transformers unavailable (%s: %s) - falling back to TF-IDF similarity", type(e).__name__, e)
            return None
    return _model


def current_backend() -> str:
    return BACKEND_MINILM if _load_model() is not None else BACKEND_TFIDF


# ---------------------------------------------------------------- texts
def opportunity_text(o: Opportunity) -> str:
    tags = ", ".join(o.tags or [])
    head = f"{o.title}. {o.org}. {o.type}."
    if tags:
        head += f" Skills: {tags}."
    return f"{head} {(o.description or '')[:OPP_TEXT_DESC_CHARS]}".strip()


def text_hash(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()


def profile_chunks(doc: str) -> list[tuple[str, float]]:
    """Split the profile document into <= PROFILE_MAX_CHUNKS chunks of ~PROFILE_CHUNK_CHARS (+ weight).

    The first chunk (roles / skills summary) gets weight 2 so it dominates the averaged vector.
    """
    chunks: list[str] = []
    for block in (b.strip() for b in doc.split("\n\n")):
        while len(block) > PROFILE_CHUNK_CHARS:
            cut = block.rfind(" ", 0, PROFILE_CHUNK_CHARS)
            cut = cut if cut > PROFILE_CHUNK_CHARS // 2 else PROFILE_CHUNK_CHARS
            chunks.append(block[:cut].strip())
            block = block[cut:].strip()
        if block:
            chunks.append(block)
    chunks = chunks[:PROFILE_MAX_CHUNKS]
    return [(c, 2.0 if i == 0 else 1.0) for i, c in enumerate(chunks)]


# ---------------------------------------------------------------- MiniLM path
def _encode(model: Any, texts: Sequence[str]) -> np.ndarray:
    vecs = model.encode(list(texts), batch_size=BATCH_SIZE, normalize_embeddings=True, show_progress_bar=False)
    return np.asarray(vecs, dtype=np.float32)


def _opportunity_vectors(session: Session, model: Any, opps: Sequence[Opportunity]) -> np.ndarray:
    """Matrix (len(opps), dim) using/refreshing the SQLite cache."""
    ids = [o.id for o in opps]
    texts = [opportunity_text(o) for o in opps]
    hashes = [text_hash(t) for t in texts]
    cached: dict[str, EmbeddingRow] = {}
    for i in range(0, len(ids), 500):
        for row in session.exec(select(EmbeddingRow).where(EmbeddingRow.opportunity_id.in_(ids[i : i + 500]))):  # type: ignore[attr-defined]
            cached[row.opportunity_id] = row

    vecs: list[np.ndarray | None] = [None] * len(opps)
    missing: list[int] = []
    for i, (oid, h) in enumerate(zip(ids, hashes)):
        row = cached.get(oid)
        if row is not None and row.text_hash == h and row.model == MODEL_NAME:
            vecs[i] = np.frombuffer(row.vector, dtype=np.float32)
        else:
            missing.append(i)
    if missing:
        fresh = _encode(model, [texts[i] for i in missing])
        for i, v in zip(missing, fresh):
            vecs[i] = v
            session.merge(
                EmbeddingRow(opportunity_id=ids[i], text_hash=hashes[i], model=MODEL_NAME, dim=int(v.shape[0]), vector=v.astype(np.float32).tobytes())
            )
        session.commit()
    return np.vstack(vecs) if vecs else np.zeros((0, 0), dtype=np.float32)


def _profile_vector(model: Any, doc: str) -> np.ndarray | None:
    chunks = profile_chunks(doc)
    if not chunks:
        return None
    vecs = _encode(model, [c for c, _ in chunks])
    w = np.asarray([w for _, w in chunks], dtype=np.float32)[:, None]
    v = (vecs * w).sum(axis=0)
    n = float(np.linalg.norm(v))
    return v / n if n > 0 else None


# ---------------------------------------------------------------- TF-IDF path
def _tfidf_similarities(doc: str, texts: Sequence[str]) -> np.ndarray:
    if not doc.strip() or not texts:
        return np.zeros(len(texts), dtype=np.float32)
    from sklearn.feature_extraction.text import TfidfVectorizer  # noqa: PLC0415
    from sklearn.metrics.pairwise import linear_kernel  # noqa: PLC0415

    vec = TfidfVectorizer(stop_words="english", sublinear_tf=True, ngram_range=(1, 2), min_df=1, max_features=60000)
    matrix = vec.fit_transform([doc, *texts])
    sims = linear_kernel(matrix[0], matrix[1:]).ravel()
    return sims.astype(np.float32)


# ---------------------------------------------------------------- public API
@dataclass(frozen=True)
class Similarities:
    backend: str
    values: dict[str, float]  # opportunity id -> calibrated similarity in [0, 1]
    raw: dict[str, float]  # opportunity id -> raw cosine


def calibrate(raw: float, backend: str) -> float:
    lo, hi = CALIBRATION[backend]
    return float(min(1.0, max(0.0, (raw - lo) / (hi - lo))))


def compute_similarities(session: Session, profile_doc: str, opps: Sequence[Opportunity]) -> Similarities:
    """Calibrated similarity of every opportunity to the profile document. Never raises."""
    if not opps:
        return Similarities(BACKEND_TFIDF, {}, {})
    if not profile_doc.strip():
        return Similarities(BACKEND_TFIDF, {o.id: 0.0 for o in opps}, {o.id: 0.0 for o in opps})

    model = _load_model()
    backend = BACKEND_TFIDF
    raw: np.ndarray | None = None
    if model is not None:
        try:
            pv = _profile_vector(model, profile_doc)
            if pv is not None:
                raw = _opportunity_vectors(session, model, opps) @ pv
                backend = BACKEND_MINILM
        except Exception as e:  # noqa: BLE001
            log.warning("embedding failed (%s: %s); using TF-IDF for this run", type(e).__name__, e)
            session.rollback()
            raw = None
    if raw is None:
        try:
            raw = _tfidf_similarities(profile_doc, [opportunity_text(o) for o in opps])
        except Exception as e:  # noqa: BLE001 - last resort: no semantic signal
            log.warning("TF-IDF similarity failed (%s: %s); semantic term set to 0", type(e).__name__, e)
            raw = np.zeros(len(opps), dtype=np.float32)
        backend = BACKEND_TFIDF
    return Similarities(
        backend,
        {o.id: calibrate(float(r), backend) for o, r in zip(opps, raw)},
        {o.id: float(r) for o, r in zip(opps, raw)},
    )
