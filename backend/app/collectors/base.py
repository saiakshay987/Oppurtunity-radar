"""Collector base class + PoliteClient (rate limit, UA, retries, disk cache, robots.txt).

Collector contract:
    class DevpostCollector(Collector):
        key = "devpost"; name = "Devpost"; type = "hackathon"
        async def fetch(self, client: PoliteClient) -> list[RawItem]: ...
        def normalize(self, raw: RawItem) -> Opportunity | None: ...

`normalize` returns the API schema `app.schemas.Opportunity` (use `make_id(url)` for `id`),
or None to drop an item. Collectors must never raise out of `collect()`.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, ClassVar, Literal
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from urllib.robotparser import RobotFileParser

import httpx

from ..config import settings
from ..schemas import OppType, Opportunity

log = logging.getLogger("oppradar.collectors")

TRACKING_PARAMS = {"ref", "source", "gh_src", "lever-source", "fbclid", "gclid", "mc_cid", "mc_eid"}


def canonical_url(url: str) -> str:
    """Lower-case scheme+host, strip tracking params (utm_* etc.), fragment and trailing '/'."""
    parts = urlsplit(url.strip())
    query = [
        (k, v)
        for k, v in parse_qsl(parts.query, keep_blank_values=True)
        if not k.lower().startswith("utm_") and k.lower() not in TRACKING_PARAMS
    ]
    path = parts.path.rstrip("/")
    return urlunsplit((parts.scheme.lower(), parts.netloc.lower(), path, urlencode(query), ""))


def make_id(url: str) -> str:
    """Opportunity.id = sha1 of the canonical URL (lowercased)."""
    return hashlib.sha1(canonical_url(url).lower().encode("utf-8")).hexdigest()


@dataclass
class RawItem:
    """Whatever a source returned for one posting, before normalization."""

    source: str
    data: dict[str, Any]
    url: str | None = None
    fetched_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


class Collector(ABC):
    key: ClassVar[str]
    name: ClassVar[str]
    type: ClassVar[OppType | Literal["mixed"]]
    enabled: bool = True

    @abstractmethod
    async def fetch(self, client: "PoliteClient") -> list[RawItem]:
        """Download raw items. May raise; `collect()` handles errors."""

    @abstractmethod
    def normalize(self, raw: RawItem) -> Opportunity | None:
        """Map one RawItem to the contract Opportunity (or None to skip)."""

    async def collect(self, client: "PoliteClient") -> tuple[list[Opportunity], str | None]:
        """fetch + normalize; never raises. Returns (items, error_message_or_None)."""
        try:
            raws = await self.fetch(client)
        except Exception as e:  # noqa: BLE001
            log.warning("collector %s failed: %s", self.key, e)
            return [], f"{type(e).__name__}: {e}"
        out: list[Opportunity] = []
        for r in raws:
            try:
                o = self.normalize(r)
            except Exception as e:  # noqa: BLE001
                log.debug("normalize failed in %s: %s", self.key, e)
                continue
            if o is not None:
                out.append(o)
        return out, None


class PoliteClient:
    """Shared async HTTP client.

    - User-Agent `OppRadar/1.0 (personal, non-commercial)`
    - <= 1 request/second per host
    - timeout 20 s, 2 retries with exponential backoff (network errors, 429, 5xx)
    - 1 h disk cache for successful GETs (settings.cache_dir / "http")
    - `allowed(url)` checks robots.txt (cached per host)

    Use as `async with PoliteClient() as client: ...`.
    """

    def __init__(
        self,
        *,
        min_interval: float = 1.0,
        timeout: float = 20.0,
        retries: int = 2,
        cache_ttl: float = 3600.0,
        cache_dir: Path | None = None,
        use_cache: bool = True,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.min_interval = min_interval
        self.retries = retries
        self.cache_ttl = cache_ttl
        self.use_cache = use_cache
        self.cache_dir = cache_dir or (settings.cache_dir / "http")
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self._client = httpx.AsyncClient(
            headers={"User-Agent": settings.USER_AGENT, "Accept-Language": "en"},
            timeout=timeout,
            follow_redirects=True,
            transport=transport,
        )
        self._host_locks: dict[str, asyncio.Lock] = {}
        self._host_last: dict[str, float] = {}
        self._robots: dict[str, RobotFileParser | None] = {}

    async def __aenter__(self) -> "PoliteClient":
        return self

    async def __aexit__(self, *exc: object) -> None:
        await self.aclose()

    async def aclose(self) -> None:
        await self._client.aclose()

    # ---------- cache
    def _cache_path(self, method: str, url: str, params: dict[str, Any] | None, body: Any) -> Path:
        key = json.dumps([method, url, sorted((params or {}).items()), body], sort_keys=True, default=str)
        return self.cache_dir / (hashlib.sha1(key.encode("utf-8")).hexdigest() + ".json")

    def _cache_get(self, path: Path) -> str | None:
        if not self.use_cache or not path.exists():
            return None
        if time.time() - path.stat().st_mtime > self.cache_ttl:
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))["text"]
        except (OSError, ValueError, KeyError):
            return None

    def _cache_put(self, path: Path, url: str, text: str) -> None:
        if not self.use_cache:
            return
        try:
            path.write_text(json.dumps({"url": url, "text": text}, ensure_ascii=False), encoding="utf-8")
        except OSError as e:
            log.debug("cache write failed: %s", e)

    # ---------- rate limit
    async def _throttle(self, host: str) -> None:
        lock = self._host_locks.setdefault(host, asyncio.Lock())
        async with lock:
            wait = self._host_last.get(host, 0.0) + self.min_interval - time.monotonic()
            if wait > 0:
                await asyncio.sleep(wait)
            self._host_last[host] = time.monotonic()

    # ---------- core request
    async def request_text(
        self,
        method: str,
        url: str,
        *,
        params: dict[str, Any] | None = None,
        json_body: Any = None,
        headers: dict[str, str] | None = None,
        cache: bool = True,
    ) -> str:
        """Return response text; raises httpx.HTTPError after retries are exhausted."""
        cpath = self._cache_path(method, url, params, json_body)
        if cache:
            hit = self._cache_get(cpath)
            if hit is not None:
                return hit
        host = urlsplit(url).netloc.lower()
        last_exc: Exception | None = None
        for attempt in range(self.retries + 1):
            await self._throttle(host)
            try:
                resp = await self._client.request(method, url, params=params, json=json_body, headers=headers)
                if resp.status_code == 429 or resp.status_code >= 500:
                    raise httpx.HTTPStatusError(f"HTTP {resp.status_code}", request=resp.request, response=resp)
                resp.raise_for_status()
                text = resp.text
                if cache:
                    self._cache_put(cpath, url, text)
                return text
            except httpx.HTTPStatusError as e:
                last_exc = e
                if e.response.status_code < 500 and e.response.status_code != 429:
                    raise  # 4xx (not 429): retrying won't help
            except httpx.TransportError as e:
                last_exc = e
            if attempt < self.retries:
                await asyncio.sleep(1.5 * (2**attempt))
        assert last_exc is not None
        raise last_exc

    async def get_text(self, url: str, *, params: dict[str, Any] | None = None, headers: dict[str, str] | None = None, cache: bool = True) -> str:
        return await self.request_text("GET", url, params=params, headers=headers, cache=cache)

    async def get_json(self, url: str, *, params: dict[str, Any] | None = None, headers: dict[str, str] | None = None, cache: bool = True) -> Any:
        return json.loads(await self.get_text(url, params=params, headers=headers, cache=cache))

    async def post_json(self, url: str, body: Any, *, headers: dict[str, str] | None = None, cache: bool = True) -> Any:
        """POST JSON (e.g. GraphQL APIs). Cached like GETs, keyed by body."""
        return json.loads(await self.request_text("POST", url, json_body=body, headers=headers, cache=cache))

    # ---------- robots.txt
    async def allowed(self, url: str) -> bool:
        """True if robots.txt permits our UA to fetch `url` (missing/unreachable robots => allowed)."""
        parts = urlsplit(url)
        base = f"{parts.scheme}://{parts.netloc}"
        if base not in self._robots:
            rp: RobotFileParser | None = RobotFileParser()
            try:
                text = await self.get_text(base + "/robots.txt")
                rp.parse(text.splitlines())  # type: ignore[union-attr]
            except httpx.HTTPStatusError as e:
                rp = None if e.response.status_code in (404, 410) else rp
                if rp is not None:  # 401/403 etc. => treat as disallow all
                    rp.parse(["User-agent: *", "Disallow: /"])
            except httpx.HTTPError:
                rp = None
            self._robots[base] = rp
        rp = self._robots[base]
        return True if rp is None else rp.can_fetch(settings.USER_AGENT, url)
