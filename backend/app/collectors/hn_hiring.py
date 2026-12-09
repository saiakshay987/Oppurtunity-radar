"""Latest "Ask HN: Who is hiring?" thread via the Algolia HN API.

1. GET https://hn.algolia.com/api/v1/search_by_date?query="Ask HN: Who is hiring"&tags=story,author_whoishiring
   -> newest story whose title starts with "Ask HN: Who is hiring?"
2. GET https://hn.algolia.com/api/v1/items/{story_id} -> nested tree; top-level `children` are the job posts.

Posts conventionally start with a header line `Company | Role | Location | REMOTE | ...`. We keep posts that mention
REMOTE or INTERN, take the org from the text before the first "|", and pull emails / URLs out of the body.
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
    extract_links,
    extract_tags,
    find_compensation,
    find_contacts,
    find_deadline,
    html_to_text,
    parse_dt,
)
from .jobs_common import is_internship

SEARCH_URL = "https://hn.algolia.com/api/v1/search_by_date"
ITEM_URL = "https://hn.algolia.com/api/v1/items/{id}"
HN_ITEM = "https://news.ycombinator.com/item?id={id}"

_WANTED = re.compile(r"\bremote(?:ly)?\b|\binterns?\b|\binternships?\b", re.I)
_ROLE = re.compile(
    r"engineer|developer|designer|scientist|researcher|manager|analyst|intern|architect|sre|devops|founder|lead|head of|cto|"
    r"programmer|consultant|specialist|recruiter|writer|marketer|support|sales|operations|qa\b|multiple roles|several roles|"
    r"hiring|roles?\b|positions?\b",
    re.I,
)
_EMPLOYMENT = re.compile(r"full[- ]?time|part[- ]?time|contract(?:or)?|freelance|intern(?:ship)?|visa|h-?1b|equity|salary|\$\s?\d|€\s?\d|£\s?\d|₹", re.I)
_LOC_HINT = re.compile(r"remote|on-?site|hybrid|onsite|worldwide|anywhere|\b[A-Z][a-z]+,\s*[A-Z]{2}\b", re.I)
_JOBISH = re.compile(
    r"careers?|jobs?|apply|hiring|join|lever\.co|greenhouse\.io|ashbyhq\.com|workable\.com|recruitee|teamtailor|breezy\.hr|"
    r"smartrecruiters|notion\.site|work-?with-?us",
    re.I,
)
_SKIP_HOSTS = ("news.ycombinator.com", "ycombinator.com/companies")


def _first_line(text_html: str) -> str:
    plain = html_to_text(text_html, max_len=None)
    return plain.split("\n", 1)[0].strip()


def _org_from_header(header: str) -> str | None:
    if "|" in header:
        org = header.split("|", 1)[0].strip()
    else:
        org = re.split(r"\s[-–—]\s|\s\(|:\s", header, maxsplit=1)[0].strip()
    org = re.sub(r"\s+", " ", org).strip(" *_-")
    return org if 1 < len(org) <= 60 else None


class HNHiringCollector(Collector):
    key = "hn_hiring"
    name = "HN: Who is hiring?"
    type = "mixed"

    async def fetch(self, client: PoliteClient) -> list[RawItem]:
        found = await client.get_json(
            SEARCH_URL,
            params={"query": '"Ask HN: Who is hiring"', "tags": "story,author_whoishiring", "hitsPerPage": 10},
        )
        story = next(
            (h for h in found.get("hits", []) if re.match(r"Ask HN: Who is hiring\?", h.get("title") or "", re.I)),
            None,
        )
        if story is None:
            raise RuntimeError("no 'Ask HN: Who is hiring?' story found")
        tree = await client.get_json(ITEM_URL.format(id=story["objectID"]))
        meta = {"id": str(story["objectID"]), "title": story.get("title")}
        out: list[RawItem] = []
        for c in tree.get("children") or []:
            text = c.get("text")
            if not text or not _WANTED.search(text):
                continue
            slim = {k: v for k, v in c.items() if k != "children"}
            out.append(RawItem(source=self.key, data={"comment": slim, "story": meta}, url=HN_ITEM.format(id=c.get("id"))))
        return out

    def normalize(self, raw: RawItem) -> Opportunity | None:
        c = raw.data["comment"]
        html_text = c.get("text") or ""
        header = _first_line(html_text)
        org = _org_from_header(header)
        if not org:
            return None
        body = html_to_text(html_text)
        parts = [p.strip() for p in header.split("|")[1:] if p.strip()] if "|" in header else []
        role_parts = [p for p in parts if _ROLE.search(p) and not _LOC_HINT.fullmatch(p) and len(p) <= 90]
        loc_parts = [p for p in parts if _LOC_HINT.search(p) and p not in role_parts and len(p) <= 80]
        title = " / ".join(role_parts[:2])
        if not title:  # no role-looking part: use the first part that is neither a location nor employment terms
            other = [p for p in parts if not _LOC_HINT.search(p) and not _EMPLOYMENT.search(p) and len(p) <= 90]
            title = other[0] if other else f"{org} is hiring"
        permalink = HN_ITEM.format(id=c.get("id"))
        links = [u for u in extract_links(html_text) if not any(h in u for h in _SKIP_HOSTS)]
        apply_url = next((u for u in links if _JOBISH.search(u)), None) or permalink
        contact = find_contacts(body, extra_urls=links, exclude_urls=[apply_url])
        remote = detect_remote(header) or detect_remote(body[:500])
        internship = is_internship(title, body[:600]) or bool(re.search(r"\binterns?(?:hips?)?\b", header, re.I))
        compensation = next((p for p in parts if re.search(r"[$€£₹]\s?\d", p)), None) or find_compensation(body)
        location = ", ".join(loc_parts[:2]) or ("Remote" if remote else None)
        return build_opportunity(
            source=self.key,
            type=OppType.internship if internship else OppType.job,
            title=title,
            org=org,
            url=apply_url,
            fetched_at=raw.fetched_at,
            description=body,
            contact=contact,
            location=location,
            is_remote=remote,
            countries=detect_countries(location, header),
            compensation=compensation[:80] if compensation else None,
            tags=extract_tags(header, body),
            posted_at=parse_dt(c.get("created_at")),
            deadline=find_deadline(body, raw.fetched_at),
            deadline_source=DeadlineSource.inferred,
        )
