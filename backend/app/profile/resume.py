"""Resume parsing: PDF -> clean text -> skills / graduation year / section + project headings.

pypdf only (no OCR). Real-world resumes are messy, so extraction is defensive:
- every page is extracted independently (one broken page never loses the rest)
- default ("plain") extraction is tried first; if it yields almost nothing, or looks letter-spaced,
  the "layout" mode is used instead; skills are detected on the union of both so that
  two-column layouts (which interleave in one mode or the other) still give full skill coverage
- ligatures, soft hyphens, hyphenated line breaks, control chars and "P y t h o n" letter-spacing are repaired
"""
from __future__ import annotations

import io
import logging
import re
import unicodedata
from dataclasses import dataclass, field
from datetime import date

from .skills import extract_skills

log = logging.getLogger("oppradar.resume")

MIN_USEFUL_CHARS = 80

# ---------------------------------------------------------------- errors
class ResumeError(ValueError):
    """The PDF could not be turned into usable text (message is safe to show to the user)."""


@dataclass
class ResumeInfo:
    text: str
    skills: list[str]
    graduation_year: int | None = None
    sections: list[str] = field(default_factory=list)
    projects: list[str] = field(default_factory=list)

    def to_meta(self) -> dict:
        return {
            "skills": self.skills,
            "graduation_year": self.graduation_year,
            "sections": self.sections,
            "projects": self.projects,
        }


# ---------------------------------------------------------------- text extraction
_LIGATURES = {"ﬀ": "ff", "ﬁ": "fi", "ﬂ": "fl", "ﬃ": "ffi", "ﬄ": "ffl", "ﬅ": "st", "ﬆ": "st"}
_BULLETS = "•●▪◦‣∙·–—-*►➢❖■□○"
_CTRL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_SPACED_RE = re.compile(r"(?<![A-Za-z0-9])(?:[A-Za-z0-9] ){3,}[A-Za-z0-9](?![A-Za-z0-9])")


def clean_text(raw: str) -> str:
    """Normalize extracted text; keeps line structure (needed for section detection)."""
    if not raw:
        return ""
    t = raw.replace("\r\n", "\n").replace("\r", "\n").replace("­", "")
    for k, v in _LIGATURES.items():
        t = t.replace(k, v)
    t = unicodedata.normalize("NFKC", t)
    t = _CTRL_RE.sub(" ", t)
    t = t.replace(" ", " ").replace("​", "")
    # "P y t h o n" -> "Python" (only runs of >= 4 single chars separated by single spaces)
    t = _SPACED_RE.sub(lambda m: m.group(0).replace(" ", ""), t)
    # join words hyphenated across a line break: "machine-\nlearning" -> "machine-learning" (keeps the hyphen)
    t = re.sub(r"(?<=[a-z])-\n(?=[a-z])", "-", t)
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in t.split("\n")]
    out: list[str] = []
    blank = 0
    for ln in lines:
        if not ln:
            blank += 1
            if blank == 1 and out:
                out.append("")
            continue
        blank = 0
        out.append(ln)
    return "\n".join(out).strip()


def _extract_pages(pages: list, mode: str) -> str:
    chunks: list[str] = []
    for i, page in enumerate(pages):
        try:
            if mode == "layout":
                chunks.append(page.extract_text(extraction_mode="layout") or "")
            else:
                chunks.append(page.extract_text() or "")
        except Exception as e:  # noqa: BLE001 - broken page: keep going
            log.debug("page %d (%s) failed: %s", i, mode, e)
    return "\n\n".join(chunks)


def _squash_layout(text: str) -> str:
    """Layout mode pads columns with long space runs; collapse them to ' | ' so lines stay readable."""
    return re.sub(r"[ \t]{3,}", " | ", text)


def extract_pdf_text(data: bytes) -> tuple[str, str]:
    """Return (display_text, skills_text) for a PDF. Raises ResumeError."""
    from pypdf import PdfReader
    from pypdf.errors import PdfReadError

    try:
        reader = PdfReader(io.BytesIO(data), strict=False)
        if reader.is_encrypted:
            try:
                if not reader.decrypt(""):
                    raise ResumeError("PDF is password protected")
            except ResumeError:
                raise
            except Exception as e:  # noqa: BLE001
                raise ResumeError("PDF is encrypted and cannot be read") from e
        pages = list(reader.pages[:12])  # resumes are short; bound the work on huge files
    except ResumeError:
        raise
    except (PdfReadError, ValueError, OSError, KeyError, IndexError, TypeError, AssertionError) as e:
        raise ResumeError("Could not read this PDF (corrupted or unsupported)") from e
    except Exception as e:  # noqa: BLE001 - pypdf can raise odd things on hostile files
        raise ResumeError("Could not read this PDF (corrupted or unsupported)") from e
    if not pages:
        raise ResumeError("PDF has no pages")

    plain = clean_text(_extract_pages(pages, "plain"))
    layout = clean_text(_squash_layout(_extract_pages(pages, "layout")))
    primary = plain if len(plain) >= MIN_USEFUL_CHARS or len(plain) >= len(layout) else layout
    if len(primary) < MIN_USEFUL_CHARS:
        raise ResumeError("No readable text found in this PDF (is it a scanned image?)")
    skills_text = primary if plain == layout else primary + "\n" + (layout if primary is plain else plain)
    return primary, skills_text


# ---------------------------------------------------------------- structure detection
_SECTION_NAMES = {
    "education": "Education",
    "academics": "Education",
    "academic background": "Education",
    "experience": "Experience",
    "work experience": "Experience",
    "professional experience": "Experience",
    "internships": "Experience",
    "internship experience": "Experience",
    "employment": "Experience",
    "projects": "Projects",
    "personal projects": "Projects",
    "academic projects": "Projects",
    "technical projects": "Projects",
    "key projects": "Projects",
    "selected projects": "Projects",
    "project experience": "Projects",
    "skills": "Skills",
    "technical skills": "Skills",
    "key skills": "Skills",
    "core competencies": "Skills",
    "technologies": "Skills",
    "tech stack": "Skills",
    "achievements": "Achievements",
    "awards": "Achievements",
    "honors": "Achievements",
    "honours": "Achievements",
    "certifications": "Certifications",
    "certificates": "Certifications",
    "courses": "Certifications",
    "publications": "Publications",
    "research": "Publications",
    "positions of responsibility": "Leadership",
    "leadership": "Leadership",
    "extracurricular": "Leadership",
    "extracurricular activities": "Leadership",
    "volunteering": "Leadership",
    "summary": "Summary",
    "objective": "Summary",
    "profile": "Summary",
    "about me": "Summary",
    "open source": "Open Source",
    "open source contributions": "Open Source",
    "hackathons": "Hackathons",
}


def _heading_key(line: str) -> str | None:
    """Canonical section name when `line` looks like a section heading."""
    ln = line.strip().strip(":|-_*# \t").strip()
    if not ln or len(ln) > 40:
        return None
    key = re.sub(r"\s+", " ", re.sub(r"[^A-Za-z& ]", " ", ln)).strip().lower().replace("&", "and")
    # letter-spaced headings were already repaired by clean_text
    return _SECTION_NAMES.get(key)


def detect_sections(text: str) -> list[tuple[str, int]]:
    """[(canonical section name, line index)] in document order."""
    found: list[tuple[str, int]] = []
    for i, line in enumerate(text.split("\n")):
        name = _heading_key(line)
        if name:
            found.append((name, i))
    return found


def _is_bullet(line: str) -> bool:
    return bool(line) and (line[0] in "•●▪◦‣∙·*►➢❖■□○" or re.match(r"^[-–—]\s", line) is not None)


def detect_projects(text: str, sections: list[tuple[str, int]] | None = None) -> list[str]:
    """Titles of the entries under the Projects heading (max 8).

    An entry title is a non-bullet line that is followed by a bullet / description, is short, and does not
    look like a sentence. Technology suffixes ("RAG Bot | FastAPI, PyTorch" or "RAG Bot - Python") are cut.
    """
    lines = text.split("\n")
    secs = sections if sections is not None else detect_sections(text)
    titles: list[str] = []
    for idx, (name, start) in enumerate(secs):
        if name != "Projects":
            continue
        end = secs[idx + 1][1] if idx + 1 < len(secs) else len(lines)
        block = lines[start + 1 : end]
        for j, ln in enumerate(block):
            if not ln or _is_bullet(ln) or len(ln) > 110:
                continue
            nxt = next((x for x in block[j + 1 : j + 3] if x), "")
            prev_blank = j == 0 or not block[j - 1]
            looks_sentence = ln.endswith(".") and len(ln.split()) > 8
            if looks_sentence:
                continue
            if _is_bullet(nxt) or prev_blank or re.search(r"\s[|–—-]\s|\(", ln):
                title = re.split(r"\s+[|–—]\s+|\s+-\s+|\s*\(|:\s", ln, maxsplit=1)[0].strip(" •-–—:|")
                if 2 < len(title) <= 80 and title not in titles:
                    titles.append(title)
            if len(titles) >= 8:
                return titles
    return titles


_YEAR = r"(20[0-4]\d)"
_DEGREE_RE = re.compile(
    r"\b(b\.?\s?tech|b\.?\s?e\.?|b\.?\s?sc|b\.?\s?s\.?|bachelor|m\.?\s?tech|m\.?\s?sc|m\.?\s?s\.?|master|mba|ph\.?d|b\.?c\.?a|m\.?c\.?a|diploma|dual degree|integrated)\b",
    re.IGNORECASE,
)


def detect_graduation_year(text: str, today: date | None = None) -> int | None:
    """Best guess of the (expected) graduation year.

    Looks inside the Education section (or the whole text if there is none) for
    "Expected 2027", "Graduating May 2027", "Class of 2027", "2023 - 2027" / "2023 – Present (2027)" near a degree.
    """
    today = today or date.today()
    lines = text.split("\n")
    secs = detect_sections(text)
    scope = lines
    for idx, (name, start) in enumerate(secs):
        if name == "Education":
            end = secs[idx + 1][1] if idx + 1 < len(secs) else len(lines)
            scope = lines[start : end]
            break
    blob = "\n".join(scope)

    explicit = re.search(
        r"(?:expected|graduat\w*|class of|batch of|batch|passing out|pass-out|completion|to be completed)[^\n\d]{0,25}(?:\w+\s+)?" + _YEAR,
        blob,
        re.IGNORECASE,
    )
    if explicit:
        return int(explicit.group(1))

    best: int | None = None
    for i, ln in enumerate(scope):
        window = " ".join(scope[max(0, i - 1) : i + 2])
        if not _DEGREE_RE.search(window):
            continue
        for m in re.finditer(_YEAR + r"\s*(?:-|–|—|to)\s*" + _YEAR, ln):
            y = int(m.group(2))
            if int(m.group(1)) < y:
                best = y if best is None else max(best, y)
        if best is None:
            for m in re.finditer(_YEAR + r"\s*(?:-|–|—|to)\s*(?:present|current|ongoing|now)", ln, re.IGNORECASE):
                # 4-year bachelor's is the common case; callers can override via preferences
                best = int(m.group(1)) + 4
    if best is not None:
        return best
    # last resort: the latest plausible year near a degree line
    years = [int(y) for ln in scope if _DEGREE_RE.search(ln) for y in re.findall(_YEAR, ln)]
    return max(years) if years else None


# ---------------------------------------------------------------- entry point
def parse_resume(data: bytes) -> ResumeInfo:
    """PDF bytes -> ResumeInfo. Raises ResumeError with a user-presentable message."""
    text, skills_text = extract_pdf_text(data)
    sections = detect_sections(text)
    return ResumeInfo(
        text=text,
        skills=extract_skills(skills_text),
        graduation_year=detect_graduation_year(text),
        sections=list(dict.fromkeys(name for name, _ in sections)),
        projects=detect_projects(text, sections),
    )
