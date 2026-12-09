"""Pydantic API models. These MUST match shared/contract.md exactly (read-only contract)."""
from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, PlainSerializer


def to_utc(dt: datetime) -> datetime:
    """Treat naive datetimes as UTC; convert aware ones to UTC."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def format_utc(dt: datetime) -> str:
    return to_utc(dt).strftime("%Y-%m-%dT%H:%M:%SZ")


# Datetime that always serializes as "YYYY-MM-DDTHH:MM:SSZ"
UTCDateTime = Annotated[datetime, PlainSerializer(format_utc, return_type=str, when_used="json")]


class OppType(str, Enum):
    hackathon = "hackathon"
    internship = "internship"
    job = "job"
    event = "event"


class DeadlineSource(str, Enum):
    explicit = "explicit"
    inferred = "inferred"
    none = "none"


class Status(str, Enum):
    new = "new"
    saved = "saved"
    applied = "applied"
    oa = "oa"
    interview = "interview"
    offer = "offer"
    rejected = "rejected"
    hidden = "hidden"


class SortKey(str, Enum):
    score = "score"
    deadline = "deadline"
    posted = "posted"


class RunStatus(str, Enum):
    queued = "queued"
    running = "running"
    done = "done"
    failed = "failed"


class SourceRunStatus(str, Enum):
    pending = "pending"
    running = "running"
    ok = "ok"
    error = "error"
    skipped = "skipped"


class _Base(BaseModel):
    model_config = ConfigDict(use_enum_values=False, from_attributes=True)


class Contact(_Base):
    email: str | None = None
    website: str | None = None
    linkedin: str | None = None
    person: str | None = None


class Opportunity(_Base):
    id: str
    source: str
    type: OppType
    title: str
    org: str
    org_logo: str | None = None
    url: str
    contact: Contact | None = None
    description: str = Field(default="", max_length=4000)
    location: str | None = None
    is_remote: bool = False
    countries: list[str] = Field(default_factory=list)
    compensation: str | None = None
    tags: list[str] = Field(default_factory=list)
    posted_at: UTCDateTime | None = None
    deadline: UTCDateTime | None = None
    deadline_source: DeadlineSource = DeadlineSource.none
    starts_at: UTCDateTime | None = None
    ends_at: UTCDateTime | None = None
    eligibility: str | None = None
    fetched_at: UTCDateTime


class Match(_Base):
    score: int = Field(ge=0, le=100)
    reasons: list[str] = Field(default_factory=list, max_length=4)
    missing_skills: list[str] = Field(default_factory=list, max_length=5)
    llm_summary: str | None = None


class UserState(_Base):
    status: Status = Status.new
    notes: str = ""
    updated_at: UTCDateTime | None = None


class OpportunityWithMatch(Opportunity):
    match: Match
    state: UserState


class OpportunityList(_Base):
    items: list[OpportunityWithMatch]
    total: int


class StateUpdate(_Base):
    status: Status | None = None
    notes: str | None = None


class Preferences(_Base):
    roles: list[str] = Field(default_factory=list)
    types: list[OppType] = Field(default_factory=list)
    countries: list[str] = Field(default_factory=list)
    locations: list[str] = Field(default_factory=list)
    remote_ok: bool = True
    remote_only: bool = False
    keywords: list[str] = Field(default_factory=list)
    exclude_keywords: list[str] = Field(default_factory=list)
    graduation_year: int | None = None
    min_stipend: str | None = None  # free text, e.g. "₹30,000/month"
    hackathon_mode: Literal["online", "offline", "both"] = "both"


class LanguageWeight(_Base):
    name: str  # same slug as in `github_languages`
    weight: float = Field(ge=0, le=1)  # share of the listed languages' code bytes; weights sum to ~1


class GithubInfo(_Base):
    languages: list[LanguageWeight] = Field(default_factory=list)  # ordered by weight, desc


class Profile(_Base):
    github_username: str | None = None
    resume_filename: str | None = None
    resume_uploaded_at: UTCDateTime | None = None
    resume_text_preview: str | None = None
    skills: list[str] = Field(default_factory=list)  # resume ∪ GitHub ∪ manual_skills
    manual_skills: list[str] = Field(default_factory=list)  # the user-added subset (editable via PUT `skills`)
    github_languages: list[str] = Field(default_factory=list)
    github_topics: list[str] = Field(default_factory=list)
    github: GithubInfo | None = None  # null until a GitHub profile has been fetched
    preferences: Preferences = Field(default_factory=Preferences)
    updated_at: UTCDateTime | None = None


class ProfileUpdate(_Base):
    """PUT /profile body. Omitted keys unchanged; preferences merged key by key."""
    github_username: str | None = None
    skills: list[str] | None = None  # replaces the manual skill list (resume/GitHub skills are unaffected)
    preferences: dict[str, Any] | None = None


class Stats(_Base):
    total: int
    by_type: dict[OppType, int]
    by_status: dict[Status, int]
    due_this_week: int
    new_since_last_visit: int
    last_refresh_at: UTCDateTime | None = None


class SourceStatusOut(_Base):
    key: str
    name: str
    type: OppType | Literal["mixed"]
    enabled: bool
    last_run: UTCDateTime | None = None
    last_count: int = 0
    last_error: str | None = None
    partial_errors: dict[str, str] = Field(default_factory=dict)  # sub-source (e.g. board token) -> error, run still ok


class SourceList(_Base):
    items: list[SourceStatusOut]


class RefreshRequest(_Base):
    sources: list[str] | None = None


class RefreshStarted(_Base):
    run_id: str


class SourceRunResult(_Base):
    status: SourceRunStatus = SourceRunStatus.pending
    count: int = 0
    new: int = 0
    error: str | None = None
    partial_errors: dict[str, str] = Field(default_factory=dict)


class RefreshRunOut(_Base):
    run_id: str
    status: RunStatus
    started_at: UTCDateTime | None = None
    finished_at: UTCDateTime | None = None
    per_source: dict[str, SourceRunResult] = Field(default_factory=dict)
    new_count: int = 0


class Health(_Base):
    status: Literal["ok"] = "ok"
    version: str
    mock: bool


class ErrorOut(_Base):
    detail: str
