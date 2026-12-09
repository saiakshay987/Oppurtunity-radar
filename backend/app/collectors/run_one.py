"""Run one collector live and print what it returned (manual testing).

    python -m app.collectors.run_one devpost
    python -m app.collectors.run_one greenhouse --samples 5 --no-cache
    python -m app.collectors.run_one --list
"""
from __future__ import annotations

import argparse
import asyncio
import sys
import time
from collections import Counter

from .base import PoliteClient
from .registry import COLLECTORS


async def run(key: str, samples: int, use_cache: bool) -> int:
    matches = [c for c in COLLECTORS if c.key == key]
    if not matches:
        print(f"unknown collector {key!r}; known: {', '.join(c.key for c in COLLECTORS)}", file=sys.stderr)
        return 2
    c = matches[0]
    if not c.enabled:
        print(f"note: {key} is disabled (enabled=False) - running it anyway for diagnosis")
    t0 = time.time()
    async with PoliteClient(use_cache=use_cache) as client:
        items, err = await c.collect(client)
    dt = time.time() - t0
    print(f"{c.key}: {len(items)} items in {dt:.1f}s" + (f"  ERROR: {err}" if err else ""))
    if not items:
        return 1 if err else 0
    print("  by type:", dict(Counter(i.type.value for i in items)))
    print(
        f"  with deadline: {sum(1 for i in items if i.deadline)}  remote: {sum(1 for i in items if i.is_remote)}"
        f"  with contact: {sum(1 for i in items if i.contact)}  with tags: {sum(1 for i in items if i.tags)}"
        f"  countries: {dict(Counter(c for i in items for c in i.countries).most_common(6))}"
    )
    errs = getattr(c, "last_errors", None)
    if errs:
        print(f"  {len(errs)} sub-source failures, e.g. {dict(list(errs.items())[:3])}")
    step = max(1, len(items) // max(samples, 1))
    for i in items[::step][:samples]:
        print("  ---")
        print(f"  [{i.type.value}] {i.title}  @ {i.org}")
        print(f"  url:        {i.url}")
        print(f"  location:   {i.location}  remote={i.is_remote}  countries={i.countries}")
        print(f"  deadline:   {i.deadline} ({i.deadline_source.value})   comp: {i.compensation}")
        print(f"  tags:       {i.tags}")
        print(f"  contact:    {i.contact.model_dump(exclude_none=True) if i.contact else None}")
        print(f"  desc:       {i.description[:140]!r}")
    return 0


def main() -> None:
    for stream in (sys.stdout, sys.stderr):  # Windows consoles default to cp1252; sources contain emoji / rupee signs
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("key", nargs="?", help="collector key")
    ap.add_argument("--samples", type=int, default=3)
    ap.add_argument("--no-cache", action="store_true", help="bypass the 1h disk cache")
    ap.add_argument("--list", action="store_true")
    a = ap.parse_args()
    if a.list or not a.key:
        for c in COLLECTORS:
            print(f"{c.key:12s} {'enabled ' if c.enabled else 'DISABLED'}  {c.name}")
        return
    sys.exit(asyncio.run(run(a.key, a.samples, not a.no_cache)))


if __name__ == "__main__":
    main()
