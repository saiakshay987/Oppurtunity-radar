"""Lever postings: GET https://api.lever.co/v0/postings/{company}?mode=json

Response: a JSON list of {id, text (title), hostedUrl, applyUrl, createdAt (ms), country, workplaceType
(onsite|hybrid|remote), categories: {commitment, location, team, department, allLocations},
descriptionPlain, lists: [{text, content}], additionalPlain, salaryRange?: {currency, interval, min, max}}.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any

from ..schemas import DeadlineSource, OppType, Opportunity
from .extract import (
    build_opportunity,
    detect_countries,
    detect_remote,
    extract_tags,
    find_compensation,
    find_contacts,
    find_deadline,
    html_to_text,
    parse_dt,
)
from .jobs_common import ATSCollector, Company, JobFields, is_internship

_CURRENCY = {"USD": "$", "EUR": "€", "GBP": "£", "INR": "₹", "CAD": "CA$", "AUD": "A$", "SGD": "S$"}
_INTERVAL = {"per-year-salary": "/year", "per-month-salary": "/month", "per-hour-wage": "/hour", "per-week-salary": "/week"}


def _salary(job: dict[str, Any]) -> str | None:
    s = job.get("salaryRange")
    if not isinstance(s, dict) or s.get("min") is None:
        return None
    cur = _CURRENCY.get(str(s.get("currency", "")).upper(), str(s.get("currency", "")) + " ")
    lo, hi = s.get("min"), s.get("max")
    span = f"{cur}{lo:,.0f}" + (f" - {cur}{hi:,.0f}" if hi and hi != lo else "")
    return span + _INTERVAL.get(str(s.get("interval", "")), "")


def _description(job: dict[str, Any]) -> str:
    parts = [job.get("descriptionPlain") or html_to_text(job.get("description"), max_len=None)]
    for lst in job.get("lists") or []:
        parts.append(f"{lst.get('text', '')}\n{html_to_text(lst.get('content'), max_len=None)}")
    parts.append(job.get("additionalPlain") or html_to_text(job.get("additional"), max_len=None))
    return html_to_text("\n\n".join(p for p in parts if p).strip())


class LeverCollector(ATSCollector):
    key = "lever"
    name = "Lever boards"
    board = "lever"

    def extract_jobs(self, payload: Any) -> list[dict[str, Any]]:
        return payload if isinstance(payload, list) else []

    def job_fields(self, job: dict[str, Any]) -> JobFields:
        cat = job.get("categories") or {}
        locs = cat.get("allLocations") or [cat.get("location") or ""]
        loc = " | ".join(x for x in locs if x)
        remote = job.get("workplaceType") == "remote" or detect_remote(loc)
        return JobFields(
            title=job.get("text") or "",
            location=loc,
            is_remote=bool(remote),
            department=" ".join(x for x in (cat.get("department"), cat.get("team")) if x),
            employment_type=cat.get("commitment"),
        )

    def to_opportunity(self, company: Company, job: dict[str, Any], fetched_at: datetime) -> Opportunity | None:
        title, url = (job.get("text") or "").strip(), job.get("hostedUrl") or job.get("applyUrl")
        if not title or not url:
            return None
        f = self.job_fields(job)
        description = _description(job)
        internship = is_internship(title, description, f.employment_type)
        countries = detect_countries(f.location)
        if not countries and job.get("country"):
            countries = [str(job["country"]).upper()]
        deadline = find_deadline(description, fetched_at)
        return build_opportunity(
            source=self.key,
            type=OppType.internship if internship else OppType.job,
            title=title,
            org=company.name,
            org_logo=company.logo,
            url=url,
            fetched_at=fetched_at,
            description=description,
            contact=find_contacts(description, exclude_urls=[url, job.get("applyUrl") or ""]),
            location=f.location or None,
            is_remote=f.is_remote,
            countries=countries,
            compensation=_salary(job) or find_compensation(description),
            tags=extract_tags(title, description),
            posted_at=parse_dt(job.get("createdAt")),
            deadline=deadline,
            deadline_source=DeadlineSource.inferred,
        )
