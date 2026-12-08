"""Calendar export (deadlines of saved/applied/oa/interview items)."""
from datetime import timedelta

from fastapi import APIRouter
from fastapi.responses import Response

from ..mock_data import now_utc, store
from ..schemas import OpportunityWithMatch, Status, to_utc

router = APIRouter(prefix="/export", tags=["export"])

EXPORT_STATUSES = {Status.saved, Status.applied, Status.oa, Status.interview}


def _ics_escape(s: str) -> str:
    return s.replace("\\", "\\\\").replace(";", "\;").replace(",", "\\,").replace("\r", "").replace("\n", "\\n")


def _fold(line: str) -> str:
    """RFC 5545 line folding at 75 octets."""
    b = line.encode("utf-8")
    if len(b) <= 75:
        return line
    parts, cur = [], b""
    for ch in line:
        e = ch.encode("utf-8")
        if len(cur) + len(e) > (75 if not parts else 74):
            parts.append(cur.decode("utf-8"))
            cur = b""
        cur += e
    parts.append(cur.decode("utf-8"))
    return "\r\n ".join(parts)


def build_ics(items: list[OpportunityWithMatch]) -> str:
    fmt = "%Y%m%dT%H%M%SZ"
    stamp = now_utc().strftime(fmt)
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//OppRadar//EN", "CALSCALE:GREGORIAN", "X-WR-CALNAME:OppRadar deadlines"]
    for o in items:
        if o.deadline is None or o.state.status not in EXPORT_STATUSES:
            continue
        dl = to_utc(o.deadline)
        desc = f"Score {o.match.score}. " + " · ".join(o.match.reasons) + f"\n{o.url}"
        lines += [
            "BEGIN:VEVENT",
            f"UID:{o.id}@oppradar",
            f"DTSTAMP:{stamp}",
            f"DTSTART:{dl.strftime(fmt)}",
            f"DTEND:{(dl + timedelta(minutes=30)).strftime(fmt)}",
            f"SUMMARY:{_ics_escape(f'[{o.type.value}] {o.title} — {o.org} (deadline)')}",
            f"URL:{o.url}",
            f"DESCRIPTION:{_ics_escape(desc)}",
            "BEGIN:VALARM",
            "ACTION:DISPLAY",
            "TRIGGER:-P1D",
            f"DESCRIPTION:{_ics_escape(o.title + ' closes tomorrow')}",
            "END:VALARM",
            "END:VEVENT",
        ]
    lines.append("END:VCALENDAR")
    return "\r\n".join(_fold(l) for l in lines) + "\r\n"


@router.get("/calendar.ics")
def calendar_ics() -> Response:
    return Response(
        content=build_ics(list(store().items.values())),
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="oppradar.ics"'},
    )
