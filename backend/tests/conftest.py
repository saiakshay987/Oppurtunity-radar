import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))


@pytest.fixture(autouse=True)
def isolated_app(tmp_path, monkeypatch):
    """Every test gets its own empty SQLite DB, no scheduler, no LLM/GitHub token, TF-IDF similarity
    (so tests never download or load sentence-transformers)."""
    from app import db
    from app.config import settings
    from app.matching import embedder

    db.use_database(tmp_path / "test.db")
    monkeypatch.setattr(settings, "USE_FIXTURES", False)
    monkeypatch.setattr(settings, "ENABLE_SCHEDULER", False)
    monkeypatch.setattr(settings, "EMBEDDING_BACKEND", "tfidf")
    monkeypatch.setattr(settings, "LLM_BASE_URL", None)
    monkeypatch.setattr(settings, "LLM_MODEL", None)
    monkeypatch.setattr(settings, "LLM_API_KEY", None)
    monkeypatch.setattr(settings, "GITHUB_TOKEN", None)
    db.init_db()
    embedder.reset_model_state()
    yield
