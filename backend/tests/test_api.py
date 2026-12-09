"""API tests: TestClient + a temp SQLite DB (see conftest.isolated_app). Fake collector -> refresh -> list."""
from __future__ import annotations

import re
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from app import db
from app.collectors import registry
from app.main import app
from app.models import RefreshRun
from app.profile import service as profile_service
from app.schemas import OpportunityWithMatch, OppType
from tests.helpers import FakeCollector, make_pdf, column, opp, resume_pdf, utcnow

ISO_Z = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")
OPP_KEYS = {
    "id", "source", "type", "title", "org", "org_logo", "url", "contact", "description", "location", "is_remote", "countries",
    "compensation", "tags", "posted_at", "deadline", "deadline_source", "starts_at", "ends_at", "eligibility", "fetched_at",
    "match", "state",
}


def catalog():
    items = _catalog()
    return [o if o.description != "Work on ranking models with Python and PyTorch." else o.model_copy(update={"description": f"About {o.title}."}) for o in items]


def _catalog():
    return [
        opp("https://f.example/ml", title="Machine Learning Intern", tags=["python", "pytorch", "machine-learning"], countries=["IN"],
            location="Bengaluru, India", days=5, posted_at=utcnow() - timedelta(days=1), compensation="₹60,000/month"),
        opp("https://f.example/hack", title="Global LLM Hackathon", type=OppType.hackathon, tags=["llm", "python"], countries=["GLOBAL"],
            is_remote=True, location="Online", days=2, posted_at=utcnow() - timedelta(days=5)),
        opp("https://f.example/job", title="Backend Engineer", type=OppType.job, tags=["go", "kubernetes"], countries=["US"],
            location="Austin, US", days=30, posted_at=utcnow() - timedelta(days=3), description="Build services in Go."),
        opp("https://f.example/event", title="Dev Meetup", type=OppType.event, tags=["networking"], countries=["IN"],
            location="Pune, India", days=None, description="Casual networking evening"),
        opp("https://f.example/expired", title="Old Internship", tags=["python"], countries=["IN"], days=-2),
        opp("https://f.example/pct", title="50% off_sale Intern", tags=["excel"], countries=["IN"], days=9),
        opp("https://f.example/remote-noc", title="Remote Python Dev", tags=["python"], countries=[], is_remote=True, days=12),
    ]


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(registry, "COLLECTORS", [FakeCollector(catalog(), key="fake")])
    with TestClient(app) as c:
        yield c


@pytest.fixture
def loaded(client):
    """Client with a profile and one completed refresh."""
    r = client.post("/api/profile/resume", files={"file": ("cv.pdf", resume_pdf(), "application/pdf")})
    assert r.status_code == 200
    r = client.put("/api/profile", json={"preferences": {"roles": ["ML engineer intern"], "countries": ["IN"], "keywords": ["llm"], "types": ["internship", "hackathon"]}})
    assert r.status_code == 200
    run = client.post("/api/refresh")
    assert run.status_code == 202
    status = client.get(f"/api/refresh/{run.json()['run_id']}").json()
    assert status["status"] == "done", status
    return client


def by_title(client, **params):
    r = client.get("/api/opportunities", params={"limit": 200, **params})
    assert r.status_code == 200, r.text
    return {i["title"]: i for i in r.json()["items"]}, r.json()["total"]


# ---------------------------------------------------------------- basics
def test_health_and_empty_state(client) -> None:
    assert client.get("/api/health").json() == {"status": "ok", "version": "0.1.0", "mock": False}
    assert client.get("/api/opportunities").json() == {"items": [], "total": 0}
    stats = client.get("/api/stats").json()
    assert stats["total"] == 0 and stats["last_refresh_at"] is None
    assert set(stats["by_type"]) == {"hackathon", "internship", "job", "event"} and len(stats["by_status"]) == 8
    prof = client.get("/api/profile").json()
    assert prof["skills"] == [] and prof["resume_filename"] is None and prof["preferences"]["remote_ok"] is True


# ---------------------------------------------------------------- refresh
def test_refresh_flow_returns_contract_valid_scored_items(loaded) -> None:
    body = loaded.get("/api/opportunities", params={"limit": 200}).json()
    assert body["total"] == 6  # 7 items minus the expired one (hidden by default)
    for item in body["items"]:
        assert set(item) == OPP_KEYS
        OpportunityWithMatch.model_validate(item)  # contract-valid
        for f in ("posted_at", "deadline", "starts_at", "ends_at", "fetched_at"):
            assert item[f] is None or ISO_Z.match(item[f]), (f, item[f])
        assert (item["deadline"] is None) == (item["deadline_source"] == "none")
        m = item["match"]
        assert 0 <= m["score"] <= 100 and len(m["reasons"]) <= 4 and len(m["missing_skills"]) <= 5 and m["llm_summary"] is None
        assert item["state"] == {"status": "new", "notes": "", "updated_at": None}
    scores = [i["match"]["score"] for i in body["items"]]
    assert scores == sorted(scores, reverse=True)
    ml = next(i for i in body["items"] if i["title"] == "Machine Learning Intern")
    assert ml["match"]["score"] == max(scores) and ml["match"]["reasons"][0].startswith("Matches your")


def test_refresh_run_status_and_errors(client) -> None:
    run_id = client.post("/api/refresh", json={"sources": ["fake"]}).json()["run_id"]
    assert re.match(r"^r_\d{8}_\d{6}_[0-9a-f]{4}$", run_id)
    run = client.get(f"/api/refresh/{run_id}").json()
    assert run["status"] == "done" and run["new_count"] == 7
    assert run["per_source"]["fake"] == {"status": "ok", "count": 7, "new": 7, "error": None, "partial_errors": {}}
    assert ISO_Z.match(run["started_at"]) and ISO_Z.match(run["finished_at"])
    assert client.get("/api/refresh/r_nope").json() == {"detail": "Refresh run not found"}
    assert client.get("/api/refresh/r_nope").status_code == 404


def test_refresh_409_while_one_is_running(client) -> None:
    with db.new_session() as s:
        s.add(RefreshRun(id="r_busy", status="running", started_at=utcnow()))
        s.commit()
    r = client.post("/api/refresh")
    assert r.status_code == 409 and r.json() == {"detail": "A refresh is already running", "run_id": "r_busy"}


def test_sources_endpoint(loaded) -> None:
    items = loaded.get("/api/sources").json()["items"]
    assert items == [
        {"key": "fake", "name": "Fake source", "type": "mixed", "enabled": True, "last_run": items[0]["last_run"], "last_count": 7, "last_error": None, "partial_errors": {}}
    ]
    assert ISO_Z.match(items[0]["last_run"])


# ---------------------------------------------------------------- filters / sort / paging
def test_filters(loaded) -> None:
    titles, total = by_title(loaded)
    assert "Old Internship" not in titles and total == 6
    assert set(by_title(loaded, include_expired="true")[0]) >= {"Old Internship"}
    assert set(by_title(loaded, type="hackathon,event")[0]) == {"Global LLM Hackathon", "Dev Meetup"}
    assert set(by_title(loaded, remote="true")[0]) == {"Global LLM Hackathon", "Remote Python Dev"}
    assert "Global LLM Hackathon" not in by_title(loaded, remote="false")[0]
    # country: explicit match, GLOBAL, or remote with unknown countries
    assert set(by_title(loaded, country="IN")[0]) == {"Machine Learning Intern", "Global LLM Hackathon", "Dev Meetup", "50% off_sale Intern", "Remote Python Dev"}
    assert set(by_title(loaded, country="us")[0]) == {"Backend Engineer", "Global LLM Hackathon", "Remote Python Dev"}
    assert set(by_title(loaded, due_within_days=3)[0]) == {"Global LLM Hackathon"}
    assert set(by_title(loaded, due_within_days=6)[0]) == {"Global LLM Hackathon", "Machine Learning Intern"}
    ml_score = titles["Machine Learning Intern"]["match"]["score"]
    assert "Backend Engineer" not in by_title(loaded, min_score=ml_score)[0] and "Machine Learning Intern" in by_title(loaded, min_score=ml_score)[0]
    assert by_title(loaded, min_score=100)[1] == 0


def test_full_text_search_title_org_tags_description_and_wildcards(loaded) -> None:
    assert set(by_title(loaded, q="PYTORCH")[0]) == {"Machine Learning Intern"}  # tag, case-insensitive
    assert set(by_title(loaded, q="nimbus labs")[0]) == set(by_title(loaded)[0])  # org (all fake items share one)
    assert set(by_title(loaded, q="services in go")[0]) == {"Backend Engineer"}  # description
    assert set(by_title(loaded, q="meetup")[0]) == {"Dev Meetup"}
    assert set(by_title(loaded, q="50%")[0]) == {"50% off_sale Intern"}  # % is literal, not a wildcard
    assert by_title(loaded, q="%")[1] == 1 and by_title(loaded, q="_")[1] == 1
    assert by_title(loaded, q="zzz-nothing")[1] == 0


def test_sort_and_pagination(loaded) -> None:
    def order(**p):
        r = loaded.get("/api/opportunities", params={"limit": 200, **p}).json()
        return [i["title"] for i in r["items"]]

    assert order(sort="deadline") == [
        "Global LLM Hackathon", "Machine Learning Intern", "50% off_sale Intern", "Remote Python Dev", "Backend Engineer", "Dev Meetup",
    ]  # soonest first, rolling (null) last
    assert order(sort="posted")[:3] == ["Machine Learning Intern", "Backend Engineer", "Global LLM Hackathon"]  # newest first
    assert order(sort="posted")[-1] in {"Dev Meetup", "50% off_sale Intern", "Remote Python Dev"}  # nulls last
    page1 = loaded.get("/api/opportunities", params={"limit": 2, "offset": 0}).json()
    page2 = loaded.get("/api/opportunities", params={"limit": 2, "offset": 2}).json()
    assert page1["total"] == page2["total"] == 6 and len(page1["items"]) == len(page2["items"]) == 2
    assert {i["id"] for i in page1["items"]}.isdisjoint(i["id"] for i in page2["items"])
    assert [i["title"] for i in page1["items"] + page2["items"]] == order()[:4]
    assert loaded.get("/api/opportunities", params={"offset": 100}).json() == {"items": [], "total": 6}


def test_validation_errors_use_string_detail(loaded) -> None:
    for params, needle in [
        ({"limit": 500}, "limit"), ({"limit": 0}, "limit"), ({"offset": -1}, "offset"), ({"min_score": 101}, "min_score"),
        ({"sort": "magic"}, "sort"), ({"type": "party"}, "type"), ({"status": "maybe"}, "status"), ({"due_within_days": -1}, "due_within_days"),
    ]:
        r = loaded.get("/api/opportunities", params=params)
        assert r.status_code == 422, params
        assert isinstance(r.json()["detail"], str) and needle in r.json()["detail"], r.json()
    assert loaded.get("/api/opportunities", params={"limit": 500}).json() == {"detail": "query.limit: Input should be less than or equal to 200"}


# ---------------------------------------------------------------- state
def test_state_patch_roundtrip_and_status_filters(loaded) -> None:
    items, _ = by_title(loaded)
    ml, job, hack = (items[t]["id"] for t in ("Machine Learning Intern", "Backend Engineer", "Global LLM Hackathon"))
    r = loaded.patch(f"/api/opportunities/{ml}/state", json={"status": "saved", "notes": "Ask Ravi"})
    assert r.status_code == 200
    body = r.json()
    assert set(body) == OPP_KEYS and body["state"]["status"] == "saved" and body["state"]["notes"] == "Ask Ravi" and ISO_Z.match(body["state"]["updated_at"])
    # partial updates keep the other key
    assert loaded.patch(f"/api/opportunities/{ml}/state", json={"notes": "Referral sent"}).json()["state"] == {**body["state"], "notes": "Referral sent", "updated_at": loaded.get(f"/api/opportunities/{ml}").json()["state"]["updated_at"]}
    assert loaded.patch(f"/api/opportunities/{ml}/state", json={"status": "applied"}).json()["state"]["notes"] == "Referral sent"
    assert loaded.get(f"/api/opportunities/{ml}").json()["state"]["status"] == "applied"
    # status filters: default hides `hidden`, explicit lists include them
    loaded.patch(f"/api/opportunities/{job}/state", json={"status": "hidden"})
    assert "Backend Engineer" not in by_title(loaded)[0]
    assert set(by_title(loaded, status="hidden")[0]) == {"Backend Engineer"}
    assert set(by_title(loaded, status="applied,saved")[0]) == {"Machine Learning Intern"}
    assert "Backend Engineer" in by_title(loaded, status="hidden,new")[0]
    # errors
    assert loaded.patch(f"/api/opportunities/{hack}/state", json={"status": "ghosted"}).status_code == 422
    assert loaded.patch("/api/opportunities/nope/state", json={"status": "saved"}).json() == {"detail": "Opportunity not found"}
    assert loaded.get("/api/opportunities/nope").status_code == 404


def test_state_survives_a_second_refresh_and_rescore(loaded) -> None:
    ml = by_title(loaded)[0]["Machine Learning Intern"]["id"]
    loaded.patch(f"/api/opportunities/{ml}/state", json={"status": "interview", "notes": "Round 2 on Friday"})
    assert loaded.post("/api/refresh").status_code == 202
    again = loaded.get(f"/api/opportunities/{ml}").json()
    assert again["state"]["status"] == "interview" and again["state"]["notes"] == "Round 2 on Friday"
    assert again["match"]["score"] > 0


# ---------------------------------------------------------------- stats
def test_stats_counts(loaded) -> None:
    items, _ = by_title(loaded)
    loaded.patch(f"/api/opportunities/{items['Machine Learning Intern']['id']}/state", json={"status": "applied"})
    loaded.patch(f"/api/opportunities/{items['Backend Engineer']['id']}/state", json={"status": "hidden"})
    s = loaded.get("/api/stats").json()
    assert s["total"] == 5  # 6 live items minus the hidden one (the expired, untouched one is ignored)
    assert s["by_type"] == {"hackathon": 1, "internship": 3, "job": 0, "event": 1}
    assert s["by_status"]["applied"] == 1 and s["by_status"]["hidden"] == 1 and s["by_status"]["new"] == 4
    assert sum(s["by_status"].values()) == 6
    assert s["due_this_week"] == 2  # hackathon (+2d) and ML intern (+5d)
    assert s["new_since_last_visit"] == 5 and ISO_Z.match(s["last_refresh_at"])
    future = (utcnow() + timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
    assert loaded.get("/api/stats", params={"since": future}).json()["new_since_last_visit"] == 0


# ---------------------------------------------------------------- calendar
def test_ics_export_only_tracked_items_with_deadlines(loaded) -> None:
    items, _ = by_title(loaded)
    for title, status in [("Machine Learning Intern", "saved"), ("Global LLM Hackathon", "applied"), ("Dev Meetup", "saved"), ("Backend Engineer", "rejected")]:
        loaded.patch(f"/api/opportunities/{items[title]['id']}/state", json={"status": status})
    r = loaded.get("/api/export/calendar.ics")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/calendar") and 'filename="oppradar.ics"' in r.headers["content-disposition"]
    text = r.text.replace("\r\n ", "")
    assert text.startswith("BEGIN:VCALENDAR") and text.rstrip().endswith("END:VCALENDAR")
    assert text.count("BEGIN:VEVENT") == 2  # rolling event and rejected job excluded
    for t in ("Machine Learning Intern", "Global LLM Hackathon"):
        ev = text[text.index(f"UID:{items[t]['id']}@oppradar") :].split("END:VEVENT")[0]
        starts = re.search(r"DTSTART:(\d{8}T\d{6}Z)", ev).group(1)
        assert re.search(rf"DTEND:{starts}", ev) and "TRIGGER:-P1D" in ev and "BEGIN:VALARM" in ev
        assert "SUMMARY:[" in ev and f"URL:{items[t]['url']}" in ev and "DESCRIPTION:Score" in ev
    assert "Dev Meetup" not in text and "Backend Engineer" not in text
    assert "\r\n" in r.text


# ---------------------------------------------------------------- profile
def test_profile_put_merges_preferences_and_validates(client) -> None:
    r = client.put("/api/profile", json={"preferences": {"remote_ok": False, "countries": ["in"]}}).json()
    assert r["preferences"]["remote_ok"] is False and r["preferences"]["countries"] == ["IN"]
    r = client.put("/api/profile", json={"preferences": {"roles": ["ML intern"], "graduation_year": 2027}}).json()
    assert r["preferences"]["countries"] == ["IN"] and r["preferences"]["roles"] == ["ML intern"] and r["preferences"]["graduation_year"] == 2027
    assert client.get("/api/profile").json() == r
    assert ISO_Z.match(r["updated_at"])
    bad = client.put("/api/profile", json={"preferences": {"types": ["party"]}})
    assert bad.status_code == 422 and isinstance(bad.json()["detail"], str) and "types" in bad.json()["detail"]
    assert client.put("/api/profile", json={"github_username": "not a user!"}).status_code == 422
    assert client.put("/api/profile", json={"preferences": {"graduation_year": "soon"}}).status_code == 422


def test_profile_put_fetches_github_and_rescores(client, monkeypatch) -> None:
    async def fake_fetch(username, **_kw):
        return {"username": username, "fetched_at": utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"), "languages": ["python", "typescript"],
                "topics": ["llm", "rag"], "skills": ["llm", "python", "typescript"], "repos": [], "readmes": []}

    monkeypatch.setattr(profile_service, "fetch_github", fake_fetch)
    client.post("/api/refresh")
    before = client.get("/api/opportunities", params={"limit": 200}).json()["items"]
    r = client.put("/api/profile", json={"github_username": "octo-dev"})
    assert r.status_code == 200 and r.json()["github_username"] == "octo-dev"
    prof = client.get("/api/profile").json()  # background task already ran inside TestClient
    assert prof["github_languages"] == ["python", "typescript"] and prof["github_topics"] == ["llm", "rag"] and {"python", "llm"} <= set(prof["skills"])
    after = client.get("/api/opportunities", params={"limit": 200}).json()["items"]
    hack = lambda items: next(i for i in items if i["title"] == "Global LLM Hackathon")  # noqa: E731
    assert hack(after)["match"]["score"] > hack(before)["match"]["score"]  # llm + python skills now count
    assert any("llm" in x.lower() for x in hack(after)["match"]["reasons"])


def test_resume_upload_parses_and_rescores(client) -> None:
    client.post("/api/refresh")
    r = client.post("/api/profile/resume", files={"file": ("my cv.pdf", resume_pdf(), "application/pdf")})
    assert r.status_code == 200, r.text
    prof = r.json()
    assert prof["resume_filename"] == "my cv.pdf" and ISO_Z.match(prof["resume_uploaded_at"])
    assert prof["resume_text_preview"].startswith("Demo Student") and len(prof["resume_text_preview"]) <= 500
    assert {"python", "pytorch", "fastapi", "react", "docker", "sql", "go", "c++"} <= set(prof["skills"])
    assert prof["preferences"]["graduation_year"] == 2027
    ml = next(i for i in client.get("/api/opportunities", params={"limit": 200}).json()["items"] if i["title"] == "Machine Learning Intern")
    assert "Matches your" in ml["match"]["reasons"][0] and "Python" in ml["match"]["reasons"][0]
    # a path in the filename is reduced to its basename
    r = client.post("/api/profile/resume", files={"file": ("C:\\Users\\me\\Docs\\cv2.pdf", resume_pdf(), "application/pdf")})
    assert r.json()["resume_filename"] == "cv2.pdf"


def test_resume_upload_errors(client) -> None:
    r = client.post("/api/profile/resume", files={"file": ("notes.txt", b"hello world", "text/plain")})
    assert r.status_code == 400 and r.json() == {"detail": "File must be a PDF"}
    r = client.post("/api/profile/resume", files={"file": ("big.pdf", b"%PDF-1.4\n" + b"0" * (10 * 1024 * 1024 + 10), "application/pdf")})
    assert r.status_code == 413 and r.json() == {"detail": "File too large (max 10 MB)"}
    r = client.post("/api/profile/resume", files={"file": ("scan.pdf", make_pdf([[]]), "application/pdf")})
    assert r.status_code == 400 and "No readable text" in r.json()["detail"]
    r = client.post("/api/profile/resume", files={"file": ("broken.pdf", b"%PDF-1.4 garbage garbage", "application/pdf")})
    assert r.status_code == 400 and isinstance(r.json()["detail"], str)
    assert client.post("/api/profile/resume").status_code == 422  # no file field
    assert client.get("/api/profile").json()["resume_filename"] is None  # failed uploads change nothing


def test_resume_reupload_replaces_resume_skills_but_keeps_github(client) -> None:
    client.post("/api/profile/resume", files={"file": ("a.pdf", resume_pdf(), "application/pdf")})
    other = make_pdf([column(["SKILLS", "Rust, Kubernetes, Terraform, Linux and Docker all day, every day for years."])])
    prof = client.post("/api/profile/resume", files={"file": ("b.pdf", other, "application/pdf")}).json()
    assert "rust" in prof["skills"] and "pytorch" not in prof["skills"] and prof["resume_filename"] == "b.pdf"


def test_profile_manual_skills_prefs_and_github_weights(client, monkeypatch) -> None:
    r = client.put("/api/profile", json={"skills": ["Rust", "rust", " Kubernetes "]}).json()
    assert r["manual_skills"] == ["rust", "kubernetes"] and {"rust", "kubernetes"} <= set(r["skills"])
    r = client.put("/api/profile", json={"preferences": {"min_stipend": " ₹30,000/month ", "hackathon_mode": "ONLINE"}}).json()
    assert r["preferences"]["min_stipend"] == "₹30,000/month" and r["preferences"]["hackathon_mode"] == "online"
    assert client.get("/api/profile").json()["preferences"]["hackathon_mode"] == "online"
    assert client.put("/api/profile", json={"preferences": {"hackathon_mode": "sometimes"}}).status_code == 422
    r = client.put("/api/profile", json={"skills": []}).json()  # replaces the manual list
    assert r["manual_skills"] == [] and "rust" not in r["skills"]
    assert r["github"] is None

    async def fake_fetch(username, **_kw):
        return {"username": username, "fetched_at": utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"), "languages": ["python", "jupyter-notebook"],
                "language_bytes": {"Python": 750, "Jupyter Notebook": 250, "Shell": 5}, "topics": [], "skills": ["python"], "repos": [], "readmes": []}

    monkeypatch.setattr(profile_service, "fetch_github", fake_fetch)
    client.put("/api/profile", json={"github_username": "octo-dev"})
    gh = client.get("/api/profile").json()["github"]
    assert gh == {"languages": [{"name": "python", "weight": 0.75}, {"name": "jupyter-notebook", "weight": 0.25}]}


def test_manual_skills_feed_scoring(client) -> None:
    client.post("/api/refresh")
    items = lambda: client.get("/api/opportunities", params={"limit": 200}).json()["items"]  # noqa: E731
    target = next(i for i in items() if "pytorch" in i["tags"])
    base = target["match"]["score"]
    client.put("/api/profile", json={"skills": ["pytorch", "python"]})
    after = next(i for i in items() if i["id"] == target["id"])
    assert after["match"]["score"] >= base and any("PyTorch" in r for r in after["match"]["reasons"])


def test_sources_endpoint_exposes_partial_errors(monkeypatch) -> None:
    class Boards(FakeCollector):
        last_errors = {"badboard": "HTTPError: 404"}  # what ATSCollector sets when some boards fail

    monkeypatch.setattr(registry, "COLLECTORS", [Boards(catalog(), key="fake")])
    with TestClient(app) as client:
        run_id = client.post("/api/refresh").json()["run_id"]
        run = client.get(f"/api/refresh/{run_id}").json()
        assert run["per_source"]["fake"]["status"] == "ok" and run["per_source"]["fake"]["partial_errors"] == {"badboard": "HTTPError: 404"}
        src = next(s for s in client.get("/api/sources").json()["items"] if s["key"] == "fake")
        assert src["last_error"] is None and src["partial_errors"] == {"badboard": "HTTPError: 404"}
