"""Application settings, read from backend/.env (all optional)."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BACKEND_DIR.parent
SHARED_DIR = REPO_DIR / "shared"
FIXTURES_DIR = SHARED_DIR / "fixtures"
STATIC_DATA_DIR = BACKEND_DIR / "data"  # companies.yaml, skills.yaml (checked in)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    GITHUB_TOKEN: str | None = None
    LLM_BASE_URL: str | None = None
    LLM_API_KEY: str | None = None
    LLM_MODEL: str | None = None

    REFRESH_INTERVAL_HOURS: float = 6
    ENABLE_SCHEDULER: bool = True  # only ever started when USE_FIXTURES is false
    EMBEDDING_BACKEND: Literal["auto", "tfidf"] = "auto"  # "tfidf" skips sentence-transformers entirely
    DATA_DIR: Path = Path("var")
    USE_FIXTURES: bool = True

    USER_AGENT: str = "OppRadar/1.0 (personal, non-commercial)"
    CORS_ORIGINS: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    @property
    def data_dir(self) -> Path:
        """Absolute runtime data dir (created on access)."""
        p = self.DATA_DIR if self.DATA_DIR.is_absolute() else BACKEND_DIR / self.DATA_DIR
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def db_path(self) -> Path:
        """Fixture mode uses its own DB file so the seeded mock data never mixes with real data."""
        return self.data_dir / ("oppradar_mock.db" if self.USE_FIXTURES else "oppradar.db")

    @property
    def cache_dir(self) -> Path:
        p = self.data_dir / "cache"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def uploads_dir(self) -> Path:
        p = self.data_dir / "uploads"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def llm_enabled(self) -> bool:
        return bool(self.LLM_BASE_URL and self.LLM_MODEL)


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
