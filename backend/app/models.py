"""SQLModel tables. Datetimes are timezone-aware UTC (sqlmodel's UTCDateTime column type rejects naive values).

List / dict fields are JSON columns. Enum-like fields are plain str (values from schemas enums).
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import JSON, Column, LargeBinary
from sqlmodel import Field, SQLModel


def utcnow() -> datetime:
    """Aware UTC now (what we store in SQLite)."""
    return datetime.now(timezone.utc)


class Opportunity(SQLModel, table=True):
    id: str = Field(primary_key=True, max_length=40)  # sha1(canonical url)
    source: str = Field(index=True)
    type: str = Field(index=True)  # OppType
    title: str
    org: str
    org_logo: str | None = None
    url: str
    contact: dict[str, Any] | None = Field(default=None, sa_column=Column(JSON))
    description: str = ""
    location: str | None = None
    is_remote: bool = False
    countries: list[str] = Field(default_factory=list, sa_column=Column(JSON))
    compensation: str | None = None
    tags: list[str] = Field(default_factory=list, sa_column=Column(JSON))
    posted_at: datetime | None = None
    deadline: datetime | None = Field(default=None, index=True)
    deadline_source: str = "none"  # DeadlineSource
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    eligibility: str | None = None
    fetched_at: datetime = Field(default_factory=utcnow, index=True)
    first_seen_at: datetime = Field(default_factory=utcnow)  # internal, not in API
    content_hash: str | None = None  # internal: detect changed postings


class MatchRow(SQLModel, table=True):
    opportunity_id: str = Field(primary_key=True, foreign_key="opportunity.id")
    score: int = 0
    reasons: list[str] = Field(default_factory=list, sa_column=Column(JSON))
    missing_skills: list[str] = Field(default_factory=list, sa_column=Column(JSON))
    llm_summary: str | None = None
    profile_hash: str | None = None  # profile version the score was computed for
    computed_at: datetime = Field(default_factory=utcnow)
    llm_adjust: int = 0  # optional LLM re-rank adjustment (-10..10), already included in `score`
    llm_key: str | None = None  # profile_hash + opportunity text hash the LLM verdict belongs to


class UserState(SQLModel, table=True):
    opportunity_id: str = Field(primary_key=True, foreign_key="opportunity.id")
    status: str = Field(default="new", index=True)  # Status
    notes: str = ""
    updated_at: datetime | None = None


class Profile(SQLModel, table=True):
    id: int = Field(default=1, primary_key=True)  # single user -> always 1
    github_username: str | None = None
    resume_filename: str | None = None
    resume_uploaded_at: datetime | None = None
    resume_text: str | None = None  # full extracted text (API exposes a preview)
    skills: list[str] = Field(default_factory=list, sa_column=Column(JSON))
    manual_skills: list[str] = Field(default_factory=list, sa_column=Column(JSON))
    github_languages: list[str] = Field(default_factory=list, sa_column=Column(JSON))
    github_topics: list[str] = Field(default_factory=list, sa_column=Column(JSON))
    preferences: dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON))
    updated_at: datetime | None = None
    # internal (not in the API): parsed resume info {skills, graduation_year, sections, projects},
    # cached GitHub data {username, fetched_at, language_bytes, topics, repos, readmes, skills}
    resume_meta: dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON))
    github_data: dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON))


class EmbeddingRow(SQLModel, table=True):
    """Cached sentence embedding, keyed by opportunity id; valid while text_hash + model match."""
    opportunity_id: str = Field(primary_key=True)
    text_hash: str
    model: str
    dim: int
    vector: bytes = Field(sa_column=Column(LargeBinary))


class SourceStatus(SQLModel, table=True):
    key: str = Field(primary_key=True)
    name: str = ""
    type: str = "mixed"  # OppType | "mixed"
    enabled: bool = True
    last_run: datetime | None = None
    last_count: int = 0
    last_error: str | None = None
    partial_errors: dict[str, Any] | None = Field(default=None, sa_column=Column(JSON))  # sub-source -> error (run ok)


class RefreshRun(SQLModel, table=True):
    id: str = Field(primary_key=True)  # run_id
    status: str = "queued"  # RunStatus
    started_at: datetime | None = None
    finished_at: datetime | None = None
    per_source: dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON))
    new_count: int = 0
    error: str | None = None


class AppMeta(SQLModel, table=True):
    """Small key/value store (e.g. last_refresh_at)."""
    key: str = Field(primary_key=True)
    value: str | None = None
