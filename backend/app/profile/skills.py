"""Skills taxonomy (data/skills.yaml): extraction from free text + tag canonicalization.

Matching rules (see the yaml header):
- every canonical key + `aliases` is matched case-insensitively on word boundaries ("-" == " ")
- `cs` spellings (React, Swift, Spark...) are matched case-sensitively, because they are also plain English
- `strict` spellings (C, R, Go) only count as items of a list-like line ("Languages: Python, C, Go" / "Languages: C, C++")
"""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import yaml

from ..config import STATIC_DATA_DIR

log = logging.getLogger("oppradar.skills")

SKILLS_PATH = STATIC_DATA_DIR / "skills.yaml"
_SEPARATORS = ",;|/•·"
_LIST_SEP_RE = re.compile(r"[,;|/•·]")


def _norm(s: str) -> str:
    """Lower-case + collapse '-', '_' and whitespace so 'Machine-Learning' == 'machine learning'."""
    return re.sub(r"[\s\-_]+", " ", s.strip().lower())


def slugify(s: str) -> str:
    """'Jupyter Notebook' -> 'jupyter-notebook' (keeps c++, c#, .net, next.js intact)."""
    return re.sub(r"[\s_]+", "-", s.strip().lower())


@dataclass(frozen=True)
class Skill:
    key: str
    name: str
    category: str


class Taxonomy:
    def __init__(self, raw: dict[str, dict]) -> None:
        self.skills: dict[str, Skill] = {}
        self._alias: dict[str, str] = {}  # normalized alias -> canonical key
        self._cs: dict[str, str] = {}  # exact token -> canonical key
        self._strict: dict[str, str] = {}
        for key, spec in raw.items():
            spec = spec or {}
            key = str(key)
            name = spec.get("name") or key.replace("-", " ").title()
            self.skills[key] = Skill(key=key, name=name, category=spec.get("category", "domain"))
            if not spec.get("ambiguous"):
                self._alias[_norm(key)] = key
            for a in spec.get("aliases") or []:
                self._alias[_norm(str(a))] = key
            for a in spec.get("cs") or []:
                self._cs[str(a)] = key
            for a in spec.get("strict") or []:
                self._strict[str(a)] = key
        self._ci_re = self._compile(self._alias.keys(), ignore_case=True)
        self._cs_re = self._compile(self._cs.keys(), ignore_case=False)
        self._strict_re = self._compile(self._strict.keys(), ignore_case=False)

    @staticmethod
    def _compile(tokens, *, ignore_case: bool) -> re.Pattern[str] | None:
        toks = sorted(set(tokens), key=len, reverse=True)
        if not toks:
            return None
        alts = []
        for t in toks:
            parts = [re.escape(p) for p in t.split(" ")]
            alts.append(r"[\s\-_]+".join(parts) if ignore_case else r"\s+".join(parts))
        # left boundary: not preceded by a word char / + / # ; right boundary: not followed by word char / + / #
        # or by '.word' (so "react" does not match inside "react.native-foo", but "react." at sentence end is fine)
        pat = r"(?<![\w+#])(?:" + "|".join(alts) + r")(?![\w+#]|\.\w)"
        return re.compile(pat, re.IGNORECASE if ignore_case else 0)

    # ------------------------------------------------------------------ public API
    def canonical(self, tag: str) -> str | None:
        """Canonical key for a tag/alias, or None if unknown."""
        n = _norm(tag)
        if n in self._alias:
            return self._alias[n]
        # exact canonical key (covers ambiguous skills whose key is not an alias)
        slug = slugify(tag)
        if slug in self.skills:
            return slug
        return None

    def normalize_tag(self, tag: str) -> str:
        """Canonical key when known, otherwise a lower-case slug."""
        tag = tag.strip()
        if not tag:
            return ""
        return self.canonical(tag) or slugify(tag)

    def is_skill(self, tag: str) -> bool:
        return tag in self.skills

    def display(self, key: str) -> str:
        sk = self.skills.get(key)
        return sk.name if sk else key.replace("-", " ").title()

    def extract(self, text: str) -> list[str]:
        """Canonical skills mentioned in `text`, sorted alphabetically."""
        return sorted(self.extract_counts(text))

    def extract_counts(self, text: str) -> dict[str, int]:
        found: dict[str, int] = {}
        if not text:
            return found
        if self._ci_re is not None:
            for m in self._ci_re.finditer(text):
                key = self._alias.get(_norm(m.group(0)))
                if key:
                    found[key] = found.get(key, 0) + 1
        if self._cs_re is not None:
            for m in self._cs_re.finditer(text):
                key = self._cs.get(re.sub(r"\s+", " ", m.group(0)))
                if key:
                    found[key] = found.get(key, 0) + 1
        if self._strict_re is not None:
            for line in text.splitlines():
                n_sep = len(_LIST_SEP_RE.findall(line))
                if n_sep < 2 and not (n_sep == 1 and ":" in line):
                    continue  # not list-like ("Grade: C" must not become the C language)
                for m in self._strict_re.finditer(line):
                    a, b = m.start(), m.end()
                    before = line[:a].rstrip()
                    after = line[b:].lstrip()
                    ok_before = not before or before[-1] in _SEPARATORS + ":("
                    ok_after = not after or after[0] in _SEPARATORS + ")"
                    if ok_before and ok_after:
                        key = self._strict[m.group(0)]
                        found[key] = found.get(key, 0) + 1
        return found


@lru_cache(maxsize=1)
def get_taxonomy(path: Path | None = None) -> Taxonomy:
    p = path or SKILLS_PATH
    try:
        raw = yaml.safe_load(p.read_text(encoding="utf-8")) or {}
        return Taxonomy(raw.get("skills") or {})
    except Exception as e:  # noqa: BLE001 - a broken yaml must not take the app down
        log.warning("could not load skills taxonomy %s: %s", p, e)
        return Taxonomy({})


def extract_skills(text: str) -> list[str]:
    return get_taxonomy().extract(text)


def normalize_tag(tag: str) -> str:
    return get_taxonomy().normalize_tag(tag)


def normalize_tags(tags: list[str], *, limit: int | None = None) -> list[str]:
    """Canonicalize + de-duplicate (order preserved)."""
    out: list[str] = []
    seen: set[str] = set()
    for t in tags:
        n = normalize_tag(t)
        if n and n not in seen:
            seen.add(n)
            out.append(n)
    return out[:limit] if limit else out


def display_name(key: str) -> str:
    return get_taxonomy().display(key)
