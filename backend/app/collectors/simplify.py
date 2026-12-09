"""SimplifyJobs internship list on GitHub.

The current repo is `SimplifyJobs/Summer2027-Internships` (branch `dev`); its machine-readable data is
`.github/scripts/listings.json`, a JSON list of {id, source, company_name, title, active, is_visible, terms,
category, locations, url, company_url, date_posted, date_updated (epoch s), degrees, sponsorship}.
The repo is renamed every year, so we try the next season's repo first and fall back to older ones.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

from ..schemas import OppType, Opportunity
from .base import Collector, PoliteClient, RawItem
from .extract import build_opportunity, detect_countries, detect_remote, extract_tags, parse_dt, uniq

RAW_URL = "https://raw.githubusercontent.com/SimplifyJobs/{repo}/dev/.github/scripts/listings.json"
SKIP_CATEGORIES = {"Hardware"}  # this app targets software / ML / data / product roles
_CATEGORY_TAGS = {
    "AI/ML/Data": ["machine-learning", "data-science"],
    "Data Science, AI & Machine Learning": ["machine-learning", "data-science"],
    "Software": ["software-engineering"],
    "Software Engineering": ["software-engineering"],
    "Product": ["product-management"],
    "Product Management": ["product-management"],
    "Quant": ["quant"],
    "Quantitative Finance": ["quant"],
}
_SEASON_START_MONTH = {"spring": 1, "summer": 5, "fall": 8, "winter": 12}  # a term that has already started is no longer applicable
_TERM_RE = re.compile(r"(spring|summer|fall|winter)\s+(\d{4})", re.I)


def repo_candidates(now: datetime | None = None) -> list[str]:
    y = (now or datetime.now(timezone.utc)).year
    return [f"Summer{y + 1}-Internships", f"Summer{y}-Internships", f"Summer{y + 2}-Internships", f"Summer{y - 1}-Internships"]


def term_is_past(term: str, now: datetime) -> bool:
    """A term whose season already started is stale: "Summer 2026" / "Fall 2026" are past in December 2026,
    "Winter 2026", "Spring 2027" and "N/A" are not."""
    m = _TERM_RE.fullmatch(term.strip())
    if not m:
        return False
    season, year = m.group(1).lower(), int(m.group(2))
    return (year, _SEASON_START_MONTH[season]) < (now.year, now.month)


class SimplifyCollector(Collector):
    key = "simplify"
    name = "SimplifyJobs internships"
    type = OppType.internship

    def _utcnow(self) -> datetime:  # overridable clock (tests pin it)
        return datetime.now(timezone.utc)

    def keep(self, row: dict[str, Any], now: datetime) -> bool:
        if not row.get("active") or not row.get("is_visible", True):
            return False
        if row.get("category") in SKIP_CATEGORIES or not row.get("url") or not row.get("title"):
            return False
        terms = [t for t in row.get("terms") or [] if t]
        return not (terms and all(term_is_past(t, now) for t in terms))

    async def fetch(self, client: PoliteClient) -> list[RawItem]:
        now = self._utcnow()
        last: Exception | None = None
        for repo in repo_candidates(now):
            try:
                rows = await client.get_json(RAW_URL.format(repo=repo))
            except Exception as e:  # noqa: BLE001 - try the previous season's repo
                last = e
                continue
            if isinstance(rows, list) and rows:
                return [RawItem(source=self.key, data=r, url=r.get("url")) for r in rows if self.keep(r, now)]
        raise RuntimeError(f"no Simplify listings.json reachable ({last})")

    def normalize(self, raw: RawItem) -> Opportunity | None:
        r = raw.data
        title, url, company = (r.get("title") or "").strip(), r.get("url"), (r.get("company_name") or "").strip()
        if not (title and url and company):
            return None
        locs = [str(x) for x in r.get("locations") or []]
        shown = "; ".join(locs[:3]) + (f" +{len(locs) - 3} more" if len(locs) > 3 else "")
        terms = [t for t in r.get("terms") or [] if t and t != "N/A"]
        category = r.get("category") or ""
        degrees = [d for d in r.get("degrees") or []]
        sponsorship = r.get("sponsorship") or "Other"
        eligibility_bits = [", ".join(degrees)] if degrees else []
        if sponsorship != "Other":
            eligibility_bits.append(sponsorship)
        remote = any(detect_remote(x) for x in locs)
        description = (
            f"{company} internship: {title}."
            + (f" Term: {', '.join(terms)}." if terms else "")
            + (f" Category: {category}." if category else "")
            + (f" Locations: {'; '.join(locs)}." if locs else "")
            + (f" Degrees: {', '.join(degrees)}." if degrees else "")
        )
        return build_opportunity(
            source=self.key,
            type=OppType.internship,
            title=title,
            org=company,
            url=url,
            fetched_at=raw.fetched_at,
            description=description,
            location=shown or None,
            is_remote=remote,
            countries=detect_countries(*locs),
            tags=uniq(_CATEGORY_TAGS.get(category, []) + extract_tags(title, company)),
            posted_at=parse_dt(r.get("date_posted")),
            eligibility=" · ".join(eligibility_bits) or None,
        )
