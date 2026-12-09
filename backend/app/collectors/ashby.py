"""Ashby job boards: GET https://api.ashbyhq.com/posting-api/job-board/{org}?includeCompensation=true

Response: {"apiVersion", "jobs": [{id, title, department, team, employmentType (FullTime|PartTime|Intern|Contract|
Temporary), location, secondaryLocations: [{location, address}], isRemote, workplaceType, address.postalAddress,
publishedAt, jobUrl, applyUrl, descriptionHtml, descriptionPlain, compensation: {compensationTierSummary, ...}}]}.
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
    find_contacts,
    find_deadline,
    html_to_text,
    parse_dt,
)
from .jobs_common import ATSCollector, Company, JobFields, is_internship


def _locations(job: dict[str, Any]) -> str:
    locs = [job.get("location") or ""]
    for s in job.get("secondaryLocations") or []:
        if isinstance(s, dict) and s.get("location"):
            locs.append(s["location"])
    country = ((job.get("address") or {}).get("postalAddress") or {}).get("addressCountry")
    if country:
        locs.append(str(country))
    return " | ".join(dict.fromkeys(x for x in locs if x))


def _compensation(job: dict[str, Any]) -> str | None:
    c = job.get("compensation")
    if not isinstance(c, dict):
        return None
    summary = c.get("scrapeableCompensationSalarySummary") or c.get("compensationTierSummary")
    return str(summary).replace("•", "·").strip() if summary else None


class AshbyCollector(ATSCollector):
    key = "ashby"
    name = "Ashby boards"
    board = "ashby"

    def extract_jobs(self, payload: Any) -> list[dict[str, Any]]:
        jobs = payload.get("jobs") if isinstance(payload, dict) else None
        return [j for j in jobs or [] if j.get("isListed", True)]

    def job_fields(self, job: dict[str, Any]) -> JobFields:
        loc = _locations(job)
        # NB: Ashby's `isRemote` is true for Hybrid postings too, so `workplaceType` is the field to trust.
        wp = str(job.get("workplaceType") or "").lower()
        if wp == "remote":
            remote = True
        elif wp in ("hybrid", "onsite", "on-site"):
            remote = detect_remote(loc)
        else:
            remote = bool(job.get("isRemote")) or detect_remote(loc)
        return JobFields(
            title=(job.get("title") or "").strip(),
            location=loc,
            is_remote=remote,
            department=" ".join(x for x in (job.get("department"), job.get("team")) if x),
            employment_type=job.get("employmentType"),
        )

    def to_opportunity(self, company: Company, job: dict[str, Any], fetched_at: datetime) -> Opportunity | None:
        title, url = (job.get("title") or "").strip(), job.get("jobUrl") or job.get("applyUrl")
        if not title or not url:
            return None
        f = self.job_fields(job)
        description = html_to_text(job.get("descriptionPlain") or job.get("descriptionHtml"))
        internship = is_internship(title, description, f.employment_type)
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
            location=(job.get("location") or f.location) or None,
            is_remote=f.is_remote,
            countries=detect_countries(f.location),
            compensation=_compensation(job),
            tags=extract_tags(title, description),
            posted_at=parse_dt(job.get("publishedAt")),
            deadline=find_deadline(description, fetched_at),
            deadline_source=DeadlineSource.inferred,
        )
