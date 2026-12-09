"""Devfolio hackathons (public JSON, no auth needed).

GET https://api.devfolio.co/api/hackathons?filter={application_open|upcoming|live|...}&page=N
    -> {"result": [hackathon], "count": N, "pages": P}
(the API's 422 message lists the valid filters). Item fields used: name, slug, tagline, desc (markdown), is_online,
city/state/country/location, starts_at/ends_at, team_min/team_size, themes[{name}], is_university_hackathon,
hackathon_setting{subdomain, site, linkedin, twitter, contact_email, reg_starts_at, reg_ends_at, external_apply_url, logo}.
Apply link: external_apply_url or https://{subdomain}.devfolio.co/ . robots.txt: no restrictions.
"""
from __future__ import annotations

import re
from typing import Any

from ..schemas import Contact, DeadlineSource, OppType, Opportunity
from .base import Collector, PoliteClient, RawItem
from .extract import build_opportunity, detect_countries, extract_tags, find_compensation, html_to_text, parse_dt, uniq

API = "https://api.devfolio.co/api/hackathons"
FILTERS = ("application_open", "upcoming")  # "live" hackathons are already running; registration is over
MAX_PAGES = 10
_ORGANISER = re.compile(
    r"(?:organi[sz]ed|hosted|presented|powered|conducted)\s+(?:jointly\s+)?by\s+\**\s*([A-Z][\w&.\-' ]{2,60}?)\**(?:[,.\n]|\s+(?:and|in|at|with|on|for)\b)"
)


class DevfolioCollector(Collector):
    key = "devfolio"
    name = "Devfolio"
    type = OppType.hackathon

    async def fetch(self, client: PoliteClient) -> list[RawItem]:
        out: list[RawItem] = []
        seen: set[str] = set()
        for flt in FILTERS:
            for page in range(1, MAX_PAGES + 1):
                data = await client.get_json(API, params={"filter": flt, "page": page, "limit": 20})
                for h in data.get("result") or []:
                    if h.get("uuid") not in seen and not h.get("private"):
                        seen.add(h.get("uuid"))
                        out.append(RawItem(source=self.key, data={**h, "_filter": flt}, url=None))
                if page >= int(data.get("pages") or 1):
                    break
        return out

    def normalize(self, raw: RawItem) -> Opportunity | None:
        h: dict[str, Any] = raw.data
        s = h.get("hackathon_setting") or {}
        name = (h.get("name") or "").strip()
        sub = s.get("subdomain") or h.get("slug")
        url = s.get("external_apply_url") or (f"https://{sub}.devfolio.co/" if sub else None)
        if not name or not url:
            return None
        description = html_to_text(h.get("desc"))
        tagline = (h.get("tagline") or "").strip()
        online = bool(h.get("is_online"))
        place = ", ".join(x for x in (h.get("city"), h.get("state"), h.get("country")) if x)
        location = "Online" if online else (place or None)
        countries = detect_countries(h.get("country")) or detect_countries(h.get("location"))
        if online and not countries:
            countries = ["GLOBAL"]
        themes = [t.get("name", "") for t in h.get("themes") or [] if isinstance(t, dict)]
        themes = [t for t in themes if t.lower() != "no restrictions"]
        org_m = _ORGANISER.search(h.get("desc") or "")
        org = org_m.group(1).strip() if org_m else "Devfolio"
        tmin, tmax = h.get("team_min"), h.get("team_size")
        team = f"Team of {tmin}-{tmax}" if tmax and tmin and tmax != tmin else (f"Team of {tmax}" if tmax else None)
        eligibility = " · ".join(x for x in ["University students" if h.get("is_university_hackathon") else None, team] if x) or None
        contact = Contact(
            email=s.get("contact_email") or None,
            website=s.get("site") or None,
            linkedin=s.get("linkedin") or None,
        )
        if not (contact.email or contact.website or contact.linkedin):
            contact = None
        deadline = parse_dt(s.get("reg_ends_at"))
        return build_opportunity(
            source=self.key,
            type=OppType.hackathon,
            title=name,
            org=org,
            org_logo=s.get("logo") or h.get("favicon") or None,
            url=url,
            fetched_at=raw.fetched_at,
            description=f"{tagline}\n\n{description}".strip() if tagline else description,
            contact=contact,
            location=location,
            is_remote=online,
            countries=countries,
            compensation=find_compensation(description),
            tags=uniq(extract_tags(name, tagline, " ".join(themes), description) + [re.sub(r"[^a-z0-9]+", "-", t.lower()).strip("-") for t in themes]),
            posted_at=parse_dt(s.get("reg_starts_at")),
            deadline=deadline,
            deadline_source=DeadlineSource.explicit,
            starts_at=parse_dt(h.get("starts_at")),
            ends_at=parse_dt(h.get("ends_at")),
            eligibility=eligibility,
        )
