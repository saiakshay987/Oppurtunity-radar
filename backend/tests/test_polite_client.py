"""Offline tests for PoliteClient + URL helpers (httpx.MockTransport, no network)."""
import httpx

from app.collectors.base import PoliteClient, canonical_url, make_id


def test_canonical_url_and_id() -> None:
    a = canonical_url("HTTPS://Jobs.Example.com/x/1/?utm_source=li&gh_src=abc&id=7#frag")
    assert a == "https://jobs.example.com/x/1?id=7"
    assert make_id("https://jobs.example.com/x/1/?utm_medium=x") == make_id("https://JOBS.example.com/x/1")


async def test_retry_cache_and_robots(tmp_path) -> None:
    calls = {"n": 0}

    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.path == "/robots.txt":
            return httpx.Response(200, text="User-agent: *\nDisallow: /private")
        calls["n"] += 1
        assert req.headers["user-agent"].startswith("OppRadar/1.0")
        if calls["n"] == 1:
            return httpx.Response(503)
        return httpx.Response(200, json={"ok": True})

    async with PoliteClient(min_interval=0, cache_dir=tmp_path, transport=httpx.MockTransport(handler)) as c:
        assert await c.get_json("https://h.example/api") == {"ok": True}
        assert calls["n"] == 2
        assert await c.get_json("https://h.example/api") == {"ok": True}  # served from cache
        assert calls["n"] == 2
        assert await c.allowed("https://h.example/public")
        assert not await c.allowed("https://h.example/private/x")
