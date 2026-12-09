"""GitHub public-profile ingestion (REST API v3, GITHUB_TOKEN optional).

Produces a plain dict (JSON-serialisable, stored in `Profile.github_data`):
    {username, fetched_at, language_bytes, languages, topics, repos[], readmes[], skills[]}

- repos: own, non-fork repos (up to 100, most recently pushed)
- languages: bytes-weighted over the top repos' /languages (falls back to the repo's primary language
  weighted by repo size when the API is rate-limited)
- topics: repo topics ranked by frequency
- readmes: first 1500 chars (badges / images / html stripped) of the top-6 repos by stars, then recency
- responses are cached 24 h on disk by PoliteClient (1 req/s per host, UA, retries come with it)
"""
from __future__ import annotations

import logging
import re
from collections import Counter
from datetime import datetime, timezone
from typing import Any

import httpx

from ..collectors.base import PoliteClient
from ..config import settings
from .skills import extract_skills, slugify

log = logging.getLogger("oppradar.github")

API = "https://api.github.com"
CACHE_TTL_S = 24 * 3600
LANG_REPOS = 12  # repos whose /languages we query
README_REPOS = 6
README_CHARS = 1500
USERNAME_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$")


class GithubError(RuntimeError):
    """Fetch failed (message is safe to log / show)."""


def valid_username(name: str) -> bool:
    return bool(USERNAME_RE.match(name)) and "--" not in name


def _headers(token: str | None, accept: str = "application/vnd.github+json") -> dict[str, str]:
    h = {"Accept": accept, "X-GitHub-Api-Version": "2022-11-28"}
    if token:
        h["Authorization"] = f"Bearer {token}"
    return h


def clean_readme(md: str, limit: int = README_CHARS) -> str:
    """Strip HTML, images/badges, link targets and fenced-code noise; return the first `limit` chars."""
    t = re.sub(r"<!--.*?-->", " ", md, flags=re.S)
    t = re.sub(r"<[^>]+>", " ", t)
    t = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", t)  # images / badges
    t = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", t)  # [text](url) -> text
    t = re.sub(r"https?://\S+", " ", t)
    t = re.sub(r"^\s*[`~]{3,}.*$", "", t, flags=re.M)
    t = re.sub(r"^#{1,6}\s*", "", t, flags=re.M)
    t = re.sub(r"[ \t]+", " ", t)
    t = re.sub(r"\n{3,}", "\n\n", t).strip()
    return t[:limit]


def _rank(repo: dict[str, Any]) -> tuple[int, str]:
    return (int(repo.get("stargazers_count") or 0), str(repo.get("pushed_at") or ""))


async def fetch_github(username: str, *, token: str | None = None, client: PoliteClient | None = None) -> dict[str, Any]:
    """Fetch + aggregate. Raises GithubError (unknown user, rate limit with nothing usable, network)."""
    if not valid_username(username):
        raise GithubError("invalid GitHub username")
    token = token if token is not None else settings.GITHUB_TOKEN
    own_client = client is None
    cli = client or PoliteClient(cache_ttl=CACHE_TTL_S)
    try:
        return await _fetch(cli, username, token)
    finally:
        if own_client:
            await cli.aclose()


async def _fetch(cli: PoliteClient, username: str, token: str | None) -> dict[str, Any]:
    try:
        repos_raw = await cli.get_json(
            f"{API}/users/{username}/repos",
            params={"per_page": 100, "sort": "pushed", "type": "owner"},
            headers=_headers(token),
        )
    except httpx.HTTPStatusError as e:
        code = e.response.status_code
        if code == 404:
            raise GithubError(f"GitHub user '{username}' not found") from e
        if code in (403, 429):
            raise GithubError("GitHub API rate limit reached (set GITHUB_TOKEN to raise it)") from e
        raise GithubError(f"GitHub API error {code}") from e
    except httpx.HTTPError as e:
        raise GithubError(f"GitHub unreachable: {type(e).__name__}") from e
    if not isinstance(repos_raw, list):
        raise GithubError("unexpected GitHub response")

    repos = [r for r in repos_raw if isinstance(r, dict) and not r.get("fork") and not r.get("disabled")]
    repos.sort(key=_rank, reverse=True)

    limited = False  # set once the API tells us to back off; remaining calls use fallbacks

    async def safe_json(url: str) -> Any | None:
        nonlocal limited
        if limited:
            return None
        try:
            return await cli.get_json(url, headers=_headers(token))
        except httpx.HTTPStatusError as e:
            if e.response.status_code in (403, 429):
                limited = True
                log.warning("GitHub rate limit hit; using fallbacks for the rest")
            return None
        except httpx.HTTPError:
            return None

    # ---- languages (bytes weighted)
    lang_bytes: Counter[str] = Counter()
    for i, r in enumerate(repos):
        data = await safe_json(f"{API}/repos/{username}/{r['name']}/languages") if i < LANG_REPOS else None
        if isinstance(data, dict) and data:
            for lang, b in data.items():
                if isinstance(b, (int, float)):
                    lang_bytes[str(lang)] += int(b)
        elif r.get("language"):
            lang_bytes[str(r["language"])] += max(int(r.get("size") or 1), 1) * 1024  # `size` is KB

    # ---- topics
    topic_count: Counter[str] = Counter()
    for r in repos:
        for t in r.get("topics") or []:
            topic_count[slugify(str(t))] += 1

    # ---- READMEs of the top-6 repos
    readmes: list[dict[str, str]] = []
    for r in repos[:README_REPOS]:
        try:
            if limited:
                break
            md = await cli.get_text(
                f"{API}/repos/{username}/{r['name']}/readme",
                headers=_headers(token, "application/vnd.github.raw+json"),
            )
        except httpx.HTTPStatusError as e:
            if e.response.status_code in (403, 429):
                limited = True
            continue
        except httpx.HTTPError:
            continue
        txt = clean_readme(md)
        if txt:
            readmes.append({"repo": r["name"], "text": txt})

    repo_summaries = [
        {
            "name": r["name"],
            "description": (r.get("description") or "")[:300],
            "stars": int(r.get("stargazers_count") or 0),
            "language": r.get("language"),
            "topics": [slugify(str(t)) for t in (r.get("topics") or [])],
            "pushed_at": r.get("pushed_at"),
        }
        for r in repos[:30]
    ]

    total = sum(lang_bytes.values()) or 1
    languages = [slugify(lang) for lang, b in lang_bytes.most_common() if b / total >= 0.02][:8]
    topics = [t for t, _ in topic_count.most_common(15)]

    skill_text = "\n".join(
        [" ".join(languages), " ".join(topics)]
        + [r["description"] for r in repo_summaries]
        + [m["text"] for m in readmes]
    )
    skills = sorted(set(extract_skills(skill_text)) | {s for s in map(_lang_skill, languages) if s})

    return {
        "username": username,
        "fetched_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "language_bytes": dict(lang_bytes.most_common(12)),
        "languages": languages,
        "topics": topics,
        "repos": repo_summaries,
        "readmes": readmes,
        "skills": skills,
    }


def _lang_skill(lang_slug: str) -> str | None:
    """GitHub language slug -> taxonomy skill key (e.g. 'jupyter-notebook' is not a skill, 'python' is)."""
    from .skills import get_taxonomy

    return get_taxonomy().canonical(lang_slug)


def is_fresh(data: dict[str, Any] | None, username: str | None) -> bool:
    """True when `data` is a < 24 h old fetch for the same user."""
    if not data or not username or str(data.get("username", "")).lower() != username.lower():
        return False
    try:
        at = datetime.strptime(data["fetched_at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    except (KeyError, ValueError):
        return False
    return (datetime.now(timezone.utc) - at).total_seconds() < CACHE_TTL_S
