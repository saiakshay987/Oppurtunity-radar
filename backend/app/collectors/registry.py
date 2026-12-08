"""List of enabled collector instances. Agent A appends here, e.g. `DevpostCollector()`."""
from __future__ import annotations

from .base import Collector

COLLECTORS: list[Collector] = []


def get_collectors(keys: list[str] | None = None) -> list[Collector]:
    if not keys:
        return [c for c in COLLECTORS if c.enabled]
    wanted = set(keys)
    return [c for c in COLLECTORS if c.key in wanted]
