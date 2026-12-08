"""FastAPI entrypoint: `uvicorn app.main:app --reload` from backend/."""
from __future__ import annotations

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
from .db import init_db

log = logging.getLogger("oppradar")


def _start_scheduler():
    """APScheduler job that runs the refresh pipeline every REFRESH_INTERVAL_HOURS.

    Disabled until ENABLE_SCHEDULER=true (the pipeline is not implemented yet).
    """
    if not settings.ENABLE_SCHEDULER:
        return None
    from apscheduler.schedulers.asyncio import AsyncIOScheduler

    from .pipeline import scheduled_refresh

    sched = AsyncIOScheduler(timezone="UTC")
    sched.add_job(scheduled_refresh, "interval", hours=settings.REFRESH_INTERVAL_HOURS, id="refresh", max_instances=1, coalesce=True)
    sched.start()
    return sched


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    sched = _start_scheduler()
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
