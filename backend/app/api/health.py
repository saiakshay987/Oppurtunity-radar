from fastapi import APIRouter

from .. import __version__
from ..config import settings
from ..schemas import Health

router = APIRouter(tags=["health"])


@router.get("/health", response_model=Health)
def health() -> Health:
    return Health(status="ok", version=__version__, mock=settings.USE_FIXTURES)
