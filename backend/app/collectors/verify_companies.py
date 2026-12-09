"""Verify / (re)build backend/data/companies.yaml.

    python -m app.collectors.verify_companies --candidates candidates.txt --out data/companies.yaml
    python -m app.collectors.verify_companies --recheck            # re-test the current companies.yaml, report dead ones

`candidates.txt` has one `Display Name|token` per line (`#` comments allowed). Every token is tried on the
Greenhouse, Lever and Ashby public APIs (<= 1 request/second per host, via PoliteClient). A company is kept on
the board where it has the most open postings; boards that answer 200 but list 0 postings are dropped.
"""
from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

import httpx
import yaml

from .base import PoliteClient
from .jobs_common import COMPANIES_FILE, load_companies

# list-only URLs (no description payload) keep verification cheap
CHECK_URLS = {
    "greenhouse": "https://boards-api.greenhouse.io/v1/boards/{token}/jobs",
    "lever": "https://api.lever.co/v0/postings/{token}?mode=json",
    "ashby": "https://api.ashbyhq.com/posting-api/job-board/{token}",
}


async def count_jobs(client: PoliteClient, board: str, token: str) -> int | None:
    """Number of open postings, or None if the board does not exist / errors."""
    try:
        data = await client.get_json(CHECK_URLS[board].format(token=token), cache=False)
    except (httpx.HTTPError, ValueError):
        return None
    if board == "lever":
        return len(data) if isinstance(data, list) else None
    jobs = data.get("jobs") if isinstance(data, dict) else None
    return len(jobs) if isinstance(jobs, list) else None


async def check_all(pairs: list[tuple[str, str, str]]) -> dict[tuple[str, str, str], int | None]:
    """pairs = [(name, board, token)] -> {(name, board, token): count|None}. One sequential lane per host."""
    results: dict[tuple[str, str, str], int | None] = {}
    async with PoliteClient(use_cache=False) as client:

        async def lane(board: str) -> None:
            for name, b, token in pairs:
                if b != board:
                    continue
                results[(name, b, token)] = await count_jobs(client, b, token)
                n = results[(name, b, token)]
                print(f"  {b:10s} {token:28s} {'-' if n is None else n}", file=sys.stderr, flush=True)

        await asyncio.gather(*(lane(b) for b in CHECK_URLS))
    return results


def read_candidates(path: Path) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.split("#", 1)[0].strip()
        if "|" in line:
            name, token = (x.strip() for x in line.split("|", 1))
            if name and token:
                out.append((name, token))
    return out


def best_per_company(results: dict[tuple[str, str, str], int | None], min_jobs: int = 1) -> list[dict[str, str | int]]:
    best: dict[str, tuple[int, str, str]] = {}
    order = {"greenhouse": 0, "ashby": 1, "lever": 2}
    for (name, board, token), n in results.items():
        if n is None or n < min_jobs:
            continue
        cur = best.get(name)
        if cur is None or n > cur[0] or (n == cur[0] and order[board] < order[cur[1]]):
            best[name] = (n, board, token)
    return [{"name": nm, "board": b, "token": t, "jobs": n} for nm, (n, b, t) in best.items()]


def write_yaml(rows: list[dict[str, str | int]], out: Path) -> None:
    lines = [
        "# Company job boards polled by the greenhouse / lever / ashby collectors (owner: Agent A).",
        "# Format: {name, board: greenhouse|lever|ashby, token, logo?}. `jobs` = open postings when last verified.",
        "# Re-verify with:  python -m app.collectors.verify_companies --recheck",
        "companies:",
    ]
    for r in sorted(rows, key=lambda r: (str(r["board"]), str(r["name"]).lower())):
        name = str(r["name"]).replace('"', '\\"')
        logo = f', logo: "{r["logo"]}"' if r.get("logo") else ""
        lines.append(f'  - {{name: "{name}", board: {r["board"]}, token: {r["token"]}, jobs: {r["jobs"]}{logo}}}')
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")


async def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--candidates", type=Path)
    ap.add_argument("--out", type=Path, default=COMPANIES_FILE)
    ap.add_argument("--recheck", action="store_true", help="re-test companies.yaml instead of trying candidates")
    args = ap.parse_args()
    if args.recheck:
        pairs = [(c.name, c.board, c.token) for c in load_companies()]
        res = await check_all(pairs)
        dead = [k for k, v in res.items() if not v]
        print(f"{len(pairs) - len(dead)}/{len(pairs)} boards alive")
        for name, b, t in dead:
            print(f"  DEAD  {name} ({b}/{t})")
        return
    if not args.candidates:
        ap.error("--candidates is required unless --recheck")
    cands = read_candidates(args.candidates)
    pairs = [(n, b, t) for n, t in cands for b in CHECK_URLS]
    print(f"checking {len(cands)} candidates x 3 boards = {len(pairs)} requests", file=sys.stderr)
    res = await check_all(pairs)
    rows = best_per_company(res)
    old = {(c.board, c.token): c for c in load_companies()}
    for r in rows:  # keep hand-added logos
        prev = old.get((str(r["board"]), str(r["token"])))
        if prev and prev.logo:
            r["logo"] = prev.logo
    write_yaml(rows, args.out)
    print(f"kept {len(rows)}/{len(cands)} companies -> {args.out}")


if __name__ == "__main__":
    asyncio.run(main())
