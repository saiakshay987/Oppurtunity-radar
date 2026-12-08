"""Opportunities endpoints. Currently served from fixtures (USE_FIXTURES=true).

TODO(B-core): when USE_FIXTURES is false, query the DB (Opportunity + MatchRow + UserState).
"""
from fastapi import APIRouter, HTTPException, Query

from ..mock_data import store
from ..schemas import OpportunityList, OpportunityWithMatch, OppType, SortKey, StateUpdate, Status
from .deps import parse_csv_enum

router = APIRouter(prefix="/opportunities", tags=["opportunities"])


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
) -> OpportunityList:
    items, total = store().query(
        types=parse_csv_enum(type, OppType, "type"),
        q=q,
        remote=remote,
        country=country,
        min_score=min_score,
        statuses=parse_csv_enum(status, Status, "status"),
        due_within_days=due_within_days,
        include_expired=include_expired,
        sort=sort,
        limit=limit,
        offset=offset,
    )
    return OpportunityList(items=items, total=total)


@router.get("/{opp_id}", response_model=OpportunityWithMatch)
def get_opportunity(opp_id: str) -> OpportunityWithMatch:
    o = store().get(opp_id)
    if o is None:
        raise HTTPException(status_code=404, detail="Opportunity not found")
    return o


@router.patch("/{opp_id}/state", response_model=OpportunityWithMatch)
def update_state(opp_id: str, body: StateUpdate) -> OpportunityWithMatch:
    o = store().update_state(opp_id, body.status, body.notes)
    if o is None:
        raise HTTPException(status_code=404, detail="Opportunity not found")
    return o
