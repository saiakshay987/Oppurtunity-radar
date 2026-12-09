"""MLH (Major League Hacking) current-season hackathons — HTML parse.

GET https://www.mlh.com/seasons/{year}/events (mlh.io redirects here). robots.txt allows `/` (only /account, /auth,
... are disallowed). Each event is an `<a itemtype="https://schema.org/Event">` card with microdata:
meta url/startDate/endDate/image/eventAttendanceMode, location/addressLocality/addressRegion/addressCountry,
an <h4> name, and badge spans (title="In-Person" | "Digital" | "Hybrid" | topic badges such as "AI", "Hardware").
The season is the calendar year of the hackathon season that is currently running (2027 season runs from ~Aug 2026).
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from selectolax.lexbor import LexborHTMLParser

from ..schemas import DeadlineSource, OppType, Opportunity
from .base import Collector, PoliteClient, RawItem
from .extract import build_opportunity, detect_countries, extract_tags, parse_dt, uniq

SEASON_URL = "https://www.mlh.com/seasons/{year}/events"
_FORMAT_BADGES = {"in-person": "In-Person", "digital": "Digital", "hybrid": "Hybrid"}


def parse_events(html: str) -> list[dict[str, Any]]:
    """Parse season-page HTML into plain dicts (one per event card)."""
    tree = LexborHTMLParser(html)
    events: list[dict[str, Any]] = []
    for card in tree.css('a[itemtype="https://schema.org/Event"]'):
        def meta(prop: str) -> str | None:
            n = card.css_first(f'meta[itemprop="{prop}"]')
            return (n.attributes.get("content") or None) if n is not None else None

        h4 = card.css_first("h4")
        name = h4.text(strip=True) if h4 is not None else None
        badges = [s.attributes.get("title") for s in card.css("span[title]") if s.attributes.get("title")]
        loc = card.css_first('[itemprop="location"] [itemprop="name"]') or card.css_first('[itemprop="location"]')
        events.append(
            {
                "name": name,
                "href": card.attributes.get("href"),
                "url": meta("url"),
                "image": meta("image"),
                "start": meta("startDate"),
                "end": meta("endDate"),
                "attendance": meta("eventAttendanceMode"),
                "free": meta("isAccessibleForFree"),
                "location": loc.text(strip=True) if loc is not None else None,
                "city": meta("addressLocality"),
                "region": meta("addressRegion"),
                "country": meta("addressCountry"),
                "badges": badges,
            }
        )
    return events


class MLHCollector(Collector):
    key = "mlh"
    name = "MLH hackathon season"
    type = OppType.hackathon

    def _utcnow(self) -> datetime:  # overridable clock (tests pin it)
        return datetime.now(timezone.utc)

    async def fetch(self, client: PoliteClient) -> list[RawItem]:
        now = self._utcnow()
        # the season named N starts in the autumn of N-1, so in Aug-Dec the current season is N+1
        years = [now.year + 1, now.year] if now.month >= 8 else [now.year, now.year + 1]
        out: list[RawItem] = []
        errors: list[str] = []
        for y in years:
            url = SEASON_URL.format(year=y)
            try:
                if not await client.allowed(url):
                    errors.append(f"robots.txt disallows {url}")
                    continue
                html = await client.get_text(url)
            except Exception as e:  # noqa: BLE001
                errors.append(f"{type(e).__name__}: {e}")
                continue
            for ev in parse_events(html):
                end = parse_dt(ev.get("end")) or parse_dt(ev.get("start"))
                if ev.get("name") and end and end >= now:
                    out.append(RawItem(source=self.key, data={**ev, "season": y}, url=ev.get("url")))
        if not out and errors:
            raise RuntimeError("; ".join(errors))
        # the same event can appear on two season pages
        seen: set[str] = set()
        uniq_items = []
        for r in out:
            k = r.data.get("url") or r.data.get("name")
            if k not in seen:
                seen.add(k)
                uniq_items.append(r)
        return uniq_items

    def normalize(self, raw: RawItem) -> Opportunity | None:
        e = raw.data
        name, url = e.get("name"), e.get("url") or e.get("href")
        if not name or not url:
            return None
        badges = e.get("badges") or []
        fmt = next((_FORMAT_BADGES[b.lower()] for b in badges if b.lower() in _FORMAT_BADGES), None)
        digital = fmt == "Digital" or "Online" in (e.get("attendance") or "")
        start, end = parse_dt(e.get("start")), parse_dt(e.get("end"))
        place = e.get("location") or ", ".join(x for x in (e.get("city"), e.get("region"), e.get("country")) if x)
        location = "Online (worldwide)" if digital else (place or None)
        topics = [b for b in badges if b.lower() not in _FORMAT_BADGES]
        country_iso = (e.get("country") or "").upper()
        countries = ["GLOBAL"] if digital else uniq([country_iso] if len(country_iso) == 2 else detect_countries(place))
        description = (
            f"{name} is an MLH-sanctioned {fmt.lower() if fmt else ''} student hackathon"
            f" (MLH {e.get('season')} season)."
            + (f" Location: {place}." if place and not digital else "")
            + (f" Topics: {', '.join(topics)}." if topics else "")
            + (" Free to attend." if e.get("free") == "true" else "")
        ).replace("  ", " ")
        return build_opportunity(
            source=self.key,
            type=OppType.hackathon,
            title=name,
            org="Major League Hacking",
            org_logo=e.get("image"),
            url=url,
            fetched_at=raw.fetched_at,
            description=description,
            location=location,
            is_remote=digital,
            countries=countries,
            tags=uniq(extract_tags(name, " ".join(topics)) + ["hackathon"] + [t.lower().replace(" ", "-") for t in topics]),
            # MLH publishes no registration deadline: registering before the event starts is the practical cut-off
            deadline=start,
            deadline_source=DeadlineSource.inferred,
            starts_at=start,
            ends_at=end,
            eligibility="Students" + (" · high school" if "High School" in badges else ""),
        )
