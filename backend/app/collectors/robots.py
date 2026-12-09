"""Small robots.txt parser with `*` / `$` wildcard support and longest-match precedence (RFC 9309).

`urllib.robotparser` treats `*` inside a path literally, which mis-evaluates rules such as
`Allow: /api/public/*` + `Disallow: /api/*` (Unstop). PoliteClient.allowed() uses this instead.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from urllib.parse import urlsplit


@dataclass
class _Rule:
    allow: bool
    pattern: str
    regex: re.Pattern[str]

    @property
    def specificity(self) -> int:
        return len(self.pattern.rstrip("$"))


def _compile(pattern: str) -> re.Pattern[str]:
    anchored = pattern.endswith("$")
    body = pattern[:-1] if anchored else pattern
    rx = "".join(".*" if ch == "*" else re.escape(ch) for ch in body)
    return re.compile("^" + rx + ("$" if anchored else ""))


@dataclass
class Robots:
    groups: dict[str, list[_Rule]] = field(default_factory=dict)
    disallow_all: bool = False

    @classmethod
    def parse(cls, text: str) -> "Robots":
        groups: dict[str, list[_Rule]] = {}
        agents: list[str] = []
        in_rules = False
        for raw in text.splitlines():
            line = raw.split("#", 1)[0].strip()
            if ":" not in line:
                continue
            key, _, value = line.partition(":")
            key, value = key.strip().lower(), value.strip()
            if key == "user-agent":
                if in_rules:  # a new group starts after the previous group's rules
                    agents, in_rules = [], False
                agents.append(value.lower())
                groups.setdefault(value.lower(), [])
            elif key in ("allow", "disallow") and agents:
                in_rules = True
                if value == "":  # "Disallow:" (empty) = allow everything; "Allow:" (empty) = no-op
                    continue
                rule = _Rule(allow=(key == "allow"), pattern=value, regex=_compile(value))
                for a in agents:
                    groups[a].append(rule)
        return cls(groups=groups)

    @classmethod
    def deny_all(cls) -> "Robots":
        return cls(disallow_all=True)

    def can_fetch(self, user_agent: str, url: str) -> bool:
        if self.disallow_all:
            return False
        token = user_agent.split("/", 1)[0].split()[0].lower() if user_agent else ""
        rules = self.groups.get(token)
        if rules is None:
            # the longest agent token that is a substring of ours, else "*"
            match = [a for a in self.groups if a != "*" and a and a in user_agent.lower()]
            rules = self.groups[max(match, key=len)] if match else self.groups.get("*", [])
        parts = urlsplit(url)
        path = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
        best: _Rule | None = None
        for r in rules:
            if r.regex.match(path):
                if best is None or r.specificity > best.specificity or (
                    r.specificity == best.specificity and r.allow and not best.allow
                ):
                    best = r
        return True if best is None else best.allow
