"""Opportunities endpoints (DB-backed): filters, sort, pagination, full-text q, state PATCH."""
from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import String, and_, case, cast, func, or_
from sqlmodel import Session, select

from ..db import get_session
from ..models import MatchRow, Opportunity, UserState, utcnow
from ..schemas import OpportunityList, OpportunityWithMatch, OppType, SortKey, StateUpdate, Status
from .deps import parse_csv_enum
from .serializers import to_api

router = APIRouter(prefix="/opportunities", tags=["opportunities"])


def _like_escape(s: str) -> str:
    return s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _status_col():
    return func.coalesce(UserState.status, "new")


def _base_query():
    return (
        select(Opportunity, MatchRow, UserState)
        .select_from(Opportunity)
        .outerjoin(MatchRow, MatchRow.opportunity_id == Opportunity.id)
        .outerjoin(UserState, UserState.opportunity_id == Opportunity.id)
    )


def _nulls_last(col):
    return case((col.is_(None), 1), else_=0)


@router.get("", response_model=OpportunityList)
def list_opportunities(
    type: str | None = Query(None, description="csv of OppType"),
    q: str | None = None,
    remote: bool | None = None,
    country: str | None = None,
    min_score: int = Query(0, ge=0, le=100),
    status: str | None = Query(None, description="csv of Status; default = all except hidden"),
    due_within_days: int | None = Query(None, ge=0),
    include_expired: bool = False,
    sort: SortKey = SortKey.score,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    session: Session = Depends(get_session),
) -> OpportunityList:
    types = parse_csv_enum(type, OppType, "type")
    statuses = parse_csv_enum(status, Status, "status")
    now = utcnow()

    conds = []
    if types:
        conds.append(Opportunity.type.in_([t.value for t in types]))  # type: ignore[attr-defined]
    if statuses:
        conds.append(_status_col().in_([s.value for s in statuses]))
    else:
        conds.append(_status_col() != Status.hidden.value)
    if remote is not None:
        conds.append(Opportunity.is_remote == remote)
    if country and country.strip():
        cc = country.strip().upper()
        countries_txt = cast(Opportunity.countries, String)
        conds.append(
            or_(
                countries_txt.like(f'%"{_like_escape(cc)}"%', escape="\\"),
                countries_txt.like('%"GLOBAL"%'),
                and_(Opportunity.is_remote.is_(True), countries_txt == "[]"),
            )
        )
    if min_score > 0:
        conds.append(func.coalesce(MatchRow.score, 0) >= min_score)
    if not include_expired:
        conds.append(or_(Opportunity.deadline.is_(None), Opportunity.deadline >= now))  # type: ignore[union-attr]
    if due_within_days is not None:
        conds.append(and_(Opportunity.deadline.is_not(None), Opportunity.deadline >= now, Opportunity.deadline <= now + timedelta(days=due_within_days)))  # type: ignore[union-attr]
    if q and q.strip():
        pat = f"%{_like_escape(q.strip().lower())}%"
        conds.append(
            or_(
                func.lower(Opportunity.title).like(pat, escape="\\"),
                func.lower(Opportunity.org).like(pat, escape="\\"),
                func.lower(Opportunity.description).like(pat, escape="\\"),
                func.lower(cast(Opportunity.tags, String)).like(pat, escape="\\"),
            )
        )

    if sort == SortKey.score:
        order = [func.coalesce(MatchRow.score, 0).desc(), _nulls_last(Opportunity.deadline), Opportunity.deadline.asc(), Opportunity.id]  # type: ignore[union-attr]
    elif sort == SortKey.deadline:
        order = [_nulls_last(Opportunity.deadline), Opportunity.deadline.asc(), Opportunity.id]  # type: ignore[union-attr]
    else:
        order = [_nulls_last(Opportunity.posted_at), Opportunity.posted_at.desc(), Opportunity.id]  # type: ignore[union-attr]

    base = _base_query().where(*conds)
    total = session.exec(select(func.count()).select_from(base.order_by(None).subquery())).one()
    rows = session.exec(base.order_by(*order).limit(limit).offset(offset)).all()
    return OpportunityList(items=[to_api(o, m, s) for o, m, s in rows], total=int(total))


def _get_one(session: Session, opp_id: str) -> OpportunityWithMatch | None:
    row = session.exec(_base_query().where(Opportunity.id == opp_id)).first()
    return to_api(*row) if row else None


@router.get("/{opp_id}", response_model=OpportunityWithMatch)
def get_opportunity(opp_id: str, session: Session = Depends(get_session)) -> OpportunityWithMatch:
    o = _get_one(session, opp_id)
    if o is None:
        raise HTTPException(status_code=404, detail="Opportunity not found")
    return o


@router.patch("/{opp_id}/state", response_model=OpportunityWithMatch)
def update_state(opp_id: str, body: StateUpdate, session: Session = Depends(get_session)) -> OpportunityWithMatch:
    if session.get(Opportunity, opp_id) is None:
        raise HTTPException(status_code=404, detail="Opportunity not found")
    state = session.get(UserState, opp_id) or UserState(opportunity_id=opp_id)
    if body.status is not None:
        state.status = body.status.value
    if body.notes is not None:
        state.notes = body.notes
    state.updated_at = utcnow()
    session.add(state)
    session.commit()
    o = _get_one(session, opp_id)
    assert o is not None
    return o
