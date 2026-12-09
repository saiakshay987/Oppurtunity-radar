"""Unstop public opportunity search JSON (hackathons + internships).

GET https://unstop.com/api/public/opportunity/search-result?opportunity={hackathons|internships}&oppstatus=open
    &per_page=50&page=N      -> {"data": {"current_page", "last_page", "total", "next_page_url", "data": [items]}}

robots.txt: `Disallow: /api/*` but `Allow: /api/public/*` - we only ever call /api/public/ (checked with the
wildcard-aware robots parser on every run). Items carry title, public_url/seo_url, organisation{name, logoUrl},
details (HTML), regnRequirements{start_regn_dt, end_regn_dt, min/max_team_size}, prizes[], jobDetail{min_salary,
max_salary, pay_in, type: wfh|hybrid|in_office}, locations[], address_with_country_logo, filters[] (eligibility),
required_skills[], workfunction[].
"""
from __future__ import annotations

import re
from typing import Any

from ..schemas import DeadlineSource, OppType, Opportunity
from .base import Collector, PoliteClient, RawItem
from .extract import (
    build_opportunity,
    detect_countries,
    detect_remote,
    extract_tags,
    find_contacts,
    html_to_text,
    parse_dt,
    uniq,
)
from .jobs_common import looks_technical

API = "https://unstop.com/api/public/opportunity/search-result"
PER_PAGE = 50
MAX_PAGES = {"hackathons": 6, "internships": 6}
_CURRENCY = {"INR": "₹", "USD": "$", "EUR": "€", "GBP": "£"}
_FA_CURRENCY = {"fa-rupee": "₹", "fa-dollar": "$", "fa-euro": "€", "fa-gbp": "£"}


def _money(amount: float | int, code: str | None, fa: str | None = None) -> str:
    sym = _CURRENCY.get((code or "").upper()) or _FA_CURRENCY.get(fa or "") or ((code + " ") if code else "₹")
    return f"{sym}{amount:,.0f}"


def _prize_text(prizes: list[dict[str, Any]]) -> str | None:
    cash = [p for p in prizes if isinstance(p.get("cash"), (int, float)) and p["cash"] > 0]
    if not cash:
        return None
    pool = next((p for p in cash if str(p.get("rank", "")).lower() == "prize pool"), None)
    total = pool["cash"] if pool else sum(p["cash"] for p in cash)
    p0 = pool or cash[0]
    return f"{_money(total, p0.get('currencyCode'), p0.get('currency'))} prize pool"


def _salary_text(jd: dict[str, Any] | None) -> str | None:
    if not jd or jd.get("not_disclosed") or not jd.get("show_salary") or jd.get("paid_unpaid") == "unpaid":
        return None
    lo, hi = jd.get("min_salary"), jd.get("max_salary")
    if not lo and not hi:
        return None
    per = {"monthly": "/month", "yearly": "/year", "weekly": "/week", "hourly": "/hour"}.get(jd.get("pay_in") or "", "")
    cur = jd.get("currency")
    text = _money(lo or hi, None, cur)
    if hi and lo and hi != lo:
        text += f" - {_money(hi, None, cur)}"
    return text + per


def _is_tech(item: dict[str, Any]) -> bool:
    """Title-first: Unstop internships are mostly sales / marketing / content, so only keep technical-looking ones.
    Required skills and work functions act as a tie-break hint (like a department)."""
    hint = " ".join(
        [s.get("skill_name") or s.get("skill") or "" for s in item.get("required_skills") or []]
        + [w.get("name") or "" for w in item.get("workfunction") or []]
    )
    return looks_technical(item.get("title") or "", hint)


class UnstopCollector(Collector):
    key = "unstop"
    name = "Unstop"
    type = "mixed"

    async def fetch(self, client: PoliteClient) -> list[RawItem]:
        probe = f"{API}?opportunity=hackathons"
        if not await client.allowed(probe):
            raise RuntimeError("robots.txt disallows /api/public/ on unstop.com")
        out: list[RawItem] = []
        errors: list[str] = []
        seen_ids: set[Any] = set()
        for kind in ("hackathons", "internships"):
            try:
                for page in range(1, MAX_PAGES[kind] + 1):
                    data = (await client.get_json(
                        API, params={"opportunity": kind, "oppstatus": "open", "per_page": PER_PAGE, "page": page}
                    )).get("data") or {}
                    for it in data.get("data") or []:
                        if it.get("id") in seen_ids or (kind == "internships" and not _is_tech(it)):
                            continue  # listings shift between pages while we crawl, so the same id can repeat
                        seen_ids.add(it.get("id"))
                        out.append(RawItem(source=self.key, data={**it, "_kind": kind}, url=it.get("seo_url")))
                    if not data.get("next_page_url"):
                        break
            except Exception as e:  # noqa: BLE001 - keep what the other feed gave us
                errors.append(f"{kind}: {type(e).__name__}: {e}")
        if not out and errors:
            raise RuntimeError("; ".join(errors))
        return out

    def normalize(self, raw: RawItem) -> Opportunity | None:
        it = raw.data
        kind = it.get("_kind")
        title = (it.get("title") or "").strip()
        url = it.get("seo_url") or (f"https://unstop.com/{it['public_url']}" if it.get("public_url") else None)
        if not title or not url or it.get("status") not in (None, "LIVE"):
            return None
        org = it.get("organisation") or {}
        regn = it.get("regnRequirements") or {}
        deadline = parse_dt(regn.get("end_regn_dt")) or parse_dt(it.get("end_date"))
        description = html_to_text(it.get("details"))
        skills = [s.get("skill_name") or s.get("skill") or "" for s in it.get("required_skills") or []]
        funcs = [w.get("name") or "" for w in it.get("workfunction") or []]
        eligible = [f.get("name", "") for f in it.get("filters") or [] if f.get("type") == "eligible"][:5]
        addr = it.get("address_with_country_logo") or {}
        locs = it.get("locations") or []
        jd = it.get("jobDetail") or {}
        is_hack = kind == "hackathons" or it.get("type") == "hackathons"

        if is_hack:
            region = it.get("region")
            remote = region == "online"
            place = ", ".join(x for x in (addr.get("city"), addr.get("state")) if x)
            location = "Online" if remote else (place or None)
            if region == "hybrid" and place:
                location = f"{place} (hybrid)"
            iso = ((addr.get("country") or {}).get("iso") if isinstance(addr.get("country"), dict) else None) or ""
            tmin, tmax = regn.get("min_team_size"), regn.get("max_team_size")
            team = f"Team of {tmin}-{tmax}" if tmax and tmax > 1 and tmin != tmax else (f"Team of {tmax}" if tmax and tmax > 1 else None)
            eligibility = " · ".join(x for x in [", ".join(eligible), team] if x) or None
            compensation = _prize_text(it.get("prizes") or [])
            typ = OppType.hackathon
        else:
            jtype = jd.get("type")
            remote = jtype == "wfh" or detect_remote(title)
            cities = uniq(", ".join(x for x in (l.get("city"), l.get("state")) if x) for l in locs)
            location = "Work from home" if remote and not cities else (", ".join(cities[:3]) or None)
            iso = next((str(l.get("country")) for l in locs if l.get("country")), "")
            eligibility = ", ".join(eligible) or None
            compensation = _salary_text(jd)
            typ = OppType.internship

        countries = [iso.upper()] if len(iso) == 2 else detect_countries(location, iso)
        if not countries:
            countries = ["IN"]  # Unstop is an India-centric platform; unspecified eligibility means Indian students
        return build_opportunity(
            source=self.key,
            type=typ,
            title=title,
            org=org.get("name") or "Unstop",
            org_logo=org.get("logoUrl") or it.get("logoUrl2"),
            url=url,
            fetched_at=raw.fetched_at,
            description=description,
            contact=find_contacts(description, exclude_urls=[url]),
            location=location,
            is_remote=bool(remote),
            countries=countries,
            compensation=compensation,
            tags=uniq(extract_tags(title, " ".join(skills), " ".join(funcs), description)),
            posted_at=parse_dt(it.get("approved_date")) or parse_dt(it.get("updated_at")),
            deadline=deadline,
            deadline_source=DeadlineSource.explicit,
            eligibility=eligibility,
        )
