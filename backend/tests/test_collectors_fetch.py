"""Offline tests of each collector's fetch() flow (pagination, fallbacks, robots.txt, partial failures) using
httpx.MockTransport + the recorded fixtures. No network."""
from __future__ import annotations

import json

import httpx
import pytest

from app.collectors import ashby, devfolio, devpost, greenhouse, hn_hiring, jobs_common, lever, luma, mlh, registry, simplify, unstop
from app.collectors.base import Collector, RawItem
from app.collectors.jobs_common import Company
from app.schemas import OppType

from .test_collectors_support import NOW, check_contract, load_json, load_text, mock_client

ROBOTS_UNSTOP = "User-agent: *\nAllow: /_next/\nAllow: /api/public/*\nDisallow: /api/get-attachment/*\nDisallow: /api/*\nDisallow: /u/*\n"
ROBOTS_LUMA = "User-agent: Googlebot\nDisallow: /social-share\nDisallow: /in/\n"
ROBOTS_MLH = "User-agent: *\nDisallow: /account/\nDisallow: /auth/\nAllow: /\n"


def text(body: str, status: int = 200) -> httpx.Response:
    return httpx.Response(status, text=body)


def js(obj, status: int = 200) -> httpx.Response:
    return httpx.Response(status, json=obj)


# ------------------------------------------------------------------ devpost
async def test_devpost_paginates_until_empty_page(tmp_path) -> None:
    pages: list[int] = []

    def handler(req: httpx.Request) -> httpx.Response:
        assert req.url.params.get_list("status[]") == ["open", "upcoming"]
        page = int(req.url.params["page"])
        pages.append(page)
        return js(load_json("devpost.json")) if page == 1 else js({"hackathons": [], "meta": {"total_count": 9}})

    async with mock_client(handler, tmp_path) as client:
        items, err = await devpost.DevpostCollector().collect(client)
    assert err is None and len(items) == 9 and pages == [1, 2]
    for i in items:
        check_contract(i)


async def test_devpost_http_error_is_reported_not_raised(tmp_path) -> None:
    async with mock_client(lambda req: httpx.Response(503), tmp_path) as client:
        items, err = await devpost.DevpostCollector().collect(client)
    assert items == [] and err is not None and "503" in err


# ------------------------------------------------------------------ hn
async def test_hn_two_step_fetch_filters_to_remote_or_intern(tmp_path) -> None:
    story_id = load_json("hn_search.json")["hits"][0]["objectID"]
    paths: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        paths.append(req.url.path)
        if req.url.path.endswith("/search_by_date"):
            assert "author_whoishiring" in req.url.params["tags"]
            return js(load_json("hn_search.json"))
        assert req.url.path.endswith(f"/items/{story_id}")
        return js(load_json("hn_item.json"))

    async with mock_client(handler, tmp_path) as client:
        items, err = await hn_hiring.HNHiringCollector().collect(client)
    assert err is None and len(paths) == 2
    assert len(items) == 6  # the two fixture posts that mention neither REMOTE nor INTERN were dropped
    assert {i.org for i in items} == {"Coveo", "Affitor", "BREAKFAST Studio", "Tasig", "We The Flywheel", "Qualcomm"}
    assert all(i.source == "hn_hiring" for i in items)


async def test_hn_no_story_found_is_an_error(tmp_path) -> None:
    def handler(req: httpx.Request) -> httpx.Response:
        return js({"hits": [{"objectID": "1", "title": "Ask HN: Who wants to be hired? (December 2026)"}]})

    async with mock_client(handler, tmp_path) as client:
        items, err = await hn_hiring.HNHiringCollector().collect(client)
    assert items == [] and err is not None and "Who is hiring" in err


# ------------------------------------------------------------------ simplify
async def test_simplify_falls_back_to_previous_season_repo(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(simplify.SimplifyCollector, "_utcnow", lambda self: NOW)
    requested: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        requested.append(req.url.path)
        if "Summer2027-Internships" in req.url.path:
            return httpx.Response(404)
        assert req.url.path.endswith("/dev/.github/scripts/listings.json")
        return js(load_json("simplify.json"))

    async with mock_client(handler, tmp_path) as client:
        items, err = await simplify.SimplifyCollector().collect(client)
    assert err is None and len(requested) == 2 and "Summer2027" in requested[0] and "Summer2026" in requested[1]
    assert len(items) == 5 and all(i.type is OppType.internship for i in items)


async def test_simplify_all_repos_missing(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(simplify.SimplifyCollector, "_utcnow", lambda self: NOW)
    async with mock_client(lambda req: httpx.Response(404), tmp_path) as client:
        items, err = await simplify.SimplifyCollector().collect(client)
    assert items == [] and err is not None and "listings.json" in err


# ------------------------------------------------------------------ mlh
async def test_mlh_parses_current_season_and_skips_past_events(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(mlh.MLHCollector, "_utcnow", lambda self: NOW)

    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.path == "/robots.txt":
            return text(ROBOTS_MLH)
        if req.url.path == "/seasons/2027/events":
            return text(load_text("mlh_season.html"))
        return httpx.Response(404)

    async with mock_client(handler, tmp_path) as client:
        items, err = await mlh.MLHCollector().collect(client)
    assert err is None
    assert len(items) == 6 and "Global Hack Week: Hacking for Good" not in {i.title for i in items}  # June 2026: over
    assert all(i.deadline and i.deadline >= NOW for i in items)


async def test_mlh_respects_robots_txt(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(mlh.MLHCollector, "_utcnow", lambda self: NOW)

    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.path == "/robots.txt":
            return text("User-agent: *\nDisallow: /seasons/\n")
        raise AssertionError(f"must not fetch {req.url} when robots.txt disallows it")

    async with mock_client(handler, tmp_path) as client:
        items, err = await mlh.MLHCollector().collect(client)
    assert items == [] and err is not None and "robots.txt" in err


# ------------------------------------------------------------------ unstop
def _unstop_handler(robots: str = ROBOTS_UNSTOP):
    calls: list[tuple[str, str]] = []

    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.path == "/robots.txt":
            return text(robots)
        assert req.url.path.startswith("/api/public/"), "only /api/public/ may be requested"
        kind = req.url.params["opportunity"]
        calls.append((kind, req.url.params["page"]))
        body = load_json("unstop_hackathons.json" if kind == "hackathons" else "unstop_internships.json")
        body["data"]["next_page_url"] = None  # single page
        return js(body)

    return handler, calls


async def test_unstop_fetch_only_uses_public_api_and_filters_tech_internships(tmp_path) -> None:
    handler, calls = _unstop_handler()
    async with mock_client(handler, tmp_path) as client:
        items, err = await unstop.UnstopCollector().collect(client)
    assert err is None and calls == [("hackathons", "1"), ("internships", "1")]
    rows = load_json("unstop_internships.json")["data"]["data"]
    n_tech = sum(1 for r in rows if unstop._is_tech(r))
    assert 0 < n_tech < len(rows)
    assert len([i for i in items if i.type is OppType.internship]) == n_tech
    assert len([i for i in items if i.type is OppType.hackathon]) == 4
    for i in items:
        check_contract(i)


async def test_unstop_dedupes_listings_that_repeat_across_pages(tmp_path) -> None:
    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.path == "/robots.txt":
            return text(ROBOTS_UNSTOP)
        kind, page = req.url.params["opportunity"], int(req.url.params["page"])
        body = load_json("unstop_hackathons.json" if kind == "hackathons" else "unstop_internships.json")
        # the live listing shifts while we page, so page 2 repeats page 1's items
        body["data"]["next_page_url"] = "https://unstop.com/next" if page == 1 else None
        return js(body)

    async with mock_client(handler, tmp_path) as client:
        items, err = await unstop.UnstopCollector().collect(client)
    assert err is None
    assert len({i.id for i in items}) == len(items) == 4 + sum(1 for r in load_json("unstop_internships.json")["data"]["data"] if unstop._is_tech(r))


async def test_unstop_disallowed_by_robots(tmp_path) -> None:
    handler, calls = _unstop_handler(robots="User-agent: *\nDisallow: /api/\n")
    async with mock_client(handler, tmp_path) as client:
        items, err = await unstop.UnstopCollector().collect(client)
    assert items == [] and err is not None and "robots.txt" in err and calls == []


# ------------------------------------------------------------------ devfolio
async def test_devfolio_both_filters_dedupes_and_skips_private(tmp_path) -> None:
    seen: list[tuple[str, str]] = []

    def handler(req: httpx.Request) -> httpx.Response:
        flt, page = req.url.params["filter"], req.url.params["page"]
        seen.append((flt, page))
        body = load_json("devfolio_open.json" if flt == "application_open" else "devfolio_upcoming.json")
        if flt == "application_open":  # fixture says pages=2: page 2 repeats page 1 -> must be de-duplicated
            body["result"][0] = {**body["result"][0], "private": True}
        return js(body)

    async with mock_client(handler, tmp_path) as client:
        items, err = await devfolio.DevfolioCollector().collect(client)
    assert err is None
    assert {f for f, _ in seen} == {"application_open", "upcoming"}
    assert len({i.id for i in items}) == len(items) == 9  # 5 open - 1 private + 5 upcoming
    for i in items:
        check_contract(i)


# ------------------------------------------------------------------ luma
async def test_luma_cities_categories_and_calendars(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(luma.LumaCollector, "_utcnow", lambda self: NOW)
    cat = load_text("luma_category.html")
    cat_data = luma.next_data(cat)
    assert cat_data is not None
    cal_slugs = [c["calendar"]["slug"] for c in cat_data["data"]["featured_calendars"] + cat_data["data"]["timeline_calendars"]]
    requested: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.path == "/robots.txt":
            return text(ROBOTS_LUMA)
        slug = req.url.path.strip("/")
        requested.append(slug)
        if slug == "bengaluru":
            return text(load_text("luma_city.html"))
        if slug in ("ai", "tech", "chennai", "hyderabad", "mumbai", "new-delhi"):
            return text(cat)  # chennai/hyderabad/...: not Luma places -> generic page without data.place
        if slug in cal_slugs:
            return text(load_text("luma_calendar.html"))
        return httpx.Response(404)

    async with mock_client(handler, tmp_path) as client:
        items, err = await luma.LumaCollector().collect(client)
    assert err is None
    assert {"bengaluru", "chennai", "hyderabad", "ai", "tech"} <= set(requested)  # all attempted, no errors from the non-places
    # 5 Bengaluru events + the only calendar event that is online or in India (the rest are abroad and in person)
    assert len(items) == 6
    assert len({i.id for i in items}) == 6
    assert all(i.type is OppType.event for i in items)
    abroad = [i for i in items if "IN" not in i.countries and not i.is_remote]
    assert abroad == []
    for i in items:
        check_contract(i)


async def test_luma_all_pages_failing_reports_error(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(luma.LumaCollector, "_utcnow", lambda self: NOW)

    def handler(req: httpx.Request) -> httpx.Response:
        return text("", 404) if req.url.path == "/robots.txt" else httpx.Response(500)

    async with mock_client(handler, tmp_path) as client:
        items, err = await luma.LumaCollector().collect(client)
    assert items == [] and err is not None


# ------------------------------------------------------------------ ATS collectors (partial / total failure)
ATS = [
    (greenhouse.GreenhouseCollector, "greenhouse", "greenhouse.json", "groww", lambda p: p),
    (lever.LeverCollector, "lever", "lever.json", "hevodata", lambda p: p),
    (ashby.AshbyCollector, "ashby", "ashby.json", "ramp", lambda p: p),
]


@pytest.mark.parametrize("cls,board,fixture,good_token,_", ATS)
async def test_ats_one_dead_board_does_not_sink_the_rest(tmp_path, monkeypatch, cls, board, fixture, good_token, _) -> None:
    companies = [Company(name="Good Co", board=board, token=good_token), Company(name="Dead Co", board=board, token="deadco")]
    monkeypatch.setattr(jobs_common, "load_companies", lambda b=None, path=None: companies)
    payload = load_json(fixture)[good_token]

    def handler(req: httpx.Request) -> httpx.Response:
        return js(payload) if good_token in str(req.url) else httpx.Response(404)

    c = cls()
    async with mock_client(handler, tmp_path) as client:
        items, err = await c.collect(client)
    assert err is None and len(items) >= 1
    assert all(i.org == "Good Co" or board == "greenhouse" for i in items)  # greenhouse prefers the posting's own company_name
    assert set(c.last_errors) == {"deadco"}
    for i in items:
        check_contract(i)
        assert i.source == board


@pytest.mark.parametrize("cls,board,fixture,good_token,_", ATS)
async def test_ats_every_board_failing_is_a_collector_error(tmp_path, monkeypatch, cls, board, fixture, good_token, _) -> None:
    companies = [Company(name="A", board=board, token="a"), Company(name="B", board=board, token="b")]
    monkeypatch.setattr(jobs_common, "load_companies", lambda b=None, path=None: companies)
    async with mock_client(lambda req: httpx.Response(500), tmp_path) as client:
        items, err = await cls().collect(client)
    assert items == [] and err is not None and "all 2" in err


def test_ats_api_urls_match_the_documented_endpoints() -> None:
    co = Company(name="X", board="x", token="tok")
    assert greenhouse.GreenhouseCollector().api_url(co) == "https://boards-api.greenhouse.io/v1/boards/tok/jobs?content=true"
    assert lever.LeverCollector().api_url(co) == "https://api.lever.co/v0/postings/tok?mode=json"
    assert ashby.AshbyCollector().api_url(co) == "https://api.ashbyhq.com/posting-api/job-board/tok?includeCompensation=true"


# ------------------------------------------------------------------ base contract + registry
async def test_collect_never_raises(tmp_path) -> None:
    class Boom(Collector):
        key, name, type = "boom", "Boom", OppType.job

        async def fetch(self, client):  # type: ignore[no-untyped-def]
            raise ValueError("network exploded")

        def normalize(self, raw):  # type: ignore[no-untyped-def]
            return None

    class HalfBroken(Collector):
        key, name, type = "half", "Half", OppType.job

        async def fetch(self, client):  # type: ignore[no-untyped-def]
            return [RawItem(source="half", data={"ok": False}), RawItem(source="half", data={"ok": True})]

        def normalize(self, raw):  # type: ignore[no-untyped-def]
            if not raw.data["ok"]:
                raise KeyError("bad item")
            return None

    async with mock_client(lambda req: httpx.Response(200), tmp_path) as client:
        assert await Boom().collect(client) == ([], "ValueError: network exploded")
        assert await HalfBroken().collect(client) == ([], None)  # a bad item is skipped, not fatal


def test_registry_has_every_source_once() -> None:
    keys = [c.key for c in registry.COLLECTORS]
    assert sorted(keys) == sorted(
        ["greenhouse", "lever", "ashby", "simplify", "hn_hiring", "devpost", "mlh", "unstop", "devfolio", "luma"]
    )
    assert len(set(keys)) == len(keys)
    for c in registry.COLLECTORS:
        assert c.name and c.type in ("mixed", *[t for t in OppType])
    assert [c.key for c in registry.get_collectors(["devpost"])] == ["devpost"]
    enabled = {c.key for c in registry.get_collectors()}
    assert enabled == {c.key for c in registry.COLLECTORS if c.enabled}


def test_user_agent_is_the_documented_one() -> None:
    from app.config import settings

    assert settings.USER_AGENT == "OppRadar/1.0 (personal, non-commercial)"
    _ = json  # keep import used
