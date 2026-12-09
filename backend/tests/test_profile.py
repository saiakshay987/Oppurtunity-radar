"""Profile: skills taxonomy, resume parsing (generated PDFs), GitHub ingestion (mock transport), preferences."""
from __future__ import annotations

import httpx
import pytest

from app import db
from app.collectors.base import PoliteClient
from app.profile import github as gh
from app.profile import service
from app.profile.resume import ResumeError, clean_text, detect_graduation_year, detect_projects, detect_sections, parse_resume
from app.profile.skills import extract_skills, get_taxonomy, normalize_tag, normalize_tags
from tests.helpers import RESUME_LINES, column, make_pdf, resume_pdf


# ---------------------------------------------------------------- skills
def test_taxonomy_loaded_with_categories() -> None:
    tax = get_taxonomy()
    assert len(tax.skills) >= 250
    assert {s.category for s in tax.skills.values()} <= {"language", "framework", "ml", "data", "cloud", "devops", "domain", "soft"}
    assert tax.canonical("torch") == "pytorch"
    assert tax.canonical("reactjs") == "react"


def test_extract_skills_aliases_and_symbols() -> None:
    text = "Built with PyTorch (torch), React.js, Node.js, C++, C#, Postgres and scikit learn. Used k8s + Docker."
    assert set(extract_skills(text)) >= {"pytorch", "react", "node", "c++", "c#", "postgresql", "scikit-learn", "kubernetes", "docker"}


def test_extract_skills_ignores_plain_english() -> None:
    text = "Spring 2027 internship. Go to market with Express delivery. We react quickly to feedback. Julia met a swift runner near the rust-coloured spark of dawn."
    assert extract_skills(text) == []  # none of these are skill mentions


def test_extract_skills_case_sensitive_and_strict_forms() -> None:
    assert "react" in extract_skills("Frontend: React, Redux")
    assert "go" in extract_skills("Languages: Python, Go, Rust")
    assert "c" in extract_skills("Languages: C, C++")
    assert "r" not in extract_skills("Grade: R")  # not a list line
    assert "swift" in extract_skills("iOS apps in Swift")


def test_normalize_tags_dedupes_and_slugs() -> None:
    assert normalize_tags(["Machine Learning", "machine-learning", "NodeJS", "Summer 2027", ""]) == ["machine-learning", "node", "summer-2027"]
    assert normalize_tag("Jupyter Notebook") == "jupyter"
    assert normalize_tag("Something New") == "something-new"


# ---------------------------------------------------------------- resume text cleanup
def test_clean_text_repairs_common_pdf_damage() -> None:
    raw = "Skills: P y t h o n and eﬃcient ﬁne ML­ ops\nmachine-\nlearning \x07 stuff"
    out = clean_text(raw)
    assert "Python" in out and "efficient" in out and "fine" in out
    assert "machine-learning" in out
    assert "\x07" not in out and "­" not in out


# ---------------------------------------------------------------- resume parsing
def test_parse_resume_single_column() -> None:
    info = parse_resume(resume_pdf())
    assert "Demo Student" in info.text
    assert {"python", "c++", "go", "sql", "typescript", "pytorch", "fastapi", "react", "node", "docker", "langchain", "aws", "postgresql", "flask", "redis"} <= set(info.skills)
    assert info.graduation_year == 2027
    assert {"Education", "Skills", "Projects", "Experience"} <= set(info.sections)
    assert info.projects == ["RAG Chatbot", "Expense Tracker"]


def test_parse_resume_two_columns_and_multipage() -> None:
    left = column(["EDUCATION", "B.Tech Computer Science", "Expected graduation: May 2026", "SKILLS", "Python, Java, SQL"], x=40)
    right = column(["PROJECTS", "Search Engine | Elasticsearch, Kafka", "- Indexed 1M docs with Elasticsearch.", "Chat App", "- WebSockets and Redis."], x=330)
    page2 = column(["EXPERIENCE", "Intern at Fake Co using Kubernetes and Terraform on AWS."], x=40)
    info = parse_resume(make_pdf([left + right, page2]))
    assert {"python", "java", "sql", "elasticsearch", "kafka", "redis", "websockets", "kubernetes", "terraform", "aws"} <= set(info.skills)
    assert info.graduation_year == 2026
    assert "Search Engine" in info.projects


def test_parse_resume_rejects_bad_files() -> None:
    with pytest.raises(ResumeError, match="Could not read"):
        parse_resume(b"%PDF-1.4\nthis is not really a pdf")
    with pytest.raises(ResumeError, match="No readable text"):
        parse_resume(make_pdf([[]]))  # a page without any text (like a scan)
    with pytest.raises(ResumeError):
        parse_resume(b"")


def test_graduation_year_variants() -> None:
    assert detect_graduation_year("EDUCATION\nB.E. Computer Science\nClass of 2028") == 2028
    assert detect_graduation_year("EDUCATION\nBachelor of Technology, CSE\n2022 – 2026") == 2026
    assert detect_graduation_year("Education\nB.Tech CSE 2024 - Present") == 2028
    assert detect_graduation_year("Python developer with 5 years of fun") is None


def test_detect_sections_and_projects() -> None:
    text = "\n".join(RESUME_LINES)
    names = [n for n, _ in detect_sections(text)]
    assert names == ["Summary", "Education", "Skills", "Projects", "Experience"]
    assert detect_projects(text) == ["RAG Chatbot", "Expense Tracker"]


# ---------------------------------------------------------------- preferences
def test_merge_preferences_aliases_validation_and_extras() -> None:
    cur = service.merge_preferences({}, {"preferred_countries": ["in", "us", "IN"], "include_keywords": ["LLM", " "], "remote_ok": False})
    assert cur["countries"] == ["IN", "US"] and cur["keywords"] == ["llm"] and cur["remote_ok"] is False
    cur = service.merge_preferences(cur, {"types": ["hackathon"], "min_stipend": "₹30,000", "hackathon_mode": "ONLINE"})
    assert cur["types"] == ["hackathon"] and cur["countries"] == ["IN", "US"]  # merged, not replaced
    assert cur["min_stipend"] == "₹30,000" and cur["hackathon_mode"] == "online"
    with pytest.raises(service.PreferenceError, match="types"):
        service.merge_preferences(cur, {"types": ["bogus"]})
    with pytest.raises(service.PreferenceError, match="hackathon_mode"):
        service.merge_preferences(cur, {"hackathon_mode": "sometimes"})


def test_profile_document_puts_summary_first_and_hash_changes() -> None:
    with db.new_session() as s:
        row = service.get_profile_row(s)
        service.update_profile(s, None, {"roles": ["ML engineer intern"], "keywords": ["llm"]})
        service.apply_resume(s, parse_resume(resume_pdf()), "cv.pdf")
        row = service.get_profile_row(s)
        doc = service.build_profile_document(row)
        h1 = service.profile_hash(row)
        assert doc.startswith("Looking for: ML engineer intern")
        assert "Skills: " in doc.split("\n\n")[0]
        assert "RAG Chatbot; Expense Tracker" in doc.split("\n\n")[0]
        assert row.preferences["graduation_year"] == 2027  # detected from the resume
        service.update_profile(s, None, {"roles": ["backend intern"]})
        assert service.profile_hash(service.get_profile_row(s)) != h1


def test_update_profile_github_username_resets_data() -> None:
    with db.new_session() as s:
        row, changed = service.update_profile(s, "@octo-dev", None)
        assert changed and row.github_username == "octo-dev"
        service.apply_github(s, {"username": "octo-dev", "languages": ["python"], "topics": ["llm"], "skills": ["python", "llm"]})
        assert service.get_profile_row(s).skills == ["llm", "python"]
        row, changed = service.update_profile(s, "octo-dev", None)
        assert not changed and row.github_languages == ["python"]
        row, changed = service.update_profile(s, "someone-else", None)
        assert changed and row.github_languages == [] and row.skills == []


# ---------------------------------------------------------------- GitHub
def _gh_handler(calls: list[str], *, rate_limit_after: int | None = None):
    repos = [
        {"name": "rag-bot", "fork": False, "stargazers_count": 30, "pushed_at": "2026-11-01T00:00:00Z", "language": "Python", "size": 500,
         "description": "RAG chatbot with FastAPI", "topics": ["llm", "rag"]},
        {"name": "ui-kit", "fork": False, "stargazers_count": 2, "pushed_at": "2026-12-01T00:00:00Z", "language": "TypeScript", "size": 100,
         "description": "React components", "topics": ["react", "llm"]},
        {"name": "forked-thing", "fork": True, "stargazers_count": 999, "pushed_at": "2026-12-05T00:00:00Z", "language": "Rust", "size": 1, "description": "", "topics": []},
    ] + [
        {"name": f"misc-{i}", "fork": False, "stargazers_count": 0, "pushed_at": f"2026-0{i}-01T00:00:00Z", "language": "Go", "size": 10, "description": "", "topics": []}
        for i in range(1, 8)
    ]
    langs = {"rag-bot": {"Python": 9000, "Jupyter Notebook": 500}, "ui-kit": {"TypeScript": 4000, "CSS": 100}}
    langs.update({f"misc-{i}": {"Go": 100} for i in range(1, 8)})

    def handler(req: httpx.Request) -> httpx.Response:
        calls.append(req.url.path)
        if rate_limit_after is not None and len(calls) > rate_limit_after:
            return httpx.Response(403, json={"message": "rate limit"}, headers={"x-ratelimit-remaining": "0"})
        if req.url.path == "/users/octo-dev/repos":
            return httpx.Response(200, json=repos)
        if req.url.path.endswith("/languages"):
            return httpx.Response(200, json=langs.get(req.url.path.split("/")[3], {}))
        if req.url.path.endswith("/readme"):
            body = "# Title\n![badge](https://img.shields.io/x.svg)\n<p align='center'>hi</p>\nUses PyTorch and Docker. " + "x" * 3000
            return httpx.Response(200, text=body)
        return httpx.Response(404, json={})

    return handler


async def test_fetch_github_aggregates(tmp_path) -> None:
    calls: list[str] = []
    async with PoliteClient(min_interval=0, cache_dir=tmp_path, transport=httpx.MockTransport(_gh_handler(calls))) as c:
        data = await gh.fetch_github("octo-dev", token="t", client=c)
    assert data["languages"][:2] == ["python", "typescript"]  # bytes-weighted order
    assert "rust" not in data["languages"]  # forks are ignored
    assert data["topics"][0] == "llm" and set(data["topics"]) == {"llm", "rag", "react"}
    assert [m["repo"] for m in data["readmes"]] == ["rag-bot", "ui-kit", "misc-7", "misc-6", "misc-5", "misc-4"]  # top 6: stars, then recency
    assert all(len(m["text"]) <= 1500 for m in data["readmes"])
    assert "badge" not in data["readmes"][0]["text"] and "<p" not in data["readmes"][0]["text"]
    assert {"python", "pytorch", "docker", "typescript", "llm", "react"} <= set(data["skills"])
    assert data["repos"][0]["name"] == "rag-bot"
    assert sum(p.endswith("/readme") for p in calls) == 6


async def test_fetch_github_rate_limit_falls_back_to_repo_language(tmp_path) -> None:
    calls: list[str] = []
    async with PoliteClient(min_interval=0, cache_dir=tmp_path, transport=httpx.MockTransport(_gh_handler(calls, rate_limit_after=1))) as c:
        data = await gh.fetch_github("octo-dev", client=c)
    assert "python" in data["languages"] and data["readmes"] == []  # only the repo list call succeeded


async def test_fetch_github_errors(tmp_path) -> None:
    def h404(req: httpx.Request) -> httpx.Response:
        return httpx.Response(404, json={"message": "Not Found"})

    async with PoliteClient(min_interval=0, cache_dir=tmp_path, transport=httpx.MockTransport(h404)) as c:
        with pytest.raises(gh.GithubError, match="not found"):
            await gh.fetch_github("octo-dev", client=c)
    with pytest.raises(gh.GithubError, match="invalid"):
        await gh.fetch_github("bad name!")


async def test_refresh_github_caches_24h(monkeypatch) -> None:
    calls = {"n": 0}

    async def fake_fetch(username, **_kw):
        calls["n"] += 1
        return {"username": username, "fetched_at": "2026-12-09T00:00:00Z", "languages": ["python"], "topics": ["llm"], "skills": ["python"], "repos": [], "readmes": []}

    monkeypatch.setattr(service, "fetch_github", fake_fetch)
    monkeypatch.setattr(gh, "is_fresh", lambda data, user: bool(data))  # pretend anything stored is < 24h old
    monkeypatch.setattr(service, "is_fresh", gh.is_fresh)
    with db.new_session() as s:
        service.update_profile(s, "octo-dev", None)
        assert await service.refresh_github(s) is True
        assert await service.refresh_github(s) is False  # fresh -> no second fetch
        assert calls["n"] == 1
        assert await service.refresh_github(s, force=True) is True
        assert calls["n"] == 2
        assert service.get_profile_row(s).github_languages == ["python"]


def test_is_fresh_window() -> None:
    from datetime import datetime, timedelta, timezone

    fmt = "%Y-%m-%dT%H:%M:%SZ"
    now = datetime.now(timezone.utc)
    assert gh.is_fresh({"username": "A", "fetched_at": (now - timedelta(hours=3)).strftime(fmt)}, "a")
    assert not gh.is_fresh({"username": "a", "fetched_at": (now - timedelta(hours=25)).strftime(fmt)}, "a")
    assert not gh.is_fresh({"username": "b", "fetched_at": now.strftime(fmt)}, "a")
    assert not gh.is_fresh({}, "a")
