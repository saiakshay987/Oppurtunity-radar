"""TODO(B-core/A-collectors): build from collectors.registry + SourceStatus table."""
from fastapi import APIRouter

from ..mock_data import store
from ..schemas import SourceList

router = APIRouter(tags=["sources"])


@router.get("/sources", response_model=SourceList)
def list_sources() -> SourceList:
    return SourceList(items=store().sources())
