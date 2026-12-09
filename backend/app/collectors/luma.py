"""Luma (luma.com, formerly lu.ma) public discover pages - embedded Next.js JSON.

Each page ships `<script id="__NEXT_DATA__">` with `props.pageProps.initialData`:
  * city page  `https://luma.com/{place}`   -> data.place + data.events[20] (soonest first)
  * category   `https://luma.com/ai|tech`   -> data.featured_calendars / timeline_calendars (calendar slugs)
  * calendar   `https://luma.com/{slug}`    -> data.featured_items + data.upcoming.entries
An event entry: {api_id, start_at, event: {name, url (slug), start_at, end_at, timezone, location_type,
geo_address_info{city, region, country, country_code, address}, visibility}, hosts[], calendar{}, ticket_info{is_free,
require_approval, price}, guest_count}.

Luma has city pages for Bengaluru, Mumbai and New Delhi; Chennai and Hyderabad are NOT Luma "places" (the URL falls
back to the generic discover page), so they yield nothing today but are tried in case Luma adds them.
robots.txt (luma.com) only restricts Googlebot. Luma does not publish a registration deadline, so the event start is
used as an inferred deadline.
"""
from __future__ import annotations

import logging
import re
from datetime import datetime, timezone
from typing import Any

from selectolax.lexbor import LexborHTMLParser
import json

from ..schemas import Contact, DeadlineSource, OppType, Opportunity
from .base import Collector, PoliteClient, RawItem
from .extract import build_opportunity, detect_countries, extract_tags, parse_dt, uniq

log = logging.getLogger("oppradar.collectors")

BASE = "https://luma.com"
CITY_SLUGS = ["bengaluru", "chennai", "hyderabad", "mumbai", "new-delhi"]
CATEGORY_SLUGS = ["ai", "tech"]
MAX_CALENDARS_PER_CATEGORY = 6
KEEP_COUNTRIES = {"IN"}  # for calendar (non-city) pages: keep online events + events in these countries


def next_data(html: str) -> dict[str, Any] | None:
    """The `initialData` object from a Luma page, or None."""
    node = LexborHTMLParser(html).css_first("script#__NEXT_DATA__")
    if node is None:
        return None
    try:
        return json.loads(node.text(strip=False))["props"]["pageProps"]["initialData"]
    except (ValueError, KeyError, TypeError):
        return None


def entries_from(initial: dict[str, Any]) -> list[dict[str, Any]]:
    data = initial.get("data") or {}
    out = list(data.get("events") or [])
    out += list(data.get("featured_items") or [])
    out += list((data.get("upcoming") or {}).get("entries") or [])
    return [e for e in out if isinstance(e, dict) and isinstance(e.get("event"), dict)]


class LumaCollector(Collector):
    key = "luma"
    name = "Luma events"
    type = OppType.event

    def _utcnow(self) -> datetime:  # overridable clock (tests pin it)
        return datetime.now(timezone.utc)

    async def _page(self, client: PoliteClient, slug: str) -> dict[str, Any] | None:
        url = f"{BASE}/{slug}"
        if not await client.allowed(url):
            log.info("luma: robots.txt disallows %s", url)
            return None
        return next_data(await client.get_text(url))

    async def fetch(self, client: PoliteClient) -> list[RawItem]:
        now = self._utcnow()
        seen: set[str] = set()
        out: list[RawItem] = []
        errors: list[str] = []

        def add(entries: list[dict[str, Any]], origin: str, local: bool) -> None:
            for e in entries:
                ev = e["event"]
                eid = ev.get("api_id")
                end = parse_dt(ev.get("end_at")) or parse_dt(ev.get("start_at"))
                if not eid or eid in seen or ev.get("visibility") not in (None, "public") or not end or end < now:
                    continue
                geo = ev.get("geo_address_info") or {}
                online = ev.get("location_type") == "online"
                if not local and not online and (geo.get("country_code") or "").upper() not in KEEP_COUNTRIES:
                    continue
                seen.add(eid)
                out.append(RawItem(source=self.key, data={**e, "_origin": origin}, url=f"{BASE}/{ev.get('url')}"))

        for slug in CITY_SLUGS:
            try:
                initial = await self._page(client, slug)
                place = ((initial or {}).get("data") or {}).get("place") or {}
                if place.get("slug") != slug:  # not a real Luma place (falls back to the discover page)
                    log.info("luma: %s is not a Luma city page", slug)
                    continue
                add(entries_from(initial or {}), place.get("name") or slug, local=True)
            except Exception as e:  # noqa: BLE001
                errors.append(f"{slug}: {type(e).__name__}: {e}")

        for cat in CATEGORY_SLUGS:
            try:
                initial = await self._page(client, cat)
                data = (initial or {}).get("data") or {}
                cals = [c.get("calendar") or {} for c in (data.get("featured_calendars") or []) + (data.get("timeline_calendars") or [])]
                slugs = [c["slug"] for c in cals if c.get("slug")][:MAX_CALENDARS_PER_CATEGORY]
            except Exception as e:  # noqa: BLE001
                errors.append(f"{cat}: {type(e).__name__}: {e}")
                continue
            for cs in slugs:
                try:
                    cal = await self._page(client, cs)
                    add(entries_from(cal or {}), f"{cat}:{cs}", local=False)
                except Exception as e:  # noqa: BLE001
                    errors.append(f"{cs}: {type(e).__name__}: {e}")
        if not out and errors:
            raise RuntimeError("; ".join(errors[:3]))
        return out

    def normalize(self, raw: RawItem) -> Opportunity | None:
        e = raw.data
        ev = e["event"]
        name, slug = (ev.get("name") or "").strip(), ev.get("url")
        start = parse_dt(ev.get("start_at") or e.get("start_at"))
        if not name or not slug or not start:
            return None
        geo = ev.get("geo_address_info") or {}
        online = ev.get("location_type") == "online"
        city_state = geo.get("city_state") or ", ".join(x for x in (geo.get("city"), geo.get("country")) if x)
        venue = geo.get("address")
        if venue and (venue.lower() in city_state.lower() or city_state.lower().startswith(venue.lower())):
            venue = None  # e.g. venue "San Francisco" + "San Francisco, CA"
        location = "Online" if online else ", ".join(x for x in (venue, city_state) if x) or None
        iso = (geo.get("country_code") or "").upper()
        countries = ["GLOBAL"] if online else ([iso] if len(iso) == 2 else detect_countries(city_state))
        hosts = [h for h in e.get("hosts") or [] if isinstance(h, dict)]
        cal = e.get("calendar") or {}
        host_names = [h.get("name") for h in hosts if h.get("name")]
        org = host_names[0] if host_names else (cal.get("name") or "Luma")
        ti = e.get("ticket_info") or {}
        elig = [x for x in ("Free" if ti.get("is_free") else None, "Approval required" if ti.get("require_approval") else None, "Sold out" if ti.get("is_sold_out") else None) if x]
        h0 = hosts[0] if hosts else {}
        li = h0.get("linkedin_handle")
        linkedin = f"https://www.linkedin.com{li}" if isinstance(li, str) and li.startswith(("/in/", "/company/")) else None
        contact = None
        if h0.get("website") or linkedin:
            contact = Contact(
                website=h0.get("website") or None,
                linkedin=linkedin,
                person=h0.get("name") if isinstance(li, str) and li.startswith("/in/") else None,
            )
        description = (
            f"{name}. "
            + (f"Hosted by {', '.join(host_names[:3])}. " if host_names else "")
            + (f"{'Online event' if online else 'In-person event'}" + (f" in {city_state}" if city_state and not online else "") + ". ")
            + (f"{e['guest_count']} guests registered. " if e.get("guest_count") else "")
        ).strip()
        return build_opportunity(
            source=self.key,
            type=OppType.event,
            title=name,
            org=org,
            org_logo=(cal.get("avatar_url") or None),
            url=f"{BASE}/{slug}",
            fetched_at=raw.fetched_at,
            description=description,
            contact=contact,
            location=location,
            is_remote=online,
            countries=countries,
            tags=uniq(extract_tags(name, cal.get("name")) + ["networking", "meetup"]),
            deadline=start,
            deadline_source=DeadlineSource.inferred,
            starts_at=start,
            ends_at=parse_dt(ev.get("end_at")),
            eligibility=" · ".join(elig) or None,
        )
