"""Greenhouse job boards: GET https://boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true

Response: {"jobs": [{id, title, absolute_url, location: {name}, first_published, updated_at,
content (HTML-ESCAPED html), departments, offices, metadata, application_deadline, company_name}], "meta": {...}}
"""
from __future__ import annotations

import html
from datetime import datetime
from typing import Any

from ..schemas import OppType, Opportunity, DeadlineSource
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


def _metadata_values(job: dict[str, Any]) -> list[str]:
    out: list[str] = []
    for m in job.get("metadata") or []:
        v = m.get("value") if isinstance(m, dict) else None
        if isinstance(v, list):
            out += [str(x) for x in v]
        elif v:
            out.append(str(v))
    return out


class GreenhouseCollector(ATSCollector):
    key = "greenhouse"
    name = "Greenhouse boards"
    board = "greenhouse"

    def extract_jobs(self, payload: Any) -> list[dict[str, Any]]:
        return list(payload.get("jobs") or []) if isinstance(payload, dict) else []

    def job_fields(self, job: dict[str, Any]) -> JobFields:
        loc = (job.get("location") or {}).get("name") or ""
        meta = " ".join(_metadata_values(job))
        dept = ", ".join(d.get("name", "") for d in job.get("departments") or [])
        remote = detect_remote(loc, meta)
        return JobFields(title=job.get("title") or "", location=loc, is_remote=remote, department=dept)

    def to_opportunity(self, company: Company, job: dict[str, Any], fetched_at: datetime) -> Opportunity | None:
        title, url = (job.get("title") or "").strip(), job.get("absolute_url")
        if not title or not url:
            return None
        f = self.job_fields(job)
        description = html_to_text(html.unescape(job.get("content") or ""))
        internship = is_internship(title, description)
        offices = " | ".join(o.get("name", "") for o in job.get("offices") or [])
        countries = detect_countries(f.location, offices)
        remote = f.is_remote
        deadline = parse_dt(job.get("application_deadline"))
        dsrc = DeadlineSource.explicit
        if deadline is None:
            deadline = find_deadline(description, fetched_at)
            dsrc = DeadlineSource.inferred
        return build_opportunity(
            source=self.key,
            type=OppType.internship if internship else OppType.job,
            title=title,
            org=job.get("company_name") or company.name,
            org_logo=company.logo,
            url=url,
            fetched_at=fetched_at,
            description=description,
            contact=find_contacts(description, exclude_urls=[url]),
            location=f.location or None,
            is_remote=remote,
            countries=countries,
            compensation=find_compensation(description),
            tags=extract_tags(title, description),
            posted_at=parse_dt(job.get("first_published")) or parse_dt(job.get("updated_at")),
            deadline=deadline,
            deadline_source=dsrc,
        )
