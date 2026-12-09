"""Pipeline: normalize, dedupe, upsert, collect_all, and full refresh runs with fake collectors."""
from __future__ import annotations

from datetime import timedelta

import pytest
from sqlmodel import select

from app import db, pipeline
from app.collectors import registry
from app.collectors.base import PoliteClient
from app.models import AppMeta, MatchRow, RefreshRun, SourceStatus, UserState
from app.models import Opportunity as OppRow
from app.schemas import Contact, DeadlineSource, OppType, RunStatus, SourceRunStatus
from tests.helpers import FakeCollector, opp, utcnow


@pytest.fixture
def registered(monkeypatch):
    """Replace the collector registry content for one test."""

    def _set(*collectors) -> None:
        monkeypatch.setattr(registry, "COLLECTORS", list(collectors))

    return _set


# ---------------------------------------------------------------- normalize
def test_normalize_cleans_item() -> None:
    raw = opp(
        "https://a.example/1",
        title="  ML Intern ",
        tags=["Machine Learning", "NodeJS", "machine-learning"],
        countries=["in", "IN", " us "],
        contact=Contact(),
        deadline=None,
        deadline_source=DeadlineSource.explicit,
    ).model_copy(update={"description": "x" * 5000})  # model_copy skips validation, like a sloppy collector might
    n = pipeline.normalize(raw)
    assert n is not None
    assert n.title == "ML Intern" and len(n.description) == 4000
    assert n.tags[:2] == ["machine-learning", "node"] and len(set(n.tags)) == len(n.tags)
    assert n.countries == ["IN", "US"]
    assert n.contact is None
    assert n.deadline is None and n.deadline_source == DeadlineSource.none  # none <=> null deadline
    with_deadline = pipeline.normalize(opp("https://a.example/2", deadline_source=DeadlineSource.none))
    assert with_deadline is not None and with_deadline.deadline_source == DeadlineSource.inferred
    assert pipeline.normalize(opp("https://a.example/3", title="  ")) is None


def test_normalize_adds_skills_from_text_when_tags_sparse_and_repairs_bad_id() -> None:
    n = pipeline.normalize(opp("https://a.example/4", tags=[], description="We use Kubernetes, Terraform and PyTorch daily.").model_copy(update={"id": "nope"}))
    assert n is not None and {"kubernetes", "terraform", "pytorch"} <= set(n.tags)
    assert len(n.id) == 40 and n.id != "nope"


# ---------------------------------------------------------------- dedupe
def test_dedupe_same_id_keeps_richer_and_unions() -> None:
    a = opp("https://a.example/x", tags=["python"], countries=["IN"], deadline_source=DeadlineSource.inferred, location=None)
    b = opp("https://a.example/x?utm_source=feed", tags=["go"], countries=["US"], description="A much longer and richer description " * 5, location="Pune")
    b = b.model_copy(update={"id": a.id, "deadline_source": DeadlineSource.explicit})
    out = pipeline.dedupe([a, b])
    assert len(out) == 1
    assert out[0].deadline_source == DeadlineSource.explicit  # explicit beats inferred
    assert set(out[0].tags) == {"python", "go"} and set(out[0].countries) == {"IN", "US"}
    assert out[0].location == "Pune"


def test_dedupe_fuzzy_same_org_title_and_guards() -> None:
    base = dict(org="Nimbus Labs (Fake Co)", type=OppType.internship)
    a = opp("https://greenhouse.example/1", title="Machine Learning Intern - Summer 2027", source="greenhouse", **base)
    b = opp("https://aggregator.example/zz", title="Machine Learning Intern – Summer 2027", source="rss", location="Pune", description="Longer text " * 30, **base)
    different_role = opp("https://greenhouse.example/2", title="Frontend Engineer Intern", **base)
    other_org = opp("https://other.example/1", title="Machine Learning Intern - Summer 2027", org="Other Org", type=OppType.internship)
    other_type = opp("https://hack.example/1", title="Machine Learning Intern - Summer 2027", org="Nimbus Labs (Fake Co)", type=OppType.hackathon)
    out = pipeline.dedupe([a, b, different_role, other_org, other_type])
    assert [o.url for o in out] == [b.url, different_role.url, other_org.url, other_type.url]  # b is richer than a
    # same title in two different cities is two postings
    pune = opp("https://x.example/p", title="Software Engineer Intern", location="Pune, India", **base)
    delhi = opp("https://x.example/d", title="Software Engineer Intern", location="Delhi, India", **base)
    assert len(pipeline.dedupe([pune, delhi])) == 2
    # ...unless one of them is remote
    remote = opp("https://x.example/r", title="Software Engineer Intern", is_remote=True, **base)
    assert len(pipeline.dedupe([pune, remote])) == 1


def test_dedupe_is_stable_and_idempotent() -> None:
    items = [opp(f"https://s.example/{i}", title=f"Role number {i}", org=f"Org {i % 3}") for i in range(12)]
    once = pipeline.dedupe(items)
    assert [o.id for o in once] == [o.id for o in items]
    assert [o.id for o in pipeline.dedupe(once)] == [o.id for o in once]


# ---------------------------------------------------------------- store
def test_upsert_inserts_updates_and_never_touches_user_state() -> None:
    a, b = opp("https://s.example/a", title="A role"), opp("https://s.example/b", title="B role")
    with db.new_session() as s:
        assert pipeline.store(s, [a, b]) == (2, 0)
        first_seen = s.get(OppRow, a.id).first_seen_at
        s.add(UserState(opportunity_id=a.id, status="applied", notes="mine"))
        s.commit()
        assert pipeline.store(s, [a, b]) == (0, 0)  # identical content: nothing changed
        changed = a.model_copy(update={"title": "A role (updated)", "tags": ["rust"]})
        assert pipeline.store(s, [changed, opp("https://s.example/c", title="C role")]) == (1, 1)
        s.expire_all()
        row = s.get(OppRow, a.id)
        assert row.title == "A role (updated)" and row.tags == ["rust"] and row.first_seen_at == first_seen
        st = s.get(UserState, a.id)
        assert st.status == "applied" and st.notes == "mine"
        assert row.deadline is not None and row.deadline.tzinfo is not None  # aware UTC round trip


# ---------------------------------------------------------------- collect_all
async def test_collect_all_isolates_failures_and_reports_progress(tmp_path) -> None:
    good = FakeCollector([opp("https://g.example/1")], key="good")
    bad = FakeCollector(key="bad", fail="HTTP 503 after 2 retries")

    class Crashy(FakeCollector):
        async def collect(self, client):  # violates the never-raise contract on purpose
            raise ValueError("boom")

    progress: list[str] = []
    async with PoliteClient(cache_dir=tmp_path) as client:
        out = await pipeline.collect_all([good, bad, Crashy(key="crashy")], client, lambda k, r: progress.append(f"{k}:{r.status.value}"))
    assert out["good"][1].status == SourceRunStatus.ok and out["good"][1].count == 1 and len(out["good"][0]) == 1
    assert out["bad"][0] == [] and out["bad"][1].status == SourceRunStatus.error and "503" in out["bad"][1].error
    assert out["crashy"][1].status == SourceRunStatus.error and "boom" in out["crashy"][1].error
    assert sorted(progress) == ["bad:error", "crashy:error", "good:ok"]


# ---------------------------------------------------------------- run_refresh
def _new_run() -> str:
    with db.new_session() as s:
        rid = pipeline.create_run(s)
    assert rid
    return rid


async def test_run_refresh_end_to_end_with_fake_collector(registered) -> None:
    items = [
        opp("https://f.example/ml", title="ML Intern", tags=["python", "pytorch"], countries=["IN"], days=5),
        opp("https://f.example/ml?utm_campaign=x", title="ML Intern", tags=["python", "pytorch"], countries=["IN"], days=5),  # same canonical URL
        opp("https://f.example/past", title="Expired Hackathon", type=OppType.hackathon, days=-3),
        opp("https://f.example/rolling", title="Rolling Job", type=OppType.job, days=None),
    ]
    registered(FakeCollector(items, key="fake"), FakeCollector(key="broken", fail="HTTP 500"))
    rid = _new_run()
    run = await pipeline.run_refresh(rid)
    assert run.status == RunStatus.done  # one source failing does not fail the run
    assert run.per_source["fake"].status == SourceRunStatus.ok and run.per_source["fake"].count == 4 and run.per_source["fake"].new == 3
    assert run.per_source["broken"].status == SourceRunStatus.error and run.per_source["broken"].error == "RuntimeError: HTTP 500"
    assert run.new_count == 3 and run.finished_at is not None
    with db.new_session() as s:
        opps = s.exec(select(OppRow)).all()
        assert len(opps) == 3  # deduped; the expired one is kept
        assert len(s.exec(select(MatchRow)).all()) == 3  # scored
        assert any(o.deadline and o.deadline < utcnow() for o in opps)
        sources = {r.key: r for r in s.exec(select(SourceStatus))}
        assert sources["fake"].last_count == 4 and sources["fake"].last_error is None and sources["fake"].last_run
        assert sources["broken"].last_error == "RuntimeError: HTTP 500" and sources["broken"].last_count == 0
        assert s.get(AppMeta, pipeline.LAST_REFRESH_KEY).value
    # second run: nothing new, nothing duplicated
    run2 = await pipeline.run_refresh(_new_run())
    assert run2.new_count == 0 and run2.per_source["fake"].new == 0
    with db.new_session() as s:
        assert len(s.exec(select(OppRow)).all()) == 3


async def test_run_refresh_selected_sources_and_disabled_collectors(registered) -> None:
    a = FakeCollector([opp("https://a.example/1", title="Alpha Intern")], key="a")
    b = FakeCollector([opp("https://b.example/1", title="Bravo Research Fellow")], key="b")
    off = FakeCollector([opp("https://off.example/1", title="Zulu Hackathon Host")], key="off", enabled=False)
    registered(a, b, off)
    run = await pipeline.run_refresh(_new_run(), ["b"])
    assert set(run.per_source) == {"b"} and run.new_count == 1
    run = await pipeline.run_refresh(_new_run())  # all enabled; the disabled one is reported as skipped
    assert run.per_source["off"].status == SourceRunStatus.skipped
    assert run.per_source["a"].new == 1 and run.per_source["b"].new == 0
    with db.new_session() as s:
        assert {o.source for o in s.exec(select(OppRow))} == {"fake"}  # FakeCollector items carry source="fake"


async def test_run_refresh_fails_only_when_every_source_failed(registered) -> None:
    registered(FakeCollector(key="x", fail="down"), FakeCollector(key="y", fail="down"))
    run = await pipeline.run_refresh(_new_run())
    assert run.status == RunStatus.failed
    registered()  # no collectors at all: a no-op run is "done"
    assert (await pipeline.run_refresh(_new_run())).status == RunStatus.done


async def test_run_refresh_never_raises_and_marks_run_failed(registered, monkeypatch) -> None:
    registered(FakeCollector([opp("https://a.example/1")]))

    def explode(*_a, **_k):
        raise RuntimeError("db on fire")

    monkeypatch.setattr(pipeline, "upsert", explode)
    run = await pipeline.run_refresh(_new_run())
    assert run.status == RunStatus.failed
    with db.new_session() as s:
        assert "db on fire" in s.exec(select(RefreshRun)).one().error


async def test_single_run_at_a_time_and_stale_run_cleanup() -> None:
    with db.new_session() as s:
        first = pipeline.create_run(s)
        assert first and pipeline.create_run(s) is None  # second one is refused (-> HTTP 409)
    await pipeline.scheduled_refresh()  # skipped silently because `first` is still queued
    assert pipeline.mark_stale_runs() == 1
    with db.new_session() as s:
        run = s.get(RefreshRun, first)
        assert run.status == "failed" and "restarted" in run.error
        assert pipeline.create_run(s)  # free again


async def test_scheduled_refresh_runs_and_refresh_due(registered) -> None:
    registered(FakeCollector([opp("https://s.example/1")]))
    assert pipeline.refresh_is_due()  # never refreshed
    await pipeline.scheduled_refresh()
    assert not pipeline.refresh_is_due()
    with db.new_session() as s:
        meta = s.get(AppMeta, pipeline.LAST_REFRESH_KEY)
        meta.value = (utcnow() - timedelta(hours=7)).strftime("%Y-%m-%dT%H:%M:%SZ")
        s.add(meta)
        s.commit()
    assert pipeline.refresh_is_due()  # older than REFRESH_INTERVAL_HOURS (6)


def test_registry_import_failure_yields_no_collectors(monkeypatch) -> None:
    import importlib

    def broken(name, *a, **k):
        raise ImportError("agent A's module is broken")

    monkeypatch.setattr(importlib, "import_module", broken)
    assert pipeline.select_collectors(None) == ([], [])


# ---------------------------------------------------------------- one shared client per run
async def test_one_polite_client_is_shared_by_every_collector(registered) -> None:
    seen: list[int] = []

    class Spy(FakeCollector):
        async def fetch(self, client):
            seen.append(id(client))
            return await super().fetch(client)

    registered(Spy([opp("https://a.example/1")], key="a"), Spy([opp("https://b.example/1")], key="b"), Spy([opp("https://c.example/1")], key="c"))
    await pipeline.run_refresh(_new_run())
    assert len(seen) == 3 and len(set(seen)) == 1


# ---------------------------------------------------------------- cross-run dedupe
def test_reconcile_folds_new_url_into_stored_row_and_keeps_user_state() -> None:
    stored = opp("https://boards.example/acme/1", title="Machine Learning Intern (Summer 2027)", org="Acme", source="greenhouse", days=None)
    with db.new_session() as s:
        pipeline.store(s, [stored])
        s.add(UserState(opportunity_id=stored.id, status="saved", notes="keep me"))
        s.commit()
        other_url = opp("https://acme.example/careers?gh_jid=1", title="Machine Learning Intern (Summer 2027)", org="ACME", source="simplify",
                        compensation="$50/hr", days=7)
        out, folded = pipeline.reconcile_with_db(s, [other_url])
        assert folded == 1 and len(out) == 1
        assert (out[0].id, out[0].url, out[0].source) == (stored.id, stored.url, "greenhouse")
        assert out[0].compensation == "$50/hr" and out[0].deadline is not None  # enriched from the newer copy
        pipeline.store(s, out)
        s.expire_all()
        assert len(list(s.exec(select(OppRow)))) == 1
        assert s.get(UserState, stored.id).notes == "keep me"


def test_reconcile_guards_keep_distinct_postings_apart() -> None:
    with db.new_session() as s:
        pipeline.store(s, [
            opp("https://x.example/1", title="Software Intern (Summer 2026)", org="Acme", location="Pune, India", days=None),
            opp("https://x.example/2", title="Research Intern", org="Acme", type=OppType.internship, location="Pune, India", days=None),
        ])
        candidates = [
            opp("https://y.example/1", title="Software Intern (Summer 2027)", org="Acme", location="Pune, India"),  # other year
            opp("https://y.example/2", title="Software Intern (Summer 2026)", org="Acme", location="Berlin, Germany"),  # other city
            opp("https://y.example/3", title="Software Intern (Summer 2026)", org="Acme", type=OppType.job, location="Pune, India"),  # other type
            opp("https://y.example/4", title="Software Intern (Summer 2026)", org="Other Co", location="Pune, India"),  # other org
        ]
        out, folded = pipeline.reconcile_with_db(s, candidates)
        assert folded == 0 and [o.id for o in out] == [c.id for c in candidates]


def test_reconcile_skips_rows_that_are_themselves_in_the_batch() -> None:
    a = opp("https://x.example/a", title="Backend Intern", org="Acme", days=None)
    b = opp("https://x.example/b", title="Backend Intern", org="Acme", days=None)
    with db.new_session() as s:
        pipeline.store(s, [a])
        out, folded = pipeline.reconcile_with_db(s, [a, b])  # `a` is re-fetched this run -> an independent posting
        assert folded == 0 and len(out) == 2


async def test_full_run_dedupes_against_previous_run(registered) -> None:
    first = opp("https://boards.example/acme/9", title="Data Intern", org="Acme", source="a", days=None)
    registered(FakeCollector([first], key="a"))
    await pipeline.run_refresh(_new_run())
    second = opp("https://acme.example/jobs/data-intern", title="Data Intern", org="Acme", source="b", days=6)
    registered(FakeCollector([second], key="b"))  # source A is down this run; B has the same posting under another URL
    run = await pipeline.run_refresh(_new_run())
    with db.new_session() as s:
        rows = list(s.exec(select(OppRow)))
    assert [r.id for r in rows] == [first.id] and run.new_count == 0 and rows[0].deadline is not None


# ---------------------------------------------------------------- dedupe guards found with real data
def test_dedupe_keeps_roles_that_differ_by_one_word() -> None:
    a = opp("https://j.example/a", title="Software Engineering Intern, Frontend (Summer 2027)", org="Notion", location="New York, New York", days=None)
    b = opp("https://j.example/b", title="Software Engineering Intern, iOS (Summer 2027)", org="Notion", location="New York, New York", days=None)
    assert len(pipeline.dedupe([a, b])) == 2


def test_dedupe_merges_punctuation_plural_and_city_alias_variants() -> None:
    a = opp("https://j.example/a", title="HVP/Certification Engineer Intern", org="Aptiv", location="Kanata, Ottawa, ON, Canada", days=None)
    b = opp("https://j.example/b", title="HVP Certification Engineer Intern", org="Aptiv", location="Kanata, Ottawa, ON, Canada", days=None)
    c = opp("https://j.example/c", title="Software Engineer Intern (Summer 2027)", org="Notion", source="ashby", location="San Francisco, California", days=None)
    d = opp("https://j.example/d", title="Software Engineer Intern (Summer 2027)", org="Notion", source="simplify", location="SF; NYC", days=None)
    assert len(pipeline.dedupe([a, b])) == 1
    assert len(pipeline.dedupe([c, d])) == 1
    e = opp("https://j.example/e", title="Software Engineer Intern (Summer 2027)", org="Notion", location="Austin, Texas", days=None)
    assert len(pipeline.dedupe([c, e])) == 2
