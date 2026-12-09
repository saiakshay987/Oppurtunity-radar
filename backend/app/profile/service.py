"""Profile business logic: DB row <-> API schema, preferences merge, resume + GitHub ingestion,
and the "profile document" that is embedded for semantic matching.
"""
from __future__ import annotations

import hashlib
import json
import logging
from typing import Any

from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session

from ..models import Profile as ProfileRow
from ..models import utcnow
from ..schemas import GithubInfo, LanguageWeight, Preferences
from ..schemas import Profile as ProfileOut
from .github import GithubError, fetch_github, is_fresh
from .resume import ResumeInfo
from .skills import normalize_tag, slugify

log = logging.getLogger("oppradar.profile")

HACKATHON_MODES = ("online", "offline", "both")
# Friendly names accepted on PUT -> contract names
PREF_ALIASES = {"preferred_countries": "countries", "include_keywords": "keywords"}
RESUME_DOC_CHARS = 4000
README_DOC_CHARS = 600


class PreferenceError(ValueError):
    """Invalid preferences payload (message is the 422 detail)."""


# ---------------------------------------------------------------- row access
def get_profile_row(session: Session) -> ProfileRow:
    """The single profile row (id=1), created on first use. Safe against concurrent first use from several threads."""
    row = session.get(ProfileRow, 1)
    if row is None:
        session.add(ProfileRow(id=1, preferences=Preferences().model_dump(mode="json")))
        try:
            session.commit()
        except IntegrityError:  # another thread/request created it between our get and commit
            session.rollback()
        row = session.get(ProfileRow, 1)
        assert row is not None
    return row


# ---------------------------------------------------------------- preferences
def _clean_str_list(values: Any, *, upper: bool = False, lower: bool = False) -> list[str]:
    out: list[str] = []
    for v in values or []:
        s = str(v).strip()
        if not s:
            continue
        s = s.upper() if upper else s.lower() if lower else s
        if s not in out:
            out.append(s)
    return out


def merge_preferences(current: dict[str, Any] | None, update: dict[str, Any]) -> dict[str, Any]:
    """Merge `update` into `current` key by key; validate; normalize. Raises PreferenceError."""
    merged: dict[str, Any] = {**Preferences().model_dump(mode="json"), **(current or {})}
    for k, v in update.items():
        merged[PREF_ALIASES.get(k, k)] = v
    if isinstance(merged.get("hackathon_mode"), str):
        merged["hackathon_mode"] = merged["hackathon_mode"].strip().lower() or "both"
    elif merged.get("hackathon_mode") is None:
        merged["hackathon_mode"] = "both"
    known = {k: v for k, v in merged.items() if k in Preferences.model_fields}  # unknown keys are dropped
    try:
        prefs = Preferences.model_validate(known)
    except ValidationError as e:
        err = e.errors()[0]
        loc = ".".join(str(p) for p in err.get("loc", ()))
        raise PreferenceError(f"preferences.{loc}: {err.get('msg', 'invalid')}") from e
    data = prefs.model_dump(mode="json")
    data["countries"] = _clean_str_list(data["countries"], upper=True)
    data["keywords"] = _clean_str_list(data["keywords"], lower=True)
    data["exclude_keywords"] = _clean_str_list(data["exclude_keywords"], lower=True)
    data["roles"] = _clean_str_list(data["roles"])
    data["locations"] = _clean_str_list(data["locations"])
    data["types"] = list(dict.fromkeys(data["types"]))
    if data.get("graduation_year") is not None and not (1990 <= data["graduation_year"] <= 2100):
        raise PreferenceError("preferences.graduation_year: Input should be between 1990 and 2100")

    ms = (data.get("min_stipend") or "").strip()
    data["min_stipend"] = ms[:60] or None
    return data


# ---------------------------------------------------------------- row <-> schema
def recompute_skills(row: ProfileRow) -> None:
    """skills = resume ∪ GitHub ∪ manual (sorted, canonical)."""
    resume = (row.resume_meta or {}).get("skills") or []
    gh = (row.github_data or {}).get("skills") or []
    row.skills = sorted({normalize_tag(s) for s in [*resume, *gh, *(row.manual_skills or [])] if s})


def clean_skills(values: Any) -> list[str]:
    """Canonical, de-duplicated skill list (order kept)."""
    out: list[str] = []
    for v in values or []:
        s = normalize_tag(str(v).strip()) if str(v).strip() else ""
        if s and s not in out:
            out.append(s)
    return out[:100]


def github_language_weights(row: ProfileRow) -> GithubInfo | None:
    """Per-language share of code bytes for the languages in `github_languages` (None if no GitHub data yet)."""
    gh = row.github_data or {}
    by_slug: dict[str, float] = {}
    for name, nbytes in (gh.get("language_bytes") or {}).items():
        by_slug[slugify(name)] = by_slug.get(slugify(name), 0.0) + float(nbytes)
    langs = [l for l in (row.github_languages or [])]
    if not langs:
        return None if not gh else GithubInfo(languages=[])
    total = sum(by_slug.get(l, 0.0) for l in langs)
    if total <= 0:  # no byte counts stored: equal weights beat dropping the bar
        return GithubInfo(languages=[LanguageWeight(name=l, weight=round(1 / len(langs), 4)) for l in langs])
    ranked = sorted(langs, key=lambda l: -by_slug.get(l, 0.0))
    return GithubInfo(languages=[LanguageWeight(name=l, weight=round(by_slug.get(l, 0.0) / total, 4)) for l in ranked])


def profile_to_schema(row: ProfileRow) -> ProfileOut:
    prefs = {k: v for k, v in (row.preferences or {}).items() if k in Preferences.model_fields}
    text = (row.resume_text or "").strip()
    return ProfileOut(
        github_username=row.github_username,
        resume_filename=row.resume_filename,
        resume_uploaded_at=row.resume_uploaded_at,
        resume_text_preview=text[:500] if text else None,
        skills=list(row.skills or []),
        manual_skills=list(row.manual_skills or []),
        github_languages=list(row.github_languages or []),
        github_topics=list(row.github_topics or []),
        github=github_language_weights(row),
        preferences=Preferences.model_validate(prefs),
        updated_at=row.updated_at,
    )


# ---------------------------------------------------------------- mutations
def update_profile(
    session: Session,
    github_username: str | None,
    preferences: dict[str, Any] | None,
    skills: list[str] | None = None,
) -> tuple[ProfileRow, bool]:
    """Apply a PUT body. Returns (row, github_username_changed). Raises PreferenceError.

    `skills` (when not None) replaces the manual skill list; resume/GitHub skills are unaffected.
    """
    row = get_profile_row(session)
    gh_changed = False
    if skills is not None:
        row.manual_skills = clean_skills(skills)
        recompute_skills(row)
    if preferences:
        row.preferences = merge_preferences(row.preferences, preferences)
    if github_username is not None:
        name = github_username.strip().lstrip("@")
        new = name or None
        if (new or "").lower() != (row.github_username or "").lower():
            gh_changed = True
            row.github_username = new
            row.github_data = {}
            row.github_languages = []
            row.github_topics = []
            recompute_skills(row)
    row.updated_at = utcnow()
    session.add(row)
    session.commit()
    session.refresh(row)
    return row, gh_changed


def apply_resume(session: Session, info: ResumeInfo, filename: str) -> ProfileRow:
    row = get_profile_row(session)
    row.resume_filename = filename
    row.resume_uploaded_at = utcnow()
    row.resume_text = info.text
    row.resume_meta = info.to_meta()
    prefs = dict(row.preferences or Preferences().model_dump(mode="json"))
    if prefs.get("graduation_year") is None and info.graduation_year:
        prefs["graduation_year"] = info.graduation_year
    row.preferences = prefs
    recompute_skills(row)
    row.updated_at = utcnow()
    session.add(row)
    session.commit()
    session.refresh(row)
    return row


def apply_github(session: Session, data: dict[str, Any]) -> ProfileRow:
    row = get_profile_row(session)
    row.github_data = data
    row.github_languages = list(data.get("languages") or [])
    row.github_topics = list(data.get("topics") or [])
    recompute_skills(row)
    row.updated_at = utcnow()
    session.add(row)
    session.commit()
    session.refresh(row)
    return row


async def refresh_github(session: Session, *, force: bool = False) -> bool:
    """Fetch GitHub data for the stored username (24 h cache). Returns True when the profile changed.

    Never raises: failures are logged (the profile just keeps whatever it had).
    """
    row = get_profile_row(session)
    username = row.github_username
    if not username:
        return False
    if not force and is_fresh(row.github_data, username):
        return False
    try:
        data = await fetch_github(username)
    except GithubError as e:
        log.warning("GitHub fetch for %s failed: %s", username, e)
        return False
    except Exception as e:  # noqa: BLE001
        log.warning("GitHub fetch for %s crashed: %s: %s", username, type(e).__name__, e)
        return False
    session.refresh(row)
    if (row.github_username or "").lower() != username.lower():
        return False  # username changed while we were fetching
    apply_github(session, data)
    return True


# ---------------------------------------------------------------- profile document
def build_profile_document(row: ProfileRow) -> str:
    """One string describing the user, ordered most-informative-first.

    The embedding model only reads the first ~256 tokens of a text, so the compact summary (roles, interests,
    skills, languages, topics) comes first and the long material (resume, READMEs) follows; the embedder
    splits the document on blank lines and averages chunk embeddings.
    """
    prefs = row.preferences or {}
    meta = row.resume_meta or {}
    gh = row.github_data or {}
    summary: list[str] = []
    if prefs.get("roles"):
        summary.append("Looking for: " + ", ".join(prefs["roles"]))
    if prefs.get("types"):
        summary.append("Interested in: " + ", ".join(prefs["types"]))
    if prefs.get("keywords"):
        summary.append("Interests: " + ", ".join(prefs["keywords"]))
    if row.skills:
        summary.append("Skills: " + ", ".join(row.skills))
    if row.github_languages:
        summary.append("Programming languages: " + ", ".join(row.github_languages))
    if row.github_topics:
        summary.append("Project topics: " + ", ".join(row.github_topics))
    if meta.get("projects"):
        summary.append("Projects: " + "; ".join(meta["projects"]))
    if prefs.get("graduation_year"):
        summary.append(f"Student graduating in {prefs['graduation_year']}")

    parts: list[str] = ["\n".join(summary)] if summary else []
    if row.resume_text:
        parts.append(row.resume_text[:RESUME_DOC_CHARS])
    repo_lines: list[str] = []
    readme_by_repo = {m["repo"]: m["text"] for m in gh.get("readmes") or []}
    for r in (gh.get("repos") or [])[:8]:
        desc = r.get("description") or ""
        if not desc and r["name"] not in readme_by_repo:
            continue
        line = f"{r['name']}: {desc}".strip()
        if r["name"] in readme_by_repo:
            line += "\n" + readme_by_repo[r["name"]][:README_DOC_CHARS]
        repo_lines.append(line)
    if repo_lines:
        parts.append("GitHub projects\n" + "\n".join(repo_lines))
    return "\n\n".join(p for p in parts if p.strip())


def profile_hash(row: ProfileRow) -> str:
    """Stable fingerprint of everything that affects scoring."""
    payload = json.dumps(
        {
            "doc": build_profile_document(row),
            "skills": sorted(row.skills or []),
            "prefs": row.preferences or {},
            "langs": row.github_languages or [],
            "topics": row.github_topics or [],
        },
        sort_keys=True,
        ensure_ascii=False,
        default=str,
    )
    return hashlib.sha1(payload.encode("utf-8")).hexdigest()[:16]


def github_skill_tags(row: ProfileRow) -> set[str]:
    """Lower-case tokens that count as 'profile has this' for overlap (skills + languages + topics)."""
    return set(row.skills or []) | {slugify(x) for x in (row.github_languages or [])} | {slugify(x) for x in (row.github_topics or [])}
