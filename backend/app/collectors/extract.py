"""Shared extraction helpers used by every collector (owner: Agent A).

Pure functions, no network. Everything here must be safe to call on arbitrary scraped text:
helpers never raise on odd input and return empty/None results instead.
"""
from __future__ import annotations

import calendar
import functools
import html as _html
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterable
from urllib.parse import urlsplit

import dateparser
import yaml
from selectolax.lexbor import LexborHTMLParser

from ..config import STATIC_DATA_DIR
from ..schemas import Contact, DeadlineSource, OppType, Opportunity
from .base import canonical_url, make_id

__all__ = [
    "canonical_url",
    "make_id",
    "html_to_text",
    "extract_links",
    "truncate",
    "parse_dt",
    "find_deadline",
    "find_contacts",
    "find_compensation",
    "detect_remote",
    "detect_countries",
    "extract_tags",
    "build_opportunity",
    "uniq",
    "MAX_DESCRIPTION",
]

MAX_DESCRIPTION = 4000


def uniq(items: Iterable[str]) -> list[str]:
    """De-duplicate preserving order; drops empty values."""
    seen: set[str] = set()
    out: list[str] = []
    for i in items:
        if i and i not in seen:
            seen.add(i)
            out.append(i)
    return out


# --------------------------------------------------------------------------- text
_BLOCK_CLOSE = re.compile(r"</(?:p|div|ul|ol|h[1-6]|tr|section|article|table|pre|blockquote)\s*>", re.I)
_BR = re.compile(r"<br\s*/?>", re.I)
_LI_OPEN = re.compile(r"<li[^>]*>", re.I)
_P_OPEN = re.compile(r"<p[^>]*>", re.I)


def html_to_text(html: str | None, *, max_len: int | None = MAX_DESCRIPTION) -> str:
    """HTML (or already-plain text) -> readable plain text. Block elements become line breaks.

    Truncated to `max_len` chars (pass None to disable).
    """
    if not html:
        return ""
    s = str(html)
    if "<" in s or "&" in s:
        s = _BR.sub("\n", s)
        s = _P_OPEN.sub("\n", s)  # HN comments separate paragraphs with a bare <p>
        s = _LI_OPEN.sub("\n- ", s)
        s = _BLOCK_CLOSE.sub("\n", s)
        try:
            tree = LexborHTMLParser(s)
            tree.strip_tags(["script", "style", "noscript", "template"])
            body = tree.body
            s = body.text(separator="", strip=False) if body is not None else tree.text(separator="", strip=False)
        except Exception:  # noqa: BLE001 - never fail on malformed markup
            s = re.sub(r"<[^>]+>", " ", s)
        s = _html.unescape(s)
    s = s.replace("\xa0", " ").replace("​", "").replace("\r", "")
    s = re.sub(r"[ \t\f\v]+", " ", s)
    s = re.sub(r" *\n *", "\n", s)
    s = re.sub(r"\n{3,}", "\n\n", s).strip()
    return truncate(s, max_len) if max_len else s


def truncate(text: str, n: int = MAX_DESCRIPTION) -> str:
    """Cut to at most `n` characters, preferring a word boundary and adding an ellipsis."""
    if len(text) <= n:
        return text
    cut = text[: n - 1]
    sp = cut.rfind(" ")
    if sp > n * 0.8:
        cut = cut[:sp]
    return cut.rstrip() + "…"


_HREF = re.compile(r"""href\s*=\s*["']([^"']+)["']""", re.I)


def extract_links(html: str | None) -> list[str]:
    """All absolute http(s) hrefs in an HTML snippet (entities decoded), in order, de-duplicated."""
    if not html:
        return []
    out = []
    for m in _HREF.finditer(str(html)):
        u = _html.unescape(m.group(1)).strip()
        if u.lower().startswith(("http://", "https://")):
            out.append(u)
    return uniq(out)


# --------------------------------------------------------------------------- dates
def parse_dt(value: Any) -> datetime | None:
    """ISO strings / epoch seconds or ms / datetimes -> aware UTC datetime. Returns None if unparseable."""
    if value is None or value == "":
        return None
    try:
        if isinstance(value, datetime):
            dt = value
        elif isinstance(value, (int, float)):
            v = float(value)
            if v > 1e11:  # milliseconds
                v /= 1000.0
            dt = datetime.fromtimestamp(v, tz=timezone.utc)
        else:
            s = str(value).strip()
            if re.fullmatch(r"\d{9,13}", s):
                return parse_dt(int(s))
            s = s.replace("Z", "+00:00").replace("z", "+00:00")
            try:
                dt = datetime.fromisoformat(s)
            except ValueError:
                dt = dateparser.parse(s, languages=["en"], settings=_DP_SETTINGS)
                if dt is None:
                    return None
    except (ValueError, OverflowError, OSError):
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).replace(microsecond=0)


_DP_SETTINGS = {
    "PREFER_DATES_FROM": "future",
    "TIMEZONE": "UTC",
    "RETURN_AS_TIMEZONE_AWARE": True,
    "TO_TIMEZONE": "UTC",
}

_MONTHS = r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
_TIME = r"(?:\s*(?:at|,|@)?\s*\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?)(?:\s*(?:IST|UTC|GMT|PST|PDT|EST|EDT|CST|CET|PT|ET))?)?"
_DATE_PATTERNS = [
    r"\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:?\d{2})?)?",
    rf"\d{{1,2}}(?:st|nd|rd|th)?\s+(?:of\s+)?{_MONTHS}\b\.?,?(?:\s+\d{{4}})?{_TIME}",
    rf"{_MONTHS}\b\.?\s+\d{{1,2}}(?:st|nd|rd|th)?(?:,?\s+\d{{4}})?{_TIME}",
    r"\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}",
]
_DATE_RE = re.compile("|".join(f"(?:{p})" for p in _DATE_PATTERNS), re.I)
_END_OF_MONTH_RE = re.compile(rf"\b(?:end\s+of|eom)\s+(?:the\s+)?(this\s+month|next\s+month|{_MONTHS})\b", re.I)

_DEADLINE_TRIGGER = re.compile(
    r"(?:apply\s+(?:by|before|until|till|on\s+or\s+before)"
    r"|applications?\s+(?:deadline|close[sd]?|due|end[s]?|open\s+until|accepted\s+until)"
    r"|(?:deadline|due\s+date)"
    r"|last\s+date(?:\s+(?:to|for)\s+\w+)?"
    r"|registrations?\s+(?:close[sd]?|end[s]?|deadline|open\s+until|till|until)"
    r"|(?:register|registrations?)\s+(?:by|before)"
    r"|closing\s+date"
    r"|submit(?:\s+\w+){0,2}\s+by"
    r"|due\s+(?:on|by)"
    r"|closes?\s+on)",
    re.I,
)


def _clean_date_candidate(c: str) -> str:
    c = re.sub(r"(\d)(?:st|nd|rd|th)\b", r"\1", c, flags=re.I)
    c = re.sub(r"\bof\s+", "", c, flags=re.I)
    c = re.sub(r"\b(?:at|@)\b", " ", c, flags=re.I)
    c = re.sub(r"\bIST\b", "+0530", c)
    c = re.sub(r"[.,]+(?=\s|$)", "", c)
    return re.sub(r"\s+", " ", c).strip()


def find_deadline(text: str | None, now: datetime | None = None) -> datetime | None:
    """Heuristic deadline from prose such as "Apply by 20 Dec 2026" or "Registrations close on Jan 5".

    Looks for trigger phrases ("apply by", "deadline", "last date", "registrations close"...) and parses the
    first date that follows. Dates without a time become 23:59:59 UTC. Callers should mark the result
    `deadline_source="inferred"`. Dates more than a year in the past or two years ahead are ignored.
    """
    if not text:
        return None
    now = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    lo, hi = now - timedelta(days=365), now + timedelta(days=730)
    base = now.replace(tzinfo=None)
    settings = {**_DP_SETTINGS, "RELATIVE_BASE": base}
    for trig in _DEADLINE_TRIGGER.finditer(text):
        window = text[trig.end() : trig.end() + 70]
        # "by end of this month" / "end of December"
        eom = _END_OF_MONTH_RE.search(window[:40])
        if eom:
            which = eom.group(1).lower()
            if which == "this month":
                y, m = now.year, now.month
            elif which == "next month":
                y, m = (now.year + (now.month // 12), now.month % 12 + 1)
            else:
                m = _month_number(which)
                y = now.year + (1 if m < now.month else 0)
            dt = datetime(y, m, calendar.monthrange(y, m)[1], 23, 59, 59, tzinfo=timezone.utc)
            if lo <= dt <= hi:
                return dt
            continue
        cand = _DATE_RE.search(window[:60])
        if not cand:
            continue
        raw = cand.group(0)
        cleaned = _clean_date_candidate(raw)
        try:
            dt = dateparser.parse(cleaned, languages=["en"], settings=settings)
        except Exception:  # noqa: BLE001
            dt = None
        if dt is None:
            continue
        dt = dt.astimezone(timezone.utc)
        has_time = bool(re.search(r"\d{1,2}:\d{2}|\d\s*[ap]\.?m", raw, re.I))
        if not has_time:
            dt = dt.replace(hour=23, minute=59, second=59, microsecond=0)
        dt = dt.replace(microsecond=0)
        if lo <= dt <= hi:
            return dt
    return None


def _month_number(name: str) -> int:
    name = name.lower()[:3]
    return ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].index(name) + 1


# --------------------------------------------------------------------------- contacts
_EMAIL = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}")
_AT = re.compile(r"\s*[\[\(\{<]\s*at\s*[\]\)\}>]\s*", re.I)
_DOT = re.compile(r"\s*[\[\(\{<]\s*dot\s*[\]\)\}>]\s*", re.I)
_WORD_OBF = re.compile(
    r"\b([A-Za-z0-9._%+\-]+)\s+at\s+([A-Za-z0-9\-]+(?:\s+dot\s+[A-Za-z0-9\-]+)+)\b", re.I
)
_LINKEDIN = re.compile(r"https?://(?:[\w\-]+\.)?linkedin\.com/(?:in|company|school)/[\w\-%.]+", re.I)
_URL = re.compile(r"https?://[^\s<>\"')\]]+", re.I)
_PREFERRED_MAIL = re.compile(r"careers?|jobs?|recruit|talent|hr\b|hiring|intern|campus|people|apply|hello|contact|team", re.I)
_BAD_MAIL = re.compile(r"no-?reply|do-?not-?reply|donotreply|mailer-daemon|unsubscribe|privacy|abuse|sentry", re.I)
_NON_SITE_HOSTS = (
    "linkedin.com", "twitter.com", "x.com", "facebook.com", "instagram.com", "youtube.com", "youtu.be",
    "discord.gg", "discord.com", "t.me", "wa.me", "bit.ly", "forms.gle", "docs.google.com", "tinyurl.com",
    "greenhouse.io", "lever.co", "ashbyhq.com", "workable.com", "workday.com", "myworkdayjobs.com",
    "smartrecruiters.com", "wellfound.com", "angel.co", "ycombinator.com", "news.ycombinator.com",
    "typeform.com", "notion.so", "linktr.ee", "luma.com", "lu.ma", "devpost.com", "devfolio.co",
    "unstop.com", "mlh.io", "mlh.com", "github.com",
)


def _deobfuscate(text: str) -> str:
    t = _AT.sub("@", text)
    t = _DOT.sub(".", t)

    def _fix(m: re.Match[str]) -> str:
        domain = re.sub(r"\s+dot\s+", ".", m.group(2), flags=re.I)
        return m.group(1) + "@" + domain

    return _WORD_OBF.sub(_fix, t)


def _host(url: str) -> str:
    return urlsplit(url).netloc.lower().removeprefix("www.")


def find_contacts(
    text: str | None,
    *,
    extra_urls: Iterable[str] = (),
    exclude_urls: Iterable[str] = (),
    person: str | None = None,
) -> Contact | None:
    """Pull contact details out of free text.

    - emails (also `name [at] x [dot] com` / `name at x dot com`); prefers careers/jobs/recruiting-style addresses
    - first LinkedIn company/person URL present in the text (only recorded, never fetched)
    - `website`: first non-social, non-ATS URL that is not one of `exclude_urls` (the apply link)
    Returns None when nothing was found.
    """
    text = text or ""
    de = _deobfuscate(text)
    emails = [e.strip(".") for e in _EMAIL.findall(de)]
    emails = [e for e in emails if not _BAD_MAIL.search(e) and not e.lower().endswith((".png", ".jpg", ".gif", ".webp"))]
    email = next((e for e in emails if _PREFERRED_MAIL.search(e.split("@")[0])), emails[0] if emails else None)
    urls = [u.rstrip(".,;:!?)") for u in _URL.findall(de)] + [u for u in extra_urls if u]
    linkedin = next((_LINKEDIN.match(u).group(0) for u in urls if _LINKEDIN.match(u)), None)  # type: ignore[union-attr]
    if linkedin is None:
        m = _LINKEDIN.search(de)
        linkedin = m.group(0) if m else None
    excluded = {canonical_url(u).lower() for u in exclude_urls if u}
    website = None
    for u in urls:
        h = _host(u)
        if not h or any(h == s or h.endswith("." + s) for s in _NON_SITE_HOSTS):
            continue
        if canonical_url(u).lower() in excluded:
            continue
        website = canonical_url(u)
        break
    if not (email or linkedin or website or person):
        return None
    return Contact(email=email, website=website, linkedin=linkedin, person=person)


# --------------------------------------------------------------------------- compensation
_NUM = r"\d[\d,]*(?:\.\d+)?"
_UNIT = r"(?:\s?(?:k|lakhs?|lpa|l|m|million|cr|crores?)\b)?"
_CUR = r"(?:₹|Rs\.?|INR|\$|US\$|USD|€|EUR|£|GBP|CAD|SGD|AUD)"
_MONEY = rf"{_CUR}\s?{_NUM}{_UNIT}"
_COMP_RE = re.compile(
    rf"{_MONEY}(?:\s*(?:-|–|—|to)\s*(?:{_CUR}\s?)?{_NUM}{_UNIT})?"
    r"(?:\s*(?:/|per\s+|a\s+)\s*(?:month|mo|year|yr|annum|hour|hr|week)\b|\s*LPA\b|\s*per\s+annum\b)?",
    re.I,
)
_COMP_CTX = re.compile(r"salary|compensation|pay\s+(?:range|scale)|stipend|ctc|base\s+pay|per\s+month|/\s*month|lpa|hourly|prize", re.I)


def find_compensation(text: str | None) -> str | None:
    """First salary/stipend/prize-looking amount near a pay keyword, as display text ("$120,000 - $150,000")."""
    if not text:
        return None
    for m in _COMP_RE.finditer(text):
        ctx = text[max(0, m.start() - 90) : m.end() + 40]
        if _COMP_CTX.search(ctx):
            return re.sub(r"\s+", " ", m.group(0)).strip(" -–—")
    return None


# --------------------------------------------------------------------------- remote / countries
_REMOTE_NEG = re.compile(
    r"\b(?:no|not|non|isn'?t|without)[\s\-]+(?:a\s+)?(?:fully\s+)?remote\b"
    r"|\bremote\s+(?:is\s+)?(?:not|n't)\s+(?:an?\s+)?(?:option|available|possible|offered|supported)"
    r"|\bon-?site\s+only\b|\bin-?office\s+only\b|\bremote\s+not\s+(?:available|possible|allowed)",
    re.I,
)
_REMOTE_POS = re.compile(
    r"\bremote(?!\s+(?:sensing|control|access|server|desktop|procedure|monitoring|database|storage|cluster|debugging|repo|call))\b"
    r"|\bwork(?:ing)?\s+from\s+(?:home|anywhere)\b|\bwfh\b|\bfully\s+distributed\b|\banywhere\s+in\s+the\s+world\b",
    re.I,
)


def detect_remote(*texts: str | None) -> bool:
    """True if any text indicates remote work ("Remote - India", "Work from home") and none denies it."""
    blob = " \n ".join(t for t in texts if t)
    if not blob:
        return False
    if _REMOTE_NEG.search(blob):
        return False
    return bool(_REMOTE_POS.search(blob))


_US_STATES = (
    "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD "
    "TN TX UT VT VA WA WV WI WY DC"
).split()
_CA_PROVINCES = "ON BC AB QC NS NB MB SK NL PE".split()
# Full state names (Simplify often lists just "North Carolina" or "Florida; Georgia"). "Georgia" is left out on purpose (country
# vs state), "Washington"/"Indiana" are fine as US.
_US_STATE_NAMES = (
    "Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|"
    "Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|"
    "New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|"
    "Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming"
)

_INDIA = (
    r"india|bengaluru|bangalore|mumbai|bombay|new delhi|delhi|ncr|gurgaon|gurugram|noida|greater noida|hyderabad|chennai|madras|pune|kolkata|"
    r"calcutta|ahmedabad|jaipur|kochi|cochin|indore|chandigarh|coimbatore|thiruvananthapuram|trivandrum|bhubaneswar|nagpur|lucknow|vadodara|"
    r"surat|mysuru|mysore|nashik|visakhapatnam|vizag|patna|bhopal|kanpur|mangalore|mangaluru|guwahati|ranchi|raipur|dehradun"
)
_US_CITIES = (
    r"united states|usa|u\.s\.a?\.?|new york|nyc|san francisco|sf bay|bay area|seattle|austin|boston|chicago|los angeles|san jose|palo alto|"
    r"mountain view|menlo park|sunnyvale|redwood city|santa clara|atlanta|denver|washington,? dc|san diego|portland|dallas|houston|miami|"
    r"philadelphia|pittsburgh|raleigh|boulder|salt lake city|brooklyn|cambridge, ma|irvine|oakland|santa monica|culver city"
)
_COUNTRY_WORDS: dict[str, str] = {
    "united kingdom": "GB", "uk": "GB", "england": "GB", "london": "GB", "scotland": "GB", "manchester": "GB",
    "canada": "CA", "toronto": "CA", "vancouver": "CA", "montreal": "CA", "ottawa": "CA", "waterloo": "CA",
    "germany": "DE", "berlin": "DE", "munich": "DE", "hamburg": "DE",
    "france": "FR", "paris": "FR",
    "singapore": "SG",
    "australia": "AU", "sydney": "AU", "melbourne": "AU",
    "netherlands": "NL", "amsterdam": "NL",
    "ireland": "IE", "dublin": "IE",
    "spain": "ES", "madrid": "ES", "barcelona": "ES",
    "israel": "IL", "tel aviv": "IL",
    "japan": "JP", "tokyo": "JP",
    "china": "CN", "beijing": "CN", "shanghai": "CN", "shenzhen": "CN",
    "brazil": "BR", "sao paulo": "BR", "são paulo": "BR",
    "uae": "AE", "dubai": "AE", "united arab emirates": "AE", "abu dhabi": "AE",
    "switzerland": "CH", "zurich": "CH", "zürich": "CH",
    "sweden": "SE", "stockholm": "SE",
    "poland": "PL", "warsaw": "PL", "krakow": "PL",
    "mexico": "MX", "mexico city": "MX",
    "south korea": "KR", "korea": "KR", "seoul": "KR",
    "indonesia": "ID", "jakarta": "ID",
    "philippines": "PH", "manila": "PH",
    "vietnam": "VN", "pakistan": "PK", "karachi": "PK", "lahore": "PK", "bangladesh": "BD", "dhaka": "BD",
    "nigeria": "NG", "lagos": "NG", "kenya": "KE", "nairobi": "KE",
    "south africa": "ZA", "cape town": "ZA", "johannesburg": "ZA",
    "portugal": "PT", "lisbon": "PT", "italy": "IT", "milan": "IT", "denmark": "DK", "copenhagen": "DK",
    "norway": "NO", "oslo": "NO", "finland": "FI", "helsinki": "FI", "austria": "AT", "vienna": "AT",
    "belgium": "BE", "brussels": "BE", "czech": "CZ", "prague": "CZ", "romania": "RO", "bucharest": "RO",
    "ukraine": "UA", "turkey": "TR", "istanbul": "TR", "argentina": "AR", "buenos aires": "AR",
    "colombia": "CO", "bogota": "CO", "chile": "CL", "egypt": "EG", "cairo": "EG",
    "new zealand": "NZ", "auckland": "NZ", "taiwan": "TW", "taipei": "TW", "hong kong": "HK",
    "qatar": "QA", "doha": "QA", "serbia": "RS", "belgrade": "RS", "saudi arabia": "SA", "riyadh": "SA",
    "greece": "GR", "athens": "GR", "hungary": "HU", "budapest": "HU", "bulgaria": "BG", "sofia": "BG",
    "thailand": "TH", "bangkok": "TH", "malaysia": "MY", "kuala lumpur": "MY", "sri lanka": "LK", "nepal": "NP",
}
_INDIA_RE = re.compile(rf"(?<![a-z])(?:{_INDIA})(?![a-z])", re.I)
_US_RE = re.compile(rf"(?<![a-z])(?:{_US_CITIES})(?![a-z])", re.I)
_US_STATE_RE = re.compile(r",\s*(?:" + "|".join(_US_STATES) + r")\b(?!\w)")
_US_WORD_RE = re.compile(r"\b(?:US|U\.S\.|USA|SF|NYC|LA)\b")  # case-sensitive: the word "us" is common
_US_STATE_NAME_RE = re.compile(rf"(?<![A-Za-z])(?:{_US_STATE_NAMES})(?![A-Za-z])")  # case-sensitive: "texas" in prose is rare, "indiana" too
_CA_PROV_RE = re.compile(r",\s*(?:" + "|".join(_CA_PROVINCES) + r")\b")
_GLOBAL_RE = re.compile(
    r"\bworldwide\b|\bglobal(?:ly)?\b|\banywhere\s+in\s+the\s+world\b|\bwork\s+from\s+anywhere\b|\bremote\s*[-–—(]?\s*anywhere\b|\bfully\s+distributed\b",
    re.I,
)
_COUNTRY_RES = [(re.compile(rf"(?<![a-z]){re.escape(w)}(?![a-z])", re.I), iso) for w, iso in _COUNTRY_WORDS.items()]


def detect_countries(*texts: str | None) -> list[str]:
    """Country heuristics over location-ish text -> ISO codes, plus "GLOBAL" for worldwide/anywhere markers.

    Returns [] when unknown (never guesses). Indian + US detection is the most thorough (cities, states).
    """
    blob = " | ".join(t for t in texts if t)
    if not blob:
        return []
    found: list[str] = []
    if _INDIA_RE.search(blob):
        found.append("IN")
    # US: ", CA"-style state codes would clash with "Toronto, CA"-style; Canadian provinces are checked separately.
    if _US_RE.search(blob) or _US_STATE_RE.search(blob) or _US_WORD_RE.search(blob) or _US_STATE_NAME_RE.search(blob):
        found.append("US")
    if _CA_PROV_RE.search(blob):
        found.append("CA")
    for rx, iso in _COUNTRY_RES:
        if rx.search(blob):
            found.append(iso)
    if _GLOBAL_RE.search(blob):
        found.append("GLOBAL")
    return uniq(found)


# --------------------------------------------------------------------------- tags
_FALLBACK_SKILLS: dict[str, list[str]] = {
    "python": [], "java": [], "javascript": ["js"], "typescript": ["ts"], "c++": ["cpp"], "c#": ["csharp"],
    "go": ["golang"], "rust": [], "kotlin": [], "swift": [], "scala": [], "ruby": [], "php": [], "sql": [],
    "matlab": [], "bash": ["shell scripting"],
    "react": ["reactjs", "react.js"], "next.js": ["nextjs"], "vue": ["vuejs", "vue.js"], "angular": ["angularjs"],
    "node.js": ["nodejs", "node js"], "express": ["expressjs"], "django": [], "flask": [], "fastapi": [],
    "spring": ["spring boot"], "graphql": [], "rest-api": ["rest api", "restful", "rest apis"],
    "tailwindcss": ["tailwind"], "html": [], "css": [],
    "machine-learning": ["machine learning", "ml"], "deep-learning": ["deep learning"],
    "nlp": ["natural language processing"], "computer-vision": ["computer vision"],
    "llm": ["llms", "large language model", "large language models"],
    "generative-ai": ["generative ai", "genai", "gen ai"], "reinforcement-learning": ["reinforcement learning", "rl"],
    "pytorch": [], "tensorflow": [], "keras": [], "scikit-learn": ["sklearn", "scikit learn"], "pandas": [], "numpy": [],
    "hugging-face": ["hugging face", "huggingface"], "langchain": [], "rag": ["retrieval augmented generation", "retrieval-augmented generation"],
    "transformers": [], "mlops": [], "data-science": ["data science"], "data-engineering": ["data engineering"],
    "data-analysis": ["data analysis", "data analytics"], "spark": ["pyspark", "apache spark"], "hadoop": [],
    "airflow": [], "kafka": [], "dbt": [], "snowflake": [], "bigquery": [], "tableau": [], "power-bi": ["power bi", "powerbi"],
    "cuda": [], "opencv": [], "aws": ["amazon web services"], "gcp": ["google cloud"], "azure": [],
    "docker": [], "kubernetes": ["k8s"], "terraform": [], "ci/cd": ["cicd", "ci cd"], "linux": [], "git": [],
    "devops": [], "microservices": [], "postgresql": ["postgres"], "mysql": [], "mongodb": [], "redis": [],
    "elasticsearch": [], "firebase": [], "android": [], "ios": [], "flutter": [], "react-native": ["react native"],
    "blockchain": [], "solidity": [], "web3": [], "embedded": ["embedded systems"], "iot": [], "robotics": [],
    "cybersecurity": ["cyber security", "infosec"], "ui/ux": ["ux design", "ui design", "ux/ui"], "figma": [],
    "product-management": ["product management"], "full-stack": ["full stack", "fullstack", "full-stack"],
    "backend": ["back-end", "back end"], "frontend": ["front-end", "front end"], "open-source": ["open source"],
    "hackathon": ["hackathons"], "agents": ["ai agents", "agentic"], "prompt-engineering": ["prompt engineering"],
}


def _slug(skill: str) -> str:
    return re.sub(r"\s+", "-", skill.strip().lower())


# Words that are also plain English: only matched when capitalised exactly like this (fallback taxonomy only).
_FALLBACK_AMBIGUOUS = {"go": ["Golang"], "rust": ["Rust"], "swift": ["Swift"], "ruby": ["Ruby"]}


def _load_taxonomy() -> dict[str, dict[str, Any]]:
    """canonical -> {aliases, cs, ambiguous}. Reads backend/data/skills.yaml (Agent B's schema:
    `aliases` case-insensitive, `cs` case-sensitive, `ambiguous: true` = don't auto-match the key itself,
    `strict` = list-item-only spellings, which we ignore for free text). Falls back to a built-in list."""
    skills: dict[str, dict[str, Any]] = {}
    try:
        p = Path(STATIC_DATA_DIR) / "skills.yaml"
        if p.exists():
            data = yaml.safe_load(p.read_text(encoding="utf-8")) or {}
            raw = data.get("skills") if isinstance(data, dict) else None
            if isinstance(raw, dict):
                for canon, spec in raw.items():
                    if isinstance(spec, dict):
                        skills[str(canon)] = {
                            "aliases": [str(a) for a in (spec.get("aliases") or [])],
                            "cs": [str(a) for a in (spec.get("cs") or [])],
                            "ambiguous": bool(spec.get("ambiguous")),
                            "category": str(spec.get("category") or ""),
                        }
                    elif isinstance(spec, list):
                        skills[str(canon)] = {"aliases": [str(a) for a in spec], "cs": [], "ambiguous": False}
                    else:
                        skills[str(canon)] = {"aliases": [], "cs": [], "ambiguous": False}
    except Exception:  # noqa: BLE001 - taxonomy is optional; never break a collector because of it
        skills = {}
    if not skills:
        for canon, aliases in _FALLBACK_SKILLS.items():
            amb = canon in _FALLBACK_AMBIGUOUS
            skills[canon] = {
                "aliases": list(aliases),
                "cs": _FALLBACK_AMBIGUOUS.get(canon, []),
                "ambiguous": amb,
            }
    return skills


def _compile(alias_to_slug: dict[str, str], *, ignore_case: bool) -> re.Pattern[str] | None:
    if not alias_to_slug:
        return None
    alts = "|".join(re.escape(a) for a in sorted(alias_to_slug, key=len, reverse=True))
    return re.compile(r"(?<![\w+#.\-/])(?:" + alts + r")(?![\w+#]|-\w)", re.I if ignore_case else 0)


@functools.lru_cache(maxsize=1)
def _taxonomy_regex() -> tuple[re.Pattern[str] | None, dict[str, str], re.Pattern[str] | None, dict[str, str]]:
    ci: dict[str, str] = {}
    cs: dict[str, str] = {}
    for canon, spec in _load_taxonomy().items():
        if spec.get("category") == "soft":  # "communication" / "teamwork" appear in every posting: not useful as tags
            continue
        slug = _slug(canon)
        names = list(spec["aliases"])
        if not spec["ambiguous"]:
            names += [canon, canon.replace("-", " ")]
        for n in names:
            n = n.strip().lower()
            if len(n) > 1:
                ci[n] = slug
        for n in spec["cs"]:
            n = n.strip()
            if len(n) > 1:
                cs[n] = slug
    return _compile(ci, ignore_case=True), ci, _compile(cs, ignore_case=False), cs


def extract_tags(*texts: str | None, limit: int = 12) -> list[str]:
    """Normalized skill tags found in the given texts, ordered by first appearance (earlier texts first)."""
    rx_ci, ci, rx_cs, cs = _taxonomy_regex()
    out: list[str] = []
    for t in texts:
        if not t:
            continue
        hits: list[tuple[int, str]] = []
        if rx_ci:
            hits += [(m.start(), ci[m.group(0).lower()]) for m in rx_ci.finditer(t) if m.group(0).lower() in ci]
        if rx_cs:
            hits += [(m.start(), cs[m.group(0)]) for m in rx_cs.finditer(t) if m.group(0) in cs]
        for _, slug in sorted(hits):
            if slug not in out:
                out.append(slug)
                if len(out) >= limit:
                    return out
    return out


# --------------------------------------------------------------------------- builder
def build_opportunity(
    *,
    source: str,
    type: OppType | str,
    title: str,
    org: str,
    url: str,
    fetched_at: datetime,
    description: str = "",
    deadline: datetime | None = None,
    deadline_source: DeadlineSource | str | None = None,
    countries: Iterable[str] = (),
    tags: Iterable[str] = (),
    **fields: Any,
) -> Opportunity:
    """Construct a contract-valid Opportunity: id from canonical URL, description <= 4000 chars,
    deadline_source consistent with deadline (`none` iff deadline is None)."""
    if deadline is None:
        dsrc = DeadlineSource.none
    else:
        dsrc = DeadlineSource(deadline_source) if deadline_source else DeadlineSource.explicit
        if dsrc is DeadlineSource.none:
            dsrc = DeadlineSource.explicit
    clean_url = url.strip()
    return Opportunity(
        id=make_id(clean_url),
        source=source,
        type=OppType(type),
        title=re.sub(r"\s+", " ", title).strip(),
        org=re.sub(r"\s+", " ", org).strip() or "Unknown",
        url=clean_url,
        description=truncate(description or "", MAX_DESCRIPTION),
        deadline=deadline,
        deadline_source=dsrc,
        countries=uniq(countries),
        tags=uniq(tags),
        fetched_at=fetched_at,
        **fields,
    )
