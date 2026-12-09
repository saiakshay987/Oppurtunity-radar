"""Devpost public hackathons JSON.

GET https://devpost.com/api/hackathons?status[]=open&status[]=upcoming&page=N   (9 per page, `meta.total_count`)
Each item: {id, title, url, displayed_location: {location}, open_state, thumbnail_url (protocol-relative),
submission_period_dates ("Oct 27 - Dec 22, 2026"), themes: [{name}], prize_amount (html), registrations_count,
organization_name, invite_only, ...}. robots.txt allows everything for generic agents.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

from ..schemas import DeadlineSource, OppType, Opportunity
from .base import Collector, PoliteClient, RawItem
from .extract import build_opportunity, detect_countries, extract_tags, html_to_text, uniq

API = "https://devpost.com/api/hackathons"
MAX_PAGES = 30
_MONTHS = {m: i + 1 for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"])}
_PERIOD = re.compile(
    r"^\s*([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:,\s*(\d{4}))?\s*(?:[-–—]\s*(?:([A-Za-z]{3,9})\.?\s+)?(\d{1,2})(?:,\s*(\d{4}))?)?\s*$"
)


def parse_period(text: str | None, now: datetime | None = None) -> tuple[datetime | None, datetime | None]:
    """"Oct 27 - Dec 22, 2026" / "Nov 11, 2026 - Jan 11, 2027" / "Jan 10 - 12, 2027" -> (start 00:00 UTC, end 23:59:59 UTC)."""
    m = _PERIOD.match(text or "")
    if not m:
        return None, None
    mon1, d1, y1, mon2, d2, y2 = m.groups()
    try:
        m1 = _MONTHS[mon1.lower()[:3]]
        m2 = _MONTHS[mon2.lower()[:3]] if mon2 else m1
        year_hint = int(y2 or y1 or (now or datetime.now(timezone.utc)).year)
        if d2 is None:  # a single day: "Dec 08, 2026"
            start = datetime(year_hint, m1, int(d1), tzinfo=timezone.utc)
            return start, start.replace(hour=23, minute=59, second=59)
        end_year = int(y2) if y2 else year_hint
        start_year = int(y1) if y1 else (end_year if m1 <= m2 else end_year - 1)
        start = datetime(start_year, m1, int(d1), tzinfo=timezone.utc)
        end = datetime(end_year, m2, int(d2), 23, 59, 59, tzinfo=timezone.utc)
    except (KeyError, ValueError):
        return None, None
    return start, end


def _prize(raw: str | None) -> str | None:
    text = html_to_text(raw or "", max_len=None)
    digits = re.sub(r"[^\d]", "", text)
    if not digits or int(digits) == 0:
        return None
    return f"{text} prize pool"


class DevpostCollector(Collector):
    key = "devpost"
    name = "Devpost"
    type = OppType.hackathon

    async def fetch(self, client: PoliteClient) -> list[RawItem]:
        out: list[RawItem] = []
        total = None
        for page in range(1, MAX_PAGES + 1):
            data = await client.get_json(API, params={"status[]": ["open", "upcoming"], "page": page})
            items = data.get("hackathons") or []
            total = (data.get("meta") or {}).get("total_count", total)
            out += [RawItem(source=self.key, data=h, url=h.get("url")) for h in items]
            if not items or (total is not None and len(out) >= total):
                break
        return out

    def normalize(self, raw: RawItem) -> Opportunity | None:
        h: dict[str, Any] = raw.data
        title, url = (h.get("title") or "").strip(), (h.get("url") or "").strip()
        if not title or not url:
            return None
        loc = ((h.get("displayed_location") or {}).get("location") or "").strip()
        online = loc.lower() in ("online", "worldwide", "") or "online" in loc.lower()
        start, end = parse_period(h.get("submission_period_dates"), raw.fetched_at)
        themes = [t.get("name", "") for t in h.get("themes") or [] if isinstance(t, dict)]
        org = (h.get("organization_name") or "").strip() or "Devpost"
        prize = _prize(h.get("prize_amount"))
        logo = h.get("thumbnail_url") or None
        if logo and logo.startswith("//"):
            logo = "https:" + logo
        invite_only = bool(h.get("invite_only"))
        description = (
            f"{title} - an {'online' if online else 'in-person'} hackathon hosted by {org} on Devpost."
            + (f" Themes: {', '.join(themes)}." if themes else "")
            + (f" {prize}." if prize else "")
            + (f" Submission period: {h['submission_period_dates']}." if h.get("submission_period_dates") else "")
            + (f" {h['registrations_count']:,} participants registered." if h.get("registrations_count") else "")
        )
        countries = ["GLOBAL"] if online else detect_countries(loc)
        theme_tags = [re.sub(r"[^a-z0-9]+", "-", t.lower()).strip("-") for t in themes]
        return build_opportunity(
            source=self.key,
            type=OppType.hackathon,
            title=title,
            org=org,
            org_logo=logo,
            url=url,
            fetched_at=raw.fetched_at,
            description=description,
            location=loc or None,
            is_remote=online,
            countries=countries,
            compensation=prize,
            tags=uniq(extract_tags(title, " ".join(themes)) + theme_tags),
            deadline=end,
            deadline_source=DeadlineSource.explicit,
            starts_at=start,
            ends_at=end,
            eligibility="Invite only" if invite_only else None,
        )
