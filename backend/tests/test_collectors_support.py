"""Shared helpers for the collector tests (no tests in this module). Fixtures are real payloads recorded on
2026-12-09 and trimmed; see tests/fixtures/README.md."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from app.collectors.base import PoliteClient, RawItem
from app.schemas import Opportunity

FIXTURES = Path(__file__).resolve().parent / "fixtures"
# "now" for the recorded data: normalizers take it from RawItem.fetched_at, so tests are date-independent
NOW = datetime(2026, 12, 9, 6, 0, 0, tzinfo=timezone.utc)


def load_json(name: str) -> Any:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def load_text(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


def raw(source: str, data: dict[str, Any], url: str | None = None) -> RawItem:
    return RawItem(source=source, data=data, url=url, fetched_at=NOW)


def check_contract(o: Opportunity) -> None:
    """Invariants every collector output must satisfy (shared/contract.md)."""
    assert len(o.id) == 40 and all(c in "0123456789abcdef" for c in o.id)
    assert o.url.startswith(("http://", "https://"))
    assert o.title.strip() and o.org.strip()
    assert len(o.description) <= 4000
    assert (o.deadline is None) == (o.deadline_source.value == "none"), "deadline_source must be 'none' iff deadline is null"
    assert o.tags == [t.lower() for t in o.tags] and len(set(o.tags)) == len(o.tags)
    assert len(set(o.countries)) == len(o.countries)
    for c in o.countries:
        assert c == "GLOBAL" or (len(c) == 2 and c.isupper()), c
    if o.org_logo:
        assert o.org_logo.startswith("http")
    # the wire format must serialize (datetimes -> "...Z")
    dumped = o.model_dump(mode="json")
    for k in ("deadline", "posted_at", "starts_at", "ends_at", "fetched_at"):
        v = dumped[k]
        assert v is None or (v.endswith("Z") and len(v) == 20), (k, v)


def mock_client(handler, tmp_path: Path) -> PoliteClient:
    """PoliteClient wired to an httpx.MockTransport; no throttling, no network."""
    return PoliteClient(min_interval=0, retries=0, cache_dir=tmp_path, use_cache=False, transport=httpx.MockTransport(handler))
