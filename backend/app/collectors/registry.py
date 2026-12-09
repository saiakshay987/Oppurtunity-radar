"""List of collector instances (owner: Agent A). `get_collectors()` returns the enabled ones.

A collector is disabled by setting `enabled = False` on its class, with the reason in docs/progress/A-collectors.md.
"""
from __future__ import annotations

from .ashby import AshbyCollector
from .base import Collector
from .devfolio import DevfolioCollector
from .devpost import DevpostCollector
from .greenhouse import GreenhouseCollector
from .hn_hiring import HNHiringCollector
from .lever import LeverCollector
from .luma import LumaCollector
from .mlh import MLHCollector
from .simplify import SimplifyCollector
from .unstop import UnstopCollector

COLLECTORS: list[Collector] = [
    GreenhouseCollector(),
    LeverCollector(),
    AshbyCollector(),
    SimplifyCollector(),
    HNHiringCollector(),
    DevpostCollector(),
    MLHCollector(),
    UnstopCollector(),
    DevfolioCollector(),
    LumaCollector(),
]


def get_collectors(keys: list[str] | None = None) -> list[Collector]:
    if not keys:
        return [c for c in COLLECTORS if c.enabled]
    wanted = set(keys)
    return [c for c in COLLECTORS if c.key in wanted]
