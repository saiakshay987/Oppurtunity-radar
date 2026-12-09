"""SQLite engine + session helpers.

The engine lives in a module global so tests (and `use_database`) can swap it; always go through
`new_session()` / `get_session()` / `get_engine()` instead of importing `engine` by value.
"""
from __future__ import annotations

import logging
from collections.abc import Iterator
from pathlib import Path

from sqlalchemy import Engine, event, inspect, text
from sqlmodel import Session, SQLModel, create_engine

from .config import settings

log = logging.getLogger("oppradar.db")


def _make_engine(path: Path) -> Engine:
    eng = create_engine(
        f"sqlite:///{path.as_posix()}",
        connect_args={"check_same_thread": False, "timeout": 30},
    )

    @event.listens_for(eng, "connect")
    def _sqlite_pragmas(dbapi_conn, _record) -> None:  # pragma: no cover - trivial
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    return eng


engine: Engine = _make_engine(settings.db_path)


def get_engine() -> Engine:
    return engine


def use_database(path: Path) -> Engine:
    """Point the app at another SQLite file (tests). Returns the new engine."""
    global engine
    old = engine
    engine = _make_engine(path)
    old.dispose()
    return engine


def _add_missing_columns() -> None:
    """Tiny forward-only migration: `create_all` never alters existing tables, so ADD any new columns."""
    insp = inspect(engine)
    with engine.begin() as conn:
        for table in SQLModel.metadata.sorted_tables:
            if not insp.has_table(table.name):
                continue
            have = {c["name"] for c in insp.get_columns(table.name)}
            for col in table.columns:
                if col.name in have:
                    continue
                ddl = col.type.compile(dialect=engine.dialect)
                default = ""
                if col.default is not None and getattr(col.default, "is_scalar", False):
                    arg = col.default.arg
                    default = f" DEFAULT {int(arg)}" if isinstance(arg, (bool, int)) else (
                        " DEFAULT '" + str(arg).replace("'", "''") + "'" if isinstance(arg, str) else ""
                    )
                conn.execute(text(f'ALTER TABLE "{table.name}" ADD COLUMN "{col.name}" {ddl}{default}'))
                log.info("migrated: added column %s.%s", table.name, col.name)


def init_db() -> None:
    from . import models  # noqa: F401  (register tables)

    SQLModel.metadata.create_all(engine)
    _add_missing_columns()


def new_session() -> Session:
    """A fresh Session on the current engine (use as a context manager)."""
    return Session(engine)


def get_session() -> Iterator[Session]:
    """FastAPI dependency."""
    with Session(engine) as session:
        yield session
