"""DB rows -> contract schemas."""
from __future__ import annotations

from ..models import MatchRow, Opportunity, UserState
from ..schemas import Match, OpportunityWithMatch
from ..schemas import UserState as UserStateOut

_OPP_FIELDS = (
    "id", "source", "type", "title", "org", "org_logo", "url", "description", "location", "is_remote", "countries",
    "compensation", "tags", "posted_at", "deadline", "deadline_source", "starts_at", "ends_at", "eligibility", "fetched_at",
)


def to_api(opp: Opportunity, match: MatchRow | None, state: UserState | None) -> OpportunityWithMatch:
    data = {f: getattr(opp, f) for f in _OPP_FIELDS}
    contact = opp.contact or None
    data["contact"] = contact if contact and any(contact.values()) else None
    data["countries"] = list(opp.countries or [])
    data["tags"] = list(opp.tags or [])
    data["match"] = (
        Match(
            score=int(min(100, max(0, match.score))),
            reasons=list(match.reasons or [])[:4],
            missing_skills=list(match.missing_skills or [])[:5],
            llm_summary=match.llm_summary,
        )
        if match is not None
        else Match(score=0, reasons=[], missing_skills=[], llm_summary=None)
    )
    data["state"] = (
        UserStateOut(status=state.status, notes=state.notes or "", updated_at=state.updated_at)  # type: ignore[arg-type]
        if state is not None
        else UserStateOut()
    )
    return OpportunityWithMatch.model_validate(data)
