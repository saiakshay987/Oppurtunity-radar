"""QA: edge cases the endpoint tests in test_api.py don't cover (error shapes, bounds, CORS, ICS details,
detail-vs-list consistency, non-ASCII round trips). Reuses the fake-collector fixtures from test_api.py."""
from __future__ import annotations

import pytest

from tests.test_api import OPP_KEYS, by_title, client, loaded  # noqa: F401  (pytest fixtures)


# ---------------------------------------------------------------- GET /opportunities/{id}
def test_detail_matches_the_list_item_for_every_opportunity(loaded) -> None:
    items, total = by_title(loaded, include_expired=True, status="new,saved,applied,oa,interview,offer,rejected,hidden")
    assert total == len(items) > 0
    for item in items.values():
        detail = loaded.get(f"/api/opportunities/{item['id']}")
        assert detail.status_code == 200
        assert detail.json() == item
        assert set(detail.json()) == OPP_KEYS


def test_detail_unknown_and_odd_ids_are_clean_404s(loaded) -> None:
    for bad in ("nope", "a%20b", "x" * 300):
        r = loaded.get(f"/api/opportunities/{bad}")
        assert r.status_code == 404 and r.json() == {"detail": "Opportunity not found"}, bad
    # an encoded slash never reaches the handler (routing 404), but the error shape is still {"detail": str}
    r = loaded.get("/api/opportunities/..%2F..%2Fetc")
    assert r.status_code == 404 and isinstance(r.json()["detail"], str)


# ---------------------------------------------------------------- PATCH /opportunities/{id}/state
def test_patch_with_empty_body_keeps_status_and_notes(loaded) -> None:
    items, _ = by_title(loaded)
    oid = items["Machine Learning Intern"]["id"]
    loaded.patch(f"/api/opportunities/{oid}/state", json={"status": "saved", "notes": "keep me"})
    r = loaded.patch(f"/api/opportunities/{oid}/state", json={})
    assert r.status_code == 200
    assert r.json()["state"]["status"] == "saved" and r.json()["state"]["notes"] == "keep me"


def test_patch_notes_round_trip_non_ascii(loaded) -> None:
    """Windows' default cp1252 must never be involved: emoji, Devanagari and ₹ survive the DB round trip."""
    items, _ = by_title(loaded)
    oid = items["Machine Learning Intern"]["id"]
    notes = "Referral from Priya 🙏 · स्टाइपेंड ₹60,000 · “quotes”\nline 2"
    assert loaded.patch(f"/api/opportunities/{oid}/state", json={"notes": notes}).json()["state"]["notes"] == notes
    assert loaded.get(f"/api/opportunities/{oid}").json()["state"]["notes"] == notes


@pytest.mark.parametrize("body", [{"status": None, "notes": 5}, {"status": "Saved"}, [], "saved"])
def test_patch_rejects_malformed_bodies_with_string_detail(loaded, body) -> None:
    items, _ = by_title(loaded)
    r = loaded.patch(f"/api/opportunities/{items['Machine Learning Intern']['id']}/state", json=body)
    assert r.status_code == 422 and isinstance(r.json()["detail"], str)


def test_unhiding_returns_an_item_to_the_default_feed(loaded) -> None:
    items, total = by_title(loaded)
    oid = items["Backend Engineer"]["id"]
    loaded.patch(f"/api/opportunities/{oid}/state", json={"status": "hidden"})
    assert by_title(loaded)[1] == total - 1
    loaded.patch(f"/api/opportunities/{oid}/state", json={"status": "new"})
    after, n = by_title(loaded)
    assert n == total and "Backend Engineer" in after


# ---------------------------------------------------------------- GET /opportunities bounds
@pytest.mark.parametrize(
    "params",
    [{"limit": 0}, {"limit": 201}, {"offset": -1}, {"min_score": 101}, {"min_score": -1}, {"due_within_days": -1},
     {"sort": "random"}, {"status": "new,ghosted"}, {"remote": "maybe"}],
)
def test_list_rejects_out_of_range_params(loaded, params) -> None:
    r = loaded.get("/api/opportunities", params=params)
    assert r.status_code == 422, params
    assert isinstance(r.json()["detail"], str) and r.json()["detail"]


def test_list_offset_past_the_end_is_empty_but_keeps_total(loaded) -> None:
    total = loaded.get("/api/opportunities").json()["total"]
    r = loaded.get("/api/opportunities", params={"offset": 10_000}).json()
    assert r == {"items": [], "total": total}


def test_list_limit_200_is_allowed(loaded) -> None:
    assert loaded.get("/api/opportunities", params={"limit": 200}).status_code == 200


# ---------------------------------------------------------------- stats / refresh / profile odds
def test_stats_since_must_be_a_datetime(loaded) -> None:
    r = loaded.get("/api/stats", params={"since": "garbage"})
    assert r.status_code == 422 and isinstance(r.json()["detail"], str)
    assert loaded.get("/api/stats", params={"since": "2020-01-01T00:00:00Z"}).json()["new_since_last_visit"] >= 1


def test_refresh_with_unknown_source_finishes_without_running_anything(client) -> None:
    r = client.post("/api/refresh", json={"sources": ["does-not-exist"]})
    assert r.status_code == 202
    run = client.get(f"/api/refresh/{r.json()['run_id']}").json()
    assert run["status"] == "done" and run["per_source"] == {} and run["new_count"] == 0


def test_refresh_rejects_invalid_json(client) -> None:
    r = client.post("/api/refresh", content=b"not json", headers={"content-type": "application/json"})
    assert r.status_code == 422 and isinstance(r.json()["detail"], str)


def test_empty_profile_put_is_a_no_op(loaded) -> None:
    """Content is unchanged (updated_at may tick: the PUT still counts as a save)."""
    strip = lambda p: {k: v for k, v in p.items() if k != "updated_at"}  # noqa: E731
    before = loaded.get("/api/profile").json()
    assert strip(loaded.put("/api/profile", json={}).json()) == strip(before)


# ---------------------------------------------------------------- ICS export
def test_ics_with_nothing_tracked_is_a_valid_empty_calendar(loaded) -> None:
    r = loaded.get("/api/export/calendar.ics")
    assert r.status_code == 200
    assert r.text.startswith("BEGIN:VCALENDAR\r\n") and r.text.endswith("END:VCALENDAR\r\n")
    assert "BEGIN:VEVENT" not in r.text


def test_ics_skips_offer_rejected_hidden_and_rolling(loaded) -> None:
    items, _ = by_title(loaded, include_expired=True)
    for title, status in [("Machine Learning Intern", "offer"), ("Global LLM Hackathon", "rejected"), ("Backend Engineer", "hidden"),
                          ("Dev Meetup", "saved")]:  # Dev Meetup has no deadline
        loaded.patch(f"/api/opportunities/{items[title]['id']}/state", json={"status": status})
    assert "BEGIN:VEVENT" not in loaded.get("/api/export/calendar.ics").text


def test_ics_lines_are_crlf_and_folded_to_75_octets(loaded) -> None:
    items, _ = by_title(loaded)
    loaded.patch(f"/api/opportunities/{items['Machine Learning Intern']['id']}/state", json={"status": "applied"})
    text = loaded.get("/api/export/calendar.ics").text
    assert "\n" not in text.replace("\r\n", "")  # no bare LF
    for line in text.split("\r\n"):
        assert len(line.encode("utf-8")) <= 75, line
    unfolded = text.replace("\r\n ", "")
    assert "SUMMARY:[internship] Machine Learning Intern — " in unfolded


# ---------------------------------------------------------------- app-level: errors + CORS
def test_unknown_route_and_wrong_method_use_string_detail(client) -> None:
    r = client.get("/api/does-not-exist")
    assert r.status_code == 404 and r.json() == {"detail": "Not Found"}
    r = client.delete("/api/profile")
    assert r.status_code == 405 and r.json() == {"detail": "Method Not Allowed"}


@pytest.mark.parametrize("origin", ["http://localhost:5173", "http://127.0.0.1:5173"])
def test_cors_preflight_allows_the_vite_dev_origin(client, origin) -> None:
    r = client.options("/api/opportunities/x/state", headers={"Origin": origin, "Access-Control-Request-Method": "PATCH",
                                                              "Access-Control-Request-Headers": "content-type"})
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == origin
    assert "PATCH" in r.headers["access-control-allow-methods"]


def test_cors_preflight_rejects_other_origins(client) -> None:
    r = client.options("/api/opportunities", headers={"Origin": "http://evil.example", "Access-Control-Request-Method": "GET"})
    assert r.status_code == 400 and "access-control-allow-origin" not in r.headers
