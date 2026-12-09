"""Shared logic for job-board collectors (Greenhouse / Lever / Ashby / Simplify / HN).

- `Company` + `load_companies()` read backend/data/companies.yaml
- `is_internship()` implements the "internship vs job" rule from the collector spec
- `keep_job()` is the relevance filter that stops a 20k-posting firehose from drowning the UI
- `ATSCollector` is the common base for the three company-board collectors
"""
from __future__ import annotations

import asyncio
import logging
import re
from dataclasses import asdict, dataclass
from datetime import datetime
from pathlib import Path
from typing import Any, ClassVar, Literal

import yaml

from ..config import STATIC_DATA_DIR
from ..schemas import OppType, Opportunity
from .base import Collector, PoliteClient, RawItem
from .extract import detect_countries, detect_remote

log = logging.getLogger("oppradar.collectors")

COMPANIES_FILE = Path(STATIC_DATA_DIR) / "companies.yaml"

BOARD_URLS: dict[str, str] = {
    "greenhouse": "https://boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true",
    "lever": "https://api.lever.co/v0/postings/{token}?mode=json",
    "ashby": "https://api.ashbyhq.com/posting-api/job-board/{token}?includeCompensation=true",
}


@dataclass(frozen=True)
class Company:
    name: str
    board: str
    token: str
    logo: str | None = None


def load_companies(board: str | None = None, path: Path | None = None) -> list[Company]:
    """Read companies.yaml. Accepts the flat form (`companies: [{name, board, token, logo?}]`) and the
    grouped form (`greenhouse: [{name, token}]`, `lever: [...]`)."""
    p = path or COMPANIES_FILE
    if not p.exists():
        return []
    data = yaml.safe_load(p.read_text(encoding="utf-8")) or {}
    rows: list[dict[str, Any]] = []
    if isinstance(data, dict):
        for r in data.get("companies") or []:
            if isinstance(r, dict):
                rows.append(r)
        for b in BOARD_URLS:
            for r in data.get(b) or []:
                if isinstance(r, dict):
                    rows.append({**r, "board": b})
    out: list[Company] = []
    seen: set[tuple[str, str]] = set()
    for r in rows:
        b, tok = str(r.get("board", "")).lower(), str(r.get("token", "")).strip()
        if b not in BOARD_URLS or not tok or (b, tok) in seen:
            continue
        seen.add((b, tok))
        out.append(Company(name=str(r.get("name") or tok), board=b, token=tok, logo=r.get("logo") or None))
    return [c for c in out if board is None or c.board == board]


# --------------------------------------------------------------------------- internship detection
_INTERN_TITLE = re.compile(r"\b(?:interns?|internships?|trainees?)\b", re.I)
_INTERN_DESC = re.compile(
    r"\b(?:this|the|our|summer|winter|fall|spring|paid|unpaid|remote|[0-9]+[- ]month|[0-9]+[- ]week)\s+(?:internship|intern)\b"
    r"|\bintern(?:ship)?\s+(?:role|position|program(?:me)?|opportunity|job)\b"
    r"|\b(?:we(?:'re| are)\s+(?:hiring|looking\s+for)|looking\s+for)\s+(?:an?\s+|a few\s+)?(?:\w+\s+)?interns?\b",
    re.I,
)


def is_internship(title: str, description: str = "", employment_type: str | None = None) -> bool:
    """Spec rule: internship if the title or description says intern/internship/trainee, else job.

    The title and a structured employment type ("Intern", "Internship") are decisive; in the description only
    unambiguous phrasing counts (so "you will mentor interns" in a senior posting does not flip the type).
    """
    if employment_type and re.search(r"intern|trainee", employment_type, re.I):
        return True
    if _INTERN_TITLE.search(title or ""):
        return True
    head = (description or "")[:1200]
    return bool(_INTERN_DESC.search(head)) and not re.search(r"\b(?:senior|staff|principal|lead|manager|director)\b", title or "", re.I)


# --------------------------------------------------------------------------- relevance filter
_STRONG_TECH = re.compile(
    r"\b(?:engineer\w*|developer\w*|software|sde|swe|programmer|data|machine\s+learning|ml|a\.?i\.?|llm|nlp|research\w*|scientist|"
    r"devops|sre|reliability|security|backend|back-end|frontend|front-end|full[- ]?stack|android|ios|architect|qa|sdet|"
    r"computer\s+vision|generative|python|java\w*|robotics|embedded|firmware|blockchain|web3|cyber\w*)\b",
    re.I,
)
_WEAK_TECH = re.compile(
    r"\b(?:analyst|mobile|platform|infrastructure|cloud|technical|technology|product|design\w*|founding|growth|solutions?|"
    r"forward\s+deployed|applied|automation|analytics?|ux|ui)\b",
    re.I,
)
_NON_TECH = re.compile(
    r"\b(?:sales|account\s+(?:executive|manager)|recruit\w*|talent|legal|counsel|finance|financial|accountant|accounting|payroll|"
    r"marketing|business\s+development|customer\s+success|collections?|people|hr|human\s+resources|office|assistant|"
    r"operations|partnerships?|procurement|compliance|writer|content|support|community|events?|copywriter|lead\s+generation)\b",
    re.I,
)
_TECH_DEPT = re.compile(r"engineer|software|data|machine\s+learning|research|\bai\b|infrastructure|platform|product|design|security|devops", re.I)


def looks_technical(title: str, department: str = "") -> bool:
    """Title-first technical test: a strong keyword wins; weak keywords / a tech department only count when the
    title is not obviously a sales / recruiting / finance / support role."""
    if _STRONG_TECH.search(title) and not (_NON_TECH.search(title) and re.search(r"\b(?:recruit\w*|sales|support|marketing)\b", title, re.I)):
        return True
    if _NON_TECH.search(title):
        return False
    return bool(_WEAK_TECH.search(title) or _TECH_DEPT.search(department))


def keep_job(
    title: str,
    *,
    is_remote: bool,
    countries: list[str],
    department: str = "",
    internship: bool = False,
) -> bool:
    """Relevance filter applied before storing ATS postings.

    - internships: always kept (the volume is small and they are the point of the app)
    - other roles: technical/product titles only, and only if remote, India-based or location-agnostic
      (on-site roles in other countries are not actionable for this user and would swamp the feed)
    """
    if internship:
        return True
    if not looks_technical(title, department):
        return False
    return bool(is_remote or "IN" in countries or "GLOBAL" in countries)


# --------------------------------------------------------------------------- ATS base
@dataclass
class JobFields:
    """The few fields the relevance filter needs, extracted cheaply from a raw posting."""

    title: str
    location: str = ""
    is_remote: bool = False
    department: str = ""
    employment_type: str | None = None


class ATSCollector(Collector):
    """Base for collectors that poll many company job boards listed in companies.yaml."""

    type: ClassVar[OppType | Literal["mixed"]] = "mixed"
    board: ClassVar[str]
    last_errors: dict[str, str]

    def api_url(self, company: Company) -> str:
        return BOARD_URLS[self.board].format(token=company.token)

    def extract_jobs(self, payload: Any) -> list[dict[str, Any]]:
        raise NotImplementedError

    def job_fields(self, job: dict[str, Any]) -> JobFields:
        raise NotImplementedError

    def to_opportunity(self, company: Company, job: dict[str, Any], fetched_at: datetime) -> Opportunity | None:
        raise NotImplementedError

    def accept(self, job: dict[str, Any]) -> bool:
        f = self.job_fields(job)
        countries = detect_countries(f.location)
        remote = f.is_remote or detect_remote(f.location, f.title)
        return keep_job(
            f.title,
            is_remote=remote,
            countries=countries,
            department=f.department,
            internship=is_internship(f.title, "", f.employment_type),
        )

    async def fetch(self, client: PoliteClient) -> list[RawItem]:
        companies = load_companies(self.board)
        self.last_errors = {}

        async def one(c: Company) -> list[RawItem]:
            try:
                payload = await client.get_json(self.api_url(c))
                jobs = self.extract_jobs(payload)
            except Exception as e:  # noqa: BLE001 - one dead board must not sink the others
                self.last_errors[c.token] = f"{type(e).__name__}: {e}"[:200]
                log.warning("%s/%s failed: %s", self.key, c.token, e)
                return []
            return [RawItem(source=self.key, data={"company": asdict(c), "job": j}, url=None) for j in jobs if self.accept(j)]

        results = await asyncio.gather(*(one(c) for c in companies))
        raws = [r for chunk in results for r in chunk]
        if companies and len(self.last_errors) == len(companies):
            raise RuntimeError(f"all {len(companies)} {self.board} boards failed (e.g. {next(iter(self.last_errors.values()))})")
        return raws

    def normalize(self, raw: RawItem) -> Opportunity | None:
        return self.to_opportunity(Company(**raw.data["company"]), raw.data["job"], raw.fetched_at)
