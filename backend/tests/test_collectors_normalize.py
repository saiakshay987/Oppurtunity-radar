"""Offline normalize() tests: every collector against its recorded real payload (tests/fixtures, see README there)."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import pytest

from app.collectors import ashby, devfolio, devpost, greenhouse, hn_hiring, lever, luma, mlh, simplify, unstop
from app.collectors.base import make_id
from app.collectors.jobs_common import Company
from app.schemas import DeadlineSource, OppType, Opportunity

from .test_collectors_support import NOW, check_contract, load_json, load_text, raw


def dt(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(timezone.utc)


def by_title(items: list[Opportunity]) -> dict[str, Opportunity]:
    return {i.title: i for i in items}


def run_ats(collector, fixture: str, board: str) -> tuple[list[Opportunity], list[str]]:
    """Mirror ATSCollector.fetch/normalize over a {token: payload} fixture. Returns (kept, filtered titles)."""
    kept, dropped = [], []
    for token, payload in load_json(fixture).items():
        company = Company(name=token.title(), board=board, token=token)
        for job in collector.extract_jobs(payload):
            if collector.accept(job):
                o = collector.to_opportunity(company, job, NOW)
                assert o is not None
                kept.append(o)
            else:
                dropped.append(collector.job_fields(job).title)
    for o in kept:
        check_contract(o)
    return kept, dropped


# ------------------------------------------------------------------ greenhouse
def test_greenhouse_fixture() -> None:
    kept, dropped = run_ats(greenhouse.GreenhouseCollector(), "greenhouse.json", "greenhouse")
    items = by_title(kept)
    assert set(items) == {"Content - Intern", "Senior Solution Architect, MSP", "Senior Staff Engineer, Product Security"}
    # on-site tech roles abroad and sales roles are not stored
    assert sorted(dropped) == ["AI Automation Engineer", "AI Engineer - FDE (Forward Deployed Engineer)", "Account Executive, AI Sales", "Account Executive, AI Sales"]

    intern = items["Content - Intern"]
    assert intern.type is OppType.internship and intern.source == "greenhouse"
    assert intern.org == "Groww" and intern.countries == ["IN"] and not intern.is_remote
    assert intern.url == "https://job-boards.eu.greenhouse.io/groww/jobs/5049076101"
    assert intern.id == make_id(intern.url)
    assert intern.posted_at == dt("2026-11-26T12:19:15Z")
    assert intern.deadline is None and intern.deadline_source is DeadlineSource.none

    remote = items["Senior Solution Architect, MSP"]
    assert remote.type is OppType.job and remote.is_remote and remote.countries == ["GB"]
    assert "&lt;" not in remote.description and "<div" not in remote.description  # escaped HTML was decoded + stripped

    pune = items["Senior Staff Engineer, Product Security"]
    assert pune.location == "Pune, Maharashtra, India" and pune.countries == ["IN"]
    assert {"security", "python"} <= set(pune.tags)


def test_greenhouse_explicit_and_inferred_deadlines() -> None:
    c = greenhouse.GreenhouseCollector()
    job = load_json("greenhouse.json")["groww"]["jobs"][0]
    co = Company(name="Groww", board="greenhouse", token="groww")
    explicit = c.to_opportunity(co, {**job, "application_deadline": "2026-12-31T18:29:59Z"}, NOW)
    assert explicit and explicit.deadline == dt("2026-12-31T18:29:59Z") and explicit.deadline_source is DeadlineSource.explicit
    inferred = c.to_opportunity(co, {**job, "content": "&lt;p&gt;Apply by 20 December 2026. Pay: stipend of ₹25,000 per month.&lt;/p&gt;"}, NOW)
    assert inferred and inferred.deadline == dt("2026-12-20T23:59:59Z") and inferred.deadline_source is DeadlineSource.inferred
    assert inferred.compensation == "₹25,000 per month"
    assert c.to_opportunity(co, {**job, "title": ""}, NOW) is None


# ------------------------------------------------------------------ lever
def test_lever_fixture() -> None:
    kept, dropped = run_ats(lever.LeverCollector(), "lever.json", "lever")
    items = by_title(kept)
    assert {"Associate Software Development Engineer (SDE) Intern", "Associate SDE- Pune", "Trainee - Recruitment Coordinator"} <= set(items)
    assert {"Account Executive", "Assistant Manager - Performance Marketing (Kirana Club)"} <= set(dropped)
    sde_intern = items["Associate Software Development Engineer (SDE) Intern"]
    assert sde_intern.type is OppType.internship and sde_intern.countries == ["IN"]
    assert sde_intern.url.startswith("https://jobs.lever.co/hevodata/")
    assert sde_intern.posted_at is not None and sde_intern.posted_at.year == 2026
    assert items["Associate SDE- Pune"].type is OppType.job
    assert items["Trainee - Recruitment Coordinator"].type is OppType.internship  # spec: "trainee" => internship


def test_lever_salary_range_and_workplace_type() -> None:
    c = lever.LeverCollector()
    assert lever._salary({"salaryRange": {"currency": "USD", "interval": "per-year-salary", "min": 100000, "max": 150000}}) == "$100,000 - $150,000/year"
    assert lever._salary({"salaryRange": {"currency": "INR", "interval": "per-month-salary", "min": 40000, "max": 40000}}) == "₹40,000/month"
    assert lever._salary({}) is None
    f = c.job_fields({"text": "Backend Engineer", "workplaceType": "remote", "categories": {"location": "Anywhere"}})
    assert f.is_remote is True
    assert c.job_fields({"text": "Backend Engineer", "workplaceType": "hybrid", "categories": {"location": "Pune"}}).is_remote is False


# ------------------------------------------------------------------ ashby
def test_ashby_fixture() -> None:
    kept, dropped = run_ats(ashby.AshbyCollector(), "ashby.json", "ashby")
    items = by_title(kept)
    assert {"Applied Scientist Intern", "Software Development Engineer 2, API"} <= set(items)
    assert "Applied AI Engineer" in dropped  # hybrid, not remote, in New York
    intern = items["Applied Scientist Intern"]
    assert intern.type is OppType.internship and intern.compensation == "$12.5K per month"
    assert intern.url.startswith("https://jobs.ashbyhq.com/ramp/")
    sarvam = items["Software Development Engineer 2, API"]
    assert sarvam.type is OppType.job and sarvam.countries == ["IN"] and not sarvam.is_remote and sarvam.org == "Sarvam"


def test_ashby_hybrid_is_not_remote_even_though_isRemote_is_true() -> None:
    c = ashby.AshbyCollector()
    assert c.job_fields({"title": "SWE", "workplaceType": "Hybrid", "isRemote": True, "location": "New York"}).is_remote is False
    assert c.job_fields({"title": "SWE", "workplaceType": "Remote", "isRemote": True, "location": "Anywhere"}).is_remote is True
    assert c.job_fields({"title": "SWE", "isRemote": True, "location": "Berlin"}).is_remote is True  # no workplaceType: fall back
    jobs = c.extract_jobs({"jobs": [{"id": 1, "isListed": True}, {"id": 2, "isListed": False}]})
    assert [j["id"] for j in jobs] == [1]


# ------------------------------------------------------------------ simplify
def test_simplify_fixture_filters_and_normalizes() -> None:
    c = simplify.SimplifyCollector()
    rows = load_json("simplify.json")
    kept = [r for r in rows if c.keep(r, NOW)]
    dropped = [r for r in rows if not c.keep(r, NOW)]
    assert len(kept) == 5 and len(dropped) == 6
    # inactive, hardware and past-season listings are dropped
    assert all(
        (not r["active"]) or r["category"] == "Hardware" or all(simplify.term_is_past(t, NOW) for t in r["terms"])
        for r in dropped
    )
    items = [c.normalize(raw("simplify", r)) for r in kept]
    assert all(i is not None for i in items)
    for i in items:
        assert i is not None
        check_contract(i)
        assert i.type is OppType.internship and i.deadline is None and i.posted_at is not None
    first = items[0]
    assert first is not None and first.org == "TikTok" and first.countries == ["US"]
    assert "machine-learning" in first.tags and first.eligibility == "PhD"
    assert any("more" in (i.location or "") for i in items if i)  # >3 locations are summarised


@pytest.mark.parametrize(
    "term,past",
    [("Summer 2026", True), ("Fall 2026", True), ("Spring 2026", True), ("Winter 2026", False), ("Spring 2027", False),
     ("Summer 2027", False), ("N/A", False), ("", False)],
)
def test_simplify_term_is_past(term: str, past: bool) -> None:
    assert simplify.term_is_past(term, NOW) is past


def test_simplify_repo_candidates_prefer_next_season() -> None:
    assert simplify.repo_candidates(NOW)[0] == "Summer2027-Internships"


# ------------------------------------------------------------------ hn_hiring
def hn_items() -> list[Opportunity]:
    c = hn_hiring.HNHiringCollector()
    story = {"id": "50716606", "title": "Ask HN: Who is hiring? (December 2026)"}
    out = []
    for ch in load_json("hn_item.json")["children"]:
        o = c.normalize(raw("hn_hiring", {"comment": ch, "story": story}))
        assert o is not None
        check_contract(o)
        out.append(o)
    return out


def test_hn_fixture() -> None:
    items = {i.org: i for i in hn_items()}
    assert len(items) == 8
    tasig = items["Tasig"]
    assert tasig.title == "Founding engineer, as an owner" and tasig.is_remote and tasig.countries == ["US"]
    assert tasig.type is OppType.job and tasig.url == "https://news.ycombinator.com/item?id=50716612"  # no apply link => permalink
    assert tasig.contact is not None and tasig.contact.website == "https://tasig.ai"
    assert tasig.posted_at == dt("2026-12-01T16:02:00Z")
    affitor = items["Affitor"]
    assert affitor.type is OppType.internship
    assert items["BREAKFAST Studio"].compensation == "$170k to $200k base + profit share"
    assert items["We The Flywheel"].countries == ["GLOBAL"]
    # header with no role-looking part never yields a title like "ONSITE"
    assert items["Shepherd (Series B)"].title == "Shepherd (Series B) is hiring"


def test_hn_prefers_job_link_and_parses_org_without_pipe() -> None:
    c = hn_hiring.HNHiringCollector()
    html = (
        "Acme Labs | ML Intern | REMOTE (India) | stipend &#x24;500&#x2F;month<p>Apply: "
        '<a href="https:&#x2F;&#x2F;acme.io&#x2F;about" rel="nofollow">https://acme.io/about</a> or '
        '<a href="https:&#x2F;&#x2F;acme.io&#x2F;careers&#x2F;ml-intern" rel="nofollow">https://acme.io/ca...</a>, '
        "email jobs [at] acme [dot] io. Deadline: 15 January 2027"
    )
    o = c.normalize(raw("hn_hiring", {"comment": {"id": 1, "text": html, "created_at": "2026-12-02T10:00:00Z"}, "story": {}}))
    assert o is not None
    assert o.url == "https://acme.io/careers/ml-intern" and o.type is OppType.internship and o.is_remote
    assert o.contact is not None and o.contact.email == "jobs@acme.io" and o.contact.website == "https://acme.io/about"
    assert o.deadline == dt("2027-01-15T23:59:59Z") and o.deadline_source is DeadlineSource.inferred
    assert hn_hiring._org_from_header("Globex - Senior engineer (remote)") == "Globex"
    assert hn_hiring._org_from_header("x" * 120) is None
    nopipe = c.normalize(raw("hn_hiring", {"comment": {"id": 2, "text": "z" * 120 + " remote", "created_at": None}, "story": {}}))
    assert nopipe is None


# ------------------------------------------------------------------ devpost
def test_devpost_fixture() -> None:
    c = devpost.DevpostCollector()
    items = [c.normalize(raw("devpost", h)) for h in load_json("devpost.json")["hackathons"]]
    assert len(items) == 9 and all(items)
    for i in items:
        assert i is not None
        check_contract(i)
        assert i.type is OppType.hackathon and i.deadline is not None and i.deadline_source is DeadlineSource.explicit
        assert i.is_remote and i.countries == ["GLOBAL"] and i.starts_at is not None and i.ends_at == i.deadline
    cg = by_title([i for i in items if i])["Codegeist 2026: Build with context. Ship with confidence."]
    assert cg.org == "Atlassian" and cg.compensation == "$120,000 prize pool"
    assert cg.deadline == dt("2026-12-22T23:59:59Z") and cg.starts_at == dt("2026-10-27T00:00:00Z")
    assert cg.url == "https://codegeist2026.devpost.com/" and "machine-learning" in cg.tags
    assert cg.org_logo and cg.org_logo.startswith("https://")  # protocol-relative thumbnail fixed up
    assert any(i and i.compensation is None for i in items)  # "$0" prize => no compensation


@pytest.mark.parametrize(
    "text,start,end",
    [
        ("Oct 27 - Dec 22, 2026", "2026-10-27T00:00:00Z", "2026-12-22T23:59:59Z"),
        ("Nov 11, 2026 - Jan 11, 2027", "2026-11-11T00:00:00Z", "2027-01-11T23:59:59Z"),
        ("Jan 10 - 12, 2027", "2027-01-10T00:00:00Z", "2027-01-12T23:59:59Z"),
        ("Dec 20 - Jan 5, 2027", "2026-12-20T00:00:00Z", "2027-01-05T23:59:59Z"),
        ("Dec 08, 2026", "2026-12-08T00:00:00Z", "2026-12-08T23:59:59Z"),
    ],
)
def test_devpost_parse_period(text: str, start: str, end: str) -> None:
    assert devpost.parse_period(text, NOW) == (dt(start), dt(end))


def test_devpost_parse_period_garbage() -> None:
    assert devpost.parse_period("soon", NOW) == (None, None) and devpost.parse_period(None, NOW) == (None, None)


# ------------------------------------------------------------------ mlh
def test_mlh_fixture() -> None:
    events = mlh.parse_events(load_text("mlh_season.html"))
    assert len(events) == 7
    c = mlh.MLHCollector()
    items = {e["name"]: c.normalize(raw("mlh", {**e, "season": 2027})) for e in events}
    for i in items.values():
        assert i is not None
        check_contract(i)
        assert i.type is OppType.hackathon and i.deadline == i.starts_at and i.deadline_source is DeadlineSource.inferred
    hc = items["Hack Canada 2027"]
    assert hc is not None and hc.url == "https://hackcanada.org" and hc.countries == ["CA"] and hc.location == "Toronto, Ontario"
    assert hc.starts_at == dt("2027-01-08T22:00:00Z") and hc.ends_at == dt("2027-01-10T22:00:00Z") and "hardware" in hc.tags
    assert items["Techacks 5.0"].countries == ["IN"]  # type: ignore[union-attr]
    ghw = items["Global Hack Week: Hacking for Good"]
    assert ghw is not None and ghw.is_remote and ghw.countries == ["GLOBAL"] and ghw.location == "Online (worldwide)"


# ------------------------------------------------------------------ unstop
def unstop_items() -> dict[str, Opportunity]:
    c = unstop.UnstopCollector()
    out: dict[str, Opportunity] = {}
    for kind, f in (("hackathons", "unstop_hackathons.json"), ("internships", "unstop_internships.json")):
        for it in load_json(f)["data"]["data"]:
            o = c.normalize(raw("unstop", {**it, "_kind": kind}))
            assert o is not None
            check_contract(o)
            out[o.title] = o
    return out


def test_unstop_fixture() -> None:
    items = unstop_items()
    hw = items["Hackwise: The Hackathon Event | IRIS'27"]
    assert hw.type is OppType.hackathon and hw.org.startswith("Indian Institute of Management")
    assert hw.deadline == dt("2026-12-19T18:29:00Z") and hw.deadline_source is DeadlineSource.explicit
    assert hw.compensation == "₹60,000 prize pool" and hw.countries == ["IN"] and hw.location == "Indore, Madhya Pradesh (hybrid)"
    assert hw.url.startswith("https://unstop.com/hackathons/hackwise-")
    cw = items["Content Writer Internship"]
    assert cw.type is OppType.internship and cw.is_remote and cw.location == "Work from home"
    assert cw.compensation == "₹5,000 - ₹7,000/month"
    react = items["React & DB Developer Internship"]
    assert "react" in react.tags and react.is_remote
    assert items["Business Development Internship"].compensation == "₹21,000/month"


def test_unstop_tech_filter() -> None:
    rows = {r["title"]: r for r in load_json("unstop_internships.json")["data"]["data"]}
    assert unstop._is_tech(rows["React & DB Developer Internship"])
    assert not unstop._is_tech(rows["Business Development Internship"])


# ------------------------------------------------------------------ devfolio
def test_devfolio_fixture() -> None:
    c = devfolio.DevfolioCollector()
    items = {}
    for f in ("devfolio_open.json", "devfolio_upcoming.json"):
        for h in load_json(f)["result"]:
            o = c.normalize(raw("devfolio", h))
            assert o is not None
            check_contract(o)
            items[o.title] = o
    tc = items["Thunder Code Season 01"]
    assert tc.url == "https://thunder-code-season.devfolio.co/" and tc.org == "PatronuX"
    assert tc.deadline == dt("2026-12-09T18:30:00Z") and tc.deadline_source is DeadlineSource.explicit
    assert tc.starts_at == dt("2026-12-10T18:30:00Z") and tc.is_remote and tc.countries == ["GLOBAL"]
    assert tc.eligibility == "Team of 1-4" and tc.contact is not None and tc.contact.email == "organizer1@example.com"
    hn = items["HackNorth: Polar Edition"]
    assert hn.org == "IEEE SSCS VIT Chennai" and hn.countries == ["IN"] and hn.location == "Chennai, Tamil Nadu, India"
    assert hn.contact is not None and hn.contact.linkedin and hn.contact.website == "https://hacknorth.sscsvitc.in/"
    assert all(i.type is OppType.hackathon and i.deadline for i in items.values())


# ------------------------------------------------------------------ luma
def test_luma_city_and_calendar_fixtures() -> None:
    c = luma.LumaCollector()
    city = luma.next_data(load_text("luma_city.html"))
    assert city is not None
    entries = luma.entries_from(city)
    assert len(entries) == 5
    items = {}
    for e in entries:
        o = c.normalize(raw("luma", e))
        assert o is not None
        check_contract(o)
        items[o.title] = o
    ch = items["Logs, Metrics & Traces at Scale, Without the Bill Shock (Bengaluru)"]
    assert ch.type is OppType.event and ch.org == "ClickHouse Events" and ch.url == "https://luma.com/clickh-mxtz"
    assert ch.countries == ["IN"] and not ch.is_remote and ch.starts_at == dt("2026-12-10T12:30:00Z")
    assert ch.deadline == ch.starts_at and ch.deadline_source is DeadlineSource.inferred
    assert ch.eligibility == "Free · Approval required"
    assert ch.contact is not None and ch.contact.website == "https://clickhouse.com/"
    assert ch.contact.linkedin == "https://www.linkedin.com/company/ClickHouseInc"

    cal = luma.next_data(load_text("luma_calendar.html"))
    assert cal is not None
    cal_items = [c.normalize(raw("luma", e)) for e in luma.entries_from(cal)]
    assert len(cal_items) == 4 and all(cal_items)
    for o in cal_items:
        assert o is not None
        check_contract(o)
        assert "San Francisco, San Francisco" not in (o.location or "")  # venue/city duplication removed


def test_luma_next_data_handles_missing_json() -> None:
    assert luma.next_data("<html><body>no data</body></html>") is None
    assert luma.next_data('<script id="__NEXT_DATA__" type="application/json">{not json</script>') is None
    cat = luma.next_data(load_text("luma_category.html"))
    assert cat is not None
    slugs = [x["calendar"]["slug"] for x in cat["data"]["featured_calendars"]]
    assert slugs and all(slugs)


# ------------------------------------------------------------------ cross-cutting
def test_no_collector_emits_html_or_overlong_text() -> None:
    all_items: list[Opportunity] = []
    all_items += run_ats(greenhouse.GreenhouseCollector(), "greenhouse.json", "greenhouse")[0]
    all_items += run_ats(lever.LeverCollector(), "lever.json", "lever")[0]
    all_items += run_ats(ashby.AshbyCollector(), "ashby.json", "ashby")[0]
    all_items += hn_items()
    all_items += list(unstop_items().values())
    for o in all_items:
        assert "<div" not in o.description and "<p>" not in o.description and "&lt;" not in o.description, o.title
        assert len(o.description) <= 4000


def test_ids_are_stable_sha1_of_canonical_url() -> None:
    raw_row = load_json("simplify.json")[0]
    c = simplify.SimplifyCollector()
    a = c.normalize(raw("simplify", raw_row))
    b = c.normalize(raw("simplify", {**raw_row, "url": raw_row["url"] + ("&" if "?" in raw_row["url"] else "?") + "utm_source=Simplify&ref=Simplify"}))
    assert a is not None and b is not None and a.id == b.id  # tracking params do not change the id
    assert a.id == make_id(raw_row["url"])
    _: Any = None
