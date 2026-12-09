"""Smoke tests for the fixture-backed API (foundation)."""
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app


def test_api_smoke(monkeypatch: pytest.MonkeyPatch) -> None:
    """Fixture mode (USE_FIXTURES=true): the DB is seeded from shared/fixtures at startup."""
    monkeypatch.setattr(settings, "USE_FIXTURES", True)
    with TestClient(app) as c:
        assert c.get("/api/health").json()["status"] == "ok"
        r = c.get("/api/opportunities", params={"limit": 5})
        body = r.json()
        assert r.status_code == 200 and body["total"] > 0 and len(body["items"]) == 5
        first = body["items"][0]
        assert {"match", "state", "deadline", "contact"} <= first.keys()
        assert c.get(f"/api/opportunities/{first['id']}").status_code == 200
        assert c.get("/api/opportunities/nope").json() == {"detail": "Opportunity not found"}
        r = c.get("/api/opportunities", params={"type": "bogus"})
        assert r.status_code == 422 and isinstance(r.json()["detail"], str)
        r = c.patch(f"/api/opportunities/{first['id']}/state", json={"status": "saved"})
        assert r.json()["state"]["status"] == "saved"
        assert c.get("/api/stats").json()["by_type"].keys() == {"hackathon", "internship", "job", "event"}
        assert c.get("/api/sources").json()["items"]
        run = c.post("/api/refresh").json()["run_id"]
        assert c.get(f"/api/refresh/{run}").json()["status"] == "done"
        assert "BEGIN:VCALENDAR" in c.get("/api/export/calendar.ics").text
        assert c.get("/api/profile").json()["preferences"]["countries"] == ["IN"]
