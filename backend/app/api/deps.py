"""Shared helpers for routers."""
from __future__ import annotations

from enum import Enum
from typing import TypeVar

from fastapi import HTTPException

E = TypeVar("E", bound=Enum)


def parse_csv_enum(value: str | None, enum_cls: type[E], param: str) -> list[E] | None:
    """Parse `a,b,c` into enum members; 422 with a string detail on bad values."""
    if value is None or value.strip() == "":
        return None
    out: list[E] = []
    for part in value.split(","):
        part = part.strip()
        if not part:
            continue
        try:
            out.append(enum_cls(part))
        except ValueError:
            allowed = ", ".join(m.value for m in enum_cls)
            raise HTTPException(status_code=422, detail=f"query.{param}: '{part}' is not one of: {allowed}")
    return out or None
