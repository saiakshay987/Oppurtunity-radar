"""Deterministic scoring (pure functions, no DB / network / ML imports).

    score = 0.55 * semantic + 0.25 * keyword/skill overlap + 0.20 * preference fit      (each in 0..1)
    then modifiers:  +5  deadline in 2-14 days
                    -15  "senior" / "5+ years" / "staff" in the title
                    -25  not eligible by country (remote items with an unknown / GLOBAL country list count as eligible)
    clamp to 0..100 (int)

`semantic` is the calibrated embedding / TF-IDF similarity computed by `embedder`; everything else is rules.
`now` is always passed in so results are reproducible.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from rapidfuzz import fuzz

from ..profile.skills import display_name, get_taxonomy

W_SEMANTIC, W_OVERLAP, W_PREF = 0.55, 0.25, 0.20
BONUS_DEADLINE = 5
PENALTY_SENIOR = 15
PENALTY_COUNTRY = 25
MAX_REASONS = 4
NON_LEARNABLE = frozenset({"domain", "soft"})  # taxonomy categories never suggested as missing skills

SENIOR_RE = re.compile(r"\b(?:senior|sr)\b\.?|\bstaff\b|\b(?:[5-9]|\d{2})\s*\+\s*(?:years?|yrs?)\b|\b(?:[5-9]|\d{2})\s*\+?\s*(?:years?|yrs?)\s+(?:of\s+)?experience\b", re.IGNORECASE)

COUNTRY_NAMES = {
    "IN": "India", "US": "the US", "GB": "the UK", "UK": "the UK", "CA": "Canada", "DE": "Germany", "SG": "Singapore",
    "AU": "Australia", "FR": "France", "NL": "the Netherlands", "AE": "the UAE", "JP": "Japan", "GLOBAL": "anywhere",
}


@dataclass
class ProfileView:
    """What scoring needs to know about the user (built from the Profile row by matching.service)."""

    skills: frozenset[str] = frozenset()  # canonical skills + github languages/topics
    roles: tuple[str, ...] = ()
    types: tuple[str, ...] = ()
    countries: tuple[str, ...] = ()
    locations: tuple[str, ...] = ()
    remote_ok: bool = True
    remote_only: bool = False
    keywords: tuple[str, ...] = ()
    exclude_keywords: tuple[str, ...] = ()
    graduation_year: int | None = None
    min_stipend: str | None = None  # extra pref (not in the contract schema yet)
    hackathon_mode: str = "both"  # extra pref: online | offline | both

    @classmethod
    def from_preferences(cls, skills: set[str] | frozenset[str], prefs: dict[str, Any]) -> "ProfileView":
        return cls(
            skills=frozenset(skills),
            roles=tuple(prefs.get("roles") or ()),
            types=tuple(prefs.get("types") or ()),
            countries=tuple(c.upper() for c in prefs.get("countries") or ()),
            locations=tuple(prefs.get("locations") or ()),
            remote_ok=bool(prefs.get("remote_ok", True)),
            remote_only=bool(prefs.get("remote_only", False)),
            keywords=tuple(k.lower() for k in prefs.get("keywords") or ()),
            exclude_keywords=tuple(k.lower() for k in prefs.get("exclude_keywords") or ()),
            graduation_year=prefs.get("graduation_year"),
            min_stipend=prefs.get("min_stipend"),
            hackathon_mode=prefs.get("hackathon_mode") or "both",
        )


@dataclass
class ScoreResult:
    score: int
    raw_score: float  # before clamping / rounding
    semantic: float
    overlap: float
    pref: float
    modifiers: dict[str, int] = field(default_factory=dict)
    matched_skills: list[str] = field(default_factory=list)
    missing_candidates: list[str] = field(default_factory=list)  # opportunity skills the profile lacks
    reasons: list[str] = field(default_factory=list)


# ---------------------------------------------------------------- helpers
def _aware_days(deadline: datetime | None, now: datetime) -> float | None:
    if deadline is None:
        return None
    return (deadline - now).total_seconds() / 86400.0


def _word_in(needle: str, hay: str) -> bool:
    return re.search(r"(?<![\w])" + re.escape(needle) + r"(?![\w])", hay) is not None


def eligible_by_country(opp_countries: list[str], profile: ProfileView) -> bool:
    """True when the user can take part from their country (unknown / GLOBAL count as eligible)."""
    if not profile.countries or not opp_countries:
        return True
    oc = {c.upper() for c in opp_countries}
    return "GLOBAL" in oc or bool(oc & set(profile.countries))


def is_senior(title: str) -> bool:
    return SENIOR_RE.search(title or "") is not None


_CURRENCY = {"₹": "INR", "rs": "INR", "inr": "INR", "lpa": "INR", "lakh": "INR", "$": "USD", "usd": "USD", "€": "EUR", "eur": "EUR", "£": "GBP", "gbp": "GBP"}


def parse_monthly_amount(text: str | None) -> tuple[str | None, float] | None:
    """('INR', 40000.0) for '₹40,000/month'; yearly figures are divided by 12. None if no number found."""
    if not text:
        return None
    t = text.lower().replace(",", "")
    m = re.search(r"((?<![a-z])(?:rs\.?|inr|usd|eur|gbp)|₹|\$|€|£)?\s*(\d+(?:\.\d+)?)\s*(k|lakhs?|lpa|m)?", t)
    if not m:
        return None
    cur = _CURRENCY.get((m.group(1) or "").rstrip("."))
    val = float(m.group(2))
    unit = m.group(3) or ""
    if unit == "k":
        val *= 1_000
    elif unit.startswith("lakh") or unit == "lpa":
        val *= 100_000
        cur = cur or "INR"
    elif unit == "m":
        val *= 1_000_000
    if re.search(r"/\s*(?:yr|year)|per\s+(?:year|annum)|annual|\bpa\b|lpa|p\.a", t):
        val /= 12
    elif re.search(r"/\s*(?:hr|hour)|per\s+hour|hourly", t):
        val *= 160
    elif not re.search(r"/\s*mo|per\s+month|monthly|\bpm\b|stipend", t):
        # no period given: very large numbers are yearly salaries
        if val >= (300_000 if cur in (None, "INR") else 30_000):
            val /= 12
    return cur, val


# ---------------------------------------------------------------- components
def semantic_component(sim: float) -> float:
    return min(1.0, max(0.0, sim))


def overlap_component(opp: Any, profile: ProfileView) -> tuple[float, list[str]]:
    tags = [t.lower() for t in (opp.tags or [])]
    matched = [t for t in tags if t in profile.skills]
    denom = max(3, min(len(tags), 8))
    tag_part = min(1.0, len(matched) / denom)
    hay = f"{opp.title} {' '.join(tags)} {(opp.description or '')[:1500]}".lower()
    kw_hits = sum(1 for k in profile.keywords if k and _word_in(k, hay))
    return min(1.0, tag_part + 0.15 * min(kw_hits, 2)), matched


def _role_fit(title: str, profile: ProfileView) -> float | None:
    if not profile.roles:
        return None
    best = max(fuzz.token_set_ratio(r.lower(), title.lower()) for r in profile.roles) / 100.0
    return min(1.0, max(0.0, (best - 0.45) / 0.45))


def _location_fit(opp: Any, profile: ProfileView) -> float | None:
    oc = {c.upper() for c in (opp.countries or [])}
    if opp.is_remote:
        if profile.remote_only or profile.remote_ok:
            return 1.0 if eligible_by_country(opp.countries or [], profile) else 0.4
        return 0.3
    if profile.remote_only:
        return 0.0
    loc = (opp.location or "").lower()
    if any(l.lower() in loc for l in profile.locations if l and l.lower() != "remote"):
        return 1.0
    if not profile.countries and not profile.locations:
        return None
    if oc & set(profile.countries) or "GLOBAL" in oc:
        return 0.7
    if not oc:
        return 0.5
    return 0.0


def _grad_fit(opp: Any, profile: ProfileView) -> float | None:
    if not profile.graduation_year:
        return None
    text = f"{opp.eligibility or ''} {(opp.description or '')[:800]}"
    ctx = re.findall(r"(?:graduat\w*|batch|class of|pass(?:ing)?[- ]?out|cohort)[^.\n]{0,40}", text, re.IGNORECASE)
    years = [int(y) for c in ctx for y in re.findall(r"20[2-4]\d", c)]
    if not years:
        return None
    lo, hi = min(years), max(years)
    return 1.0 if lo <= profile.graduation_year <= hi else 0.15


def _hackathon_mode_fit(opp: Any, profile: ProfileView) -> float | None:
    if opp.type != "hackathon" or profile.hackathon_mode == "both":
        return None
    online = bool(opp.is_remote) or "online" in (opp.location or "").lower()
    return 1.0 if (online if profile.hackathon_mode == "online" else not online) else 0.25


def _stipend_fit(opp: Any, profile: ProfileView) -> float | None:
    if not profile.min_stipend or opp.type not in ("internship", "job"):
        return None
    want = parse_monthly_amount(profile.min_stipend)
    got = parse_monthly_amount(opp.compensation)
    if want is None:
        return None
    if got is None:
        return 0.5
    if want[0] and got[0] and want[0] != got[0]:
        return 0.5  # different currencies: cannot compare
    return 1.0 if got[1] >= want[1] else 0.2


def preference_component(opp: Any, profile: ProfileView) -> tuple[float, float | None]:
    """(preference fit 0..1, role fit or None)."""
    role = _role_fit(opp.title, profile)
    parts: list[tuple[float, float]] = []  # (weight, value)
    parts.append((0.25, 0.6 if not profile.types else (1.0 if opp.type in profile.types else 0.15)))
    parts.append((0.25, 0.5 if role is None else role))
    loc = _location_fit(opp, profile)
    parts.append((0.25, 0.6 if loc is None else loc))
    grad = _grad_fit(opp, profile)
    parts.append((0.15, 0.6 if grad is None else grad))
    for fit in (_hackathon_mode_fit(opp, profile), _stipend_fit(opp, profile)):
        if fit is not None:
            parts.append((0.15, fit))
    total_w = sum(w for w, _ in parts)
    pref = sum(w * v for w, v in parts) / total_w
    if profile.exclude_keywords:
        hay = f"{opp.title} {opp.compensation or ''} {(opp.description or '')[:1500]}".lower()
        if any(k and _word_in(k, hay) for k in profile.exclude_keywords):
            pref *= 0.25
    return min(1.0, max(0.0, pref)), role


# ---------------------------------------------------------------- reasons
def _country_label(code: str) -> str:
    return COUNTRY_NAMES.get(code.upper(), code.upper())


def _fmt_days(days: float) -> str | None:
    if days < 0 or days > 14:
        return None
    if days < 1:
        return "Closes today"
    d = int(days)
    return "Closes tomorrow" if d == 1 else f"Closes in {d} days"


def build_reasons(opp: Any, profile: ProfileView, *, matched: list[str], role_fit: float | None, semantic: float, now: datetime) -> list[str]:
    reasons: list[str] = []
    if matched:
        reasons.append("Matches your " + ", ".join(display_name(m) for m in matched[:3]))

    my_country = _country_label(profile.countries[0]) if profile.countries else None
    if opp.is_remote:
        if eligible_by_country(opp.countries or [], profile):
            reasons.append(f"Remote · open to {my_country}" if my_country else "Remote")
    else:
        loc = (opp.location or "").lower()
        hit = next((l for l in profile.locations if l and l.lower() != "remote" and l.lower() in loc), None)
        if hit:
            reasons.append(f"In {hit}")
        elif profile.countries and {c.upper() for c in opp.countries or []} & set(profile.countries):
            reasons.append(f"Open to {my_country}")

    days = _aware_days(opp.deadline, now)
    if days is not None and (txt := _fmt_days(days)):
        reasons.append(txt)

    if role_fit is not None and role_fit >= 0.8 and profile.roles:
        best = max(profile.roles, key=lambda r: fuzz.token_set_ratio(r.lower(), opp.title.lower()))
        reasons.append(f"Fits your '{best}' goal")
    if profile.types and opp.type in profile.types:
        reasons.append(f"{opp.type.capitalize()} matches your preferences")
    if profile.graduation_year and _grad_fit(opp, profile) == 1.0:
        reasons.append(f"Open to {profile.graduation_year} graduates")
    hay = f"{opp.title} {' '.join(opp.tags or [])} {(opp.description or '')[:1500]}".lower()
    kws = [k for k in profile.keywords if k and _word_in(k, hay) and k not in matched]
    if kws:
        reasons.append("Matches your interest in " + ", ".join(kws[:2]))
    if semantic >= 0.75:
        reasons.append("Strong match with your resume")
    if not reasons and semantic >= 0.4:
        reasons.append("Similar to your profile")
    return reasons[:MAX_REASONS]


# ---------------------------------------------------------------- main entry
def score_opportunity(opp: Any, profile: ProfileView, similarity: float, now: datetime) -> ScoreResult:
    """Score one opportunity (any object with the Opportunity fields: models.Opportunity works)."""
    semantic = semantic_component(similarity)
    overlap, matched = overlap_component(opp, profile)
    pref, role = preference_component(opp, profile)
    raw = 100.0 * (W_SEMANTIC * semantic + W_OVERLAP * overlap + W_PREF * pref)

    mods: dict[str, int] = {}
    days = _aware_days(opp.deadline, now)
    if days is not None and 2 <= days <= 14:
        mods["deadline_soon"] = BONUS_DEADLINE
    if is_senior(opp.title):
        mods["senior"] = -PENALTY_SENIOR
    # Integration amendment: "Remote in USA" is not open to someone in India, so the penalty also applies to remote items whose
    # country list is known and excludes the user (remote with no/GLOBAL country list stays eligible: eligible_by_country).
    if not eligible_by_country(opp.countries or [], profile):
        mods["country"] = -PENALTY_COUNTRY
    total = raw + sum(mods.values())
    score = int(round(min(100.0, max(0.0, total))))

    tax = get_taxonomy()
    # only skills you can actually learn: domains ("hiring", "startups") and soft skills are not "missing skills"
    missing = [t for t in (opp.tags or []) if t not in profile.skills and tax.is_skill(t) and tax.skills[t].category not in NON_LEARNABLE]
    return ScoreResult(
        score=score,
        raw_score=total,
        semantic=semantic,
        overlap=overlap,
        pref=pref,
        modifiers=mods,
        matched_skills=matched,
        missing_candidates=missing,
        reasons=build_reasons(opp, profile, matched=matched, role_fit=role, semantic=semantic, now=now),
    )


def rank_missing_skills(candidates_by_opp: dict[str, list[str]], ranked_ids: list[str], *, top_n: int = 100, limit: int = 5) -> dict[str, list[str]]:
    """Per opportunity: its missing skills ordered by how often they appear across the top-N matches.

    `ranked_ids` is every opportunity id, best score first. Ties break alphabetically (deterministic).
    """
    freq: dict[str, int] = {}
    for oid in ranked_ids[:top_n]:
        for s in set(candidates_by_opp.get(oid, ())):
            freq[s] = freq.get(s, 0) + 1
    return {
        oid: sorted(set(c), key=lambda s: (-freq.get(s, 0), s))[:limit]
        for oid, c in candidates_by_opp.items()
    }
