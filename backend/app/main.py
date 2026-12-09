"""FastAPI entrypoint: `uvicorn app.main:app --reload` from backend/."""
from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import __version__
from .api import export, health, opportunities, profile, refresh, sources, stats
from .config import settings
from . import db
from .db import init_db

log = logging.getLogger("oppradar")


def _start_scheduler():
    """APScheduler job that runs the refresh pipeline every REFRESH_INTERVAL_HOURS.

    Never started in fixture mode (USE_FIXTURES=true) or when ENABLE_SCHEDULER=false.
    """
    if settings.USE_FIXTURES or not settings.ENABLE_SCHEDULER:
        return None
    from apscheduler.schedulers.asyncio import AsyncIOScheduler

    from .pipeline import scheduled_refresh

    sched = AsyncIOScheduler(timezone="UTC")
    sched.add_job(scheduled_refresh, "interval", hours=settings.REFRESH_INTERVAL_HOURS, id="refresh", max_instances=1, coalesce=True)
    sched.start()
    return sched


_startup_tasks: set[asyncio.Task] = set()


def _spawn(coro) -> None:
    task = asyncio.get_running_loop().create_task(coro)
    _startup_tasks.add(task)
    task.add_done_callback(_startup_tasks.discard)


async def _startup_work() -> None:
    """Background catch-up after boot: refresh if the DB is older than the interval, rescore if the profile changed."""
    from . import pipeline
    from .matching.service import profile_needs_rescore

    try:
        collectors, _ = await asyncio.to_thread(pipeline.select_collectors, None)
        if settings.ENABLE_SCHEDULER and collectors and await asyncio.to_thread(pipeline.refresh_is_due):
            log.info("DB is older than %sh: running a startup refresh", settings.REFRESH_INTERVAL_HOURS)
            await pipeline.scheduled_refresh()
        else:
            def _stale() -> bool:
                with db.new_session() as s:
                    return profile_needs_rescore(s)

            if await asyncio.to_thread(_stale):
                await pipeline.rescore_async()
    except Exception as e:  # noqa: BLE001 - a startup catch-up must never kill the server
        log.warning("startup catch-up failed: %s: %s", type(e).__name__, e)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    if settings.USE_FIXTURES:
        from .seed import seed_fixtures

        with db.new_session() as s:
            n = seed_fixtures(s)
        log.info("fixture mode: seeded %d mock opportunities into %s", n, settings.db_path.name)
    else:
        from . import pipeline

        pipeline.mark_stale_runs()
    sched = _start_scheduler()
    if not settings.USE_FIXTURES:
        _spawn(_startup_work())
    try:
        yield
    finally:
        if sched is not None:
            sched.shutdown(wait=False)


app = FastAPI(title="OppRadar", version=__version__, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---- error format: always {"detail": str}
@app.exception_handler(StarletteHTTPException)
async def _http_exc(_req: Request, exc: StarletteHTTPException) -> JSONResponse:
    return JSONResponse({"detail": str(exc.detail)}, status_code=exc.status_code, headers=getattr(exc, "headers", None))


@app.exception_handler(RequestValidationError)
async def _validation_exc(_req: Request, exc: RequestValidationError) -> JSONResponse:
    parts = []
    for err in exc.errors():
        loc = ".".join(str(p) for p in err.get("loc", ()))
        parts.append(f"{loc}: {err.get('msg', 'invalid')}")
    return JSONResponse({"detail": "; ".join(parts) or "Invalid request"}, status_code=422)


@app.exception_handler(Exception)
async def _unhandled(_req: Request, exc: Exception) -> JSONResponse:
    log.exception("Unhandled error", exc_info=exc)
    return JSONResponse({"detail": "Internal server error"}, status_code=500)


for r in (health, profile, opportunities, refresh, stats, sources, export):
    app.include_router(r.router, prefix="/api")
