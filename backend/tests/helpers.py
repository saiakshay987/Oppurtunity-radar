"""Shared test helpers: tiny PDF writer, opportunity builders, fake collectors."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.collectors.base import Collector, RawItem, make_id
from app.schemas import DeadlineSource, Opportunity, OppType


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


# ---------------------------------------------------------------- PDF
def _esc(s: str) -> str:
    return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def make_pdf(pages: list[list[tuple[int, int, str]]]) -> bytes:
    """Minimal valid PDF (Helvetica). Each page is a list of (x, y, text) lines, y measured from the bottom."""
    objs: list[bytes] = []

    def add(body: str | bytes) -> int:
        objs.append(body if isinstance(body, bytes) else body.encode("latin-1"))
        return len(objs)

    add("<< /Type /Catalog /Pages 2 0 R >>")  # 1
    kids_placeholder = len(objs) + 1  # 2 = pages
    add("")  # patched below
    font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")  # 3
    page_ids: list[int] = []
    for lines in pages:
        stream = "\n".join(f"BT /F1 10 Tf {x} {y} Td ({_esc(t)}) Tj ET" for x, y, t in lines).encode("latin-1", "replace")
        cid = add(b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream")
        pid = add(
            f"<< /Type /Page /Parent {kids_placeholder} 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 {font} 0 R >> >> /Contents {cid} 0 R >>"
        )
        page_ids.append(pid)
    objs[kids_placeholder - 1] = (
        f"<< /Type /Pages /Kids [{' '.join(f'{p} 0 R' for p in page_ids)}] /Count {len(page_ids)} >>".encode()
    )
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, body in enumerate(objs, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n".encode() + b"0000000000 65535 f \n"
    for off in offsets:
        out += f"{off:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(out)


def column(lines: list[str], x: int = 50, top: int = 740, step: int = 16) -> list[tuple[int, int, str]]:
    return [(x, top - i * step, t) for i, t in enumerate(lines)]


RESUME_LINES = [
    "Demo Student",
    "demo@example.com | github.com/demo-dev-fake",
    "SUMMARY",
    "Final-year student interested in machine learning and backend systems.",
    "EDUCATION",
    "B.Tech in Computer Science, Example Institute of Technology",
    "2023 - 2027",
    "TECHNICAL SKILLS",
    "Languages: Python, C++, Go, SQL, TypeScript",
    "Frameworks: PyTorch, FastAPI, React, Node.js, Docker",
    "PROJECTS",
    "RAG Chatbot | FastAPI, PyTorch, LangChain",
    "- Built a retrieval augmented generation chatbot over 10k documents.",
    "- Deployed with Docker on AWS.",
    "Expense Tracker - React",
    "- Full-stack app with React, TypeScript and PostgreSQL.",
    "EXPERIENCE",
    "Software Intern, Fake Co",
    "- Wrote REST APIs with Flask and Redis.",
]


def resume_pdf() -> bytes:
    return make_pdf([column(RESUME_LINES)])


# ---------------------------------------------------------------- opportunities
def opp(
    url: str = "https://jobs.example.com/1",
    *,
    title: str = "Machine Learning Intern",
    org: str = "Nimbus Labs (Fake Co)",
    type: OppType = OppType.internship,
    source: str = "fake",
    tags: list[str] | None = None,
    days: float | None = 10,
    description: str = "Work on ranking models with Python and PyTorch.",
    **kw,
) -> Opportunity:
    deadline = kw.pop("deadline", utcnow() + timedelta(days=days) if days is not None else None)
    return Opportunity(
        id=make_id(url),
        source=source,
        type=type,
        title=title,
        org=org,
        url=url,
        description=description,
        tags=tags if tags is not None else ["python", "pytorch", "machine-learning"],
        deadline=deadline,
        deadline_source=kw.pop("deadline_source", DeadlineSource.explicit if deadline else DeadlineSource.none),
        fetched_at=utcnow(),
        **kw,
    )


class FakeCollector(Collector):
    key = "fake"
    name = "Fake source"
    type = "mixed"

    def __init__(self, items: list[Opportunity] | None = None, *, key: str = "fake", fail: str | None = None, enabled: bool = True) -> None:
        self.__dict__["key"] = key
        self.items = items or []
        self.fail = fail
        self.enabled = enabled

    async def fetch(self, client) -> list[RawItem]:
        if self.fail:
            raise RuntimeError(self.fail)
        return [RawItem(source=self.key, data={"i": i}) for i in range(len(self.items))]

    def normalize(self, raw: RawItem) -> Opportunity | None:
        return self.items[raw.data["i"]]
