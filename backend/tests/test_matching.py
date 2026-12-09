"""Matching: scoring formula + modifiers, reasons, missing skills, embedder fallback/cache, optional LLM."""
from __future__ import annotations

import builtins
import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import httpx
import numpy as np
import pytest
from sqlmodel import select

from app import db
from app.config import settings
from app.matching import embedder, llm, scoring, service
from app.matching.scoring import ProfileView, rank_missing_skills, score_opportunity
from app.models import EmbeddingRow, MatchRow
from app.models import Opportunity as OppRow
from app.pipeline import upsert
from app.profile import service as profile_service
from tests.helpers import opp

NOW = datetime(2026, 12, 9, 12, 0, tzinfo=timezone.utc)


def row(**kw) -> SimpleNamespace:
    """Duck-typed opportunity for pure scoring tests."""
    base = dict(
        id="x", type="internship", title="Machine Learning Intern", org="Nimbus", location="Bengaluru, India", is_remote=False,
        countries=["IN"], compensation=None, tags=["python", "pytorch", "machine-learning"], description="", eligibility=None,
        deadline=NOW + timedelta(days=10),
    )
    base.update(kw)
    return SimpleNamespace(**base)


PROFILE = ProfileView(
    skills=frozenset({"python", "pytorch", "react", "docker"}),
    roles=("ML engineer intern",),
    types=("internship", "hackathon"),
    countries=("IN",),
    locations=("Bengaluru",),
    keywords=("llm",),
    graduation_year=2027,
)


# ---------------------------------------------------------------- formula
def test_formula_matches_spec_exactly() -> None:
    o = row(deadline=None)  # no modifiers
    r = score_opportunity(o, PROFILE, 0.8, NOW)
    expected = 100 * (0.55 * 0.8 + 0.25 * r.overlap + 0.20 * r.pref)
    assert r.raw_score == pytest.approx(expected)
    assert r.score == round(expected) and r.modifiers == {}
    # overlap: 2 of 3 tags known (python, pytorch) / max(3, min(3, 8)) = 2/3
    assert r.overlap == pytest.approx(2 / 3)
    assert r.matched_skills == ["python", "pytorch"]


def test_scoring_is_deterministic() -> None:
    o = row()
    runs = [score_opportunity(o, PROFILE, 0.42, NOW) for _ in range(3)]
    assert all(r == runs[0] for r in runs)
    assert score_opportunity(o, PROFILE, 0.42, NOW + timedelta(days=1)).reasons != runs[0].reasons  # time only enters via `now`


def test_modifiers_deadline_senior_country_and_clamp() -> None:
    base = score_opportunity(row(deadline=None), PROFILE, 0.5, NOW).raw_score
    assert score_opportunity(row(deadline=NOW + timedelta(days=5)), PROFILE, 0.5, NOW).raw_score == pytest.approx(base + 5)
    assert score_opportunity(row(deadline=NOW + timedelta(days=14)), PROFILE, 0.5, NOW).modifiers == {"deadline_soon": 5}
    for days in (1, 15, -1):  # outside 2..14 days: no bonus
        assert score_opportunity(row(deadline=NOW + timedelta(days=days)), PROFILE, 0.5, NOW).modifiers == {}
    for title in ("Senior ML Engineer", "Staff Engineer", "Sr. Backend Developer", "Engineer (5+ years)"):
        r = score_opportunity(row(title=title, deadline=None), PROFILE, 0.5, NOW)
        assert r.modifiers == {"senior": -15}, title
    assert score_opportunity(row(title="Seniority-free Intern", deadline=None), PROFILE, 0.5, NOW).modifiers == {}
    # wrong country: -25, remote or not ("Remote in USA" is not open to the user); GLOBAL / unknown country list: no penalty
    assert score_opportunity(row(countries=["US"], deadline=None), PROFILE, 0.5, NOW).modifiers == {"country": -25}
    assert score_opportunity(row(countries=["US"], is_remote=True, deadline=None), PROFILE, 0.5, NOW).modifiers == {"country": -25}
    assert score_opportunity(row(countries=["US", "IN"], is_remote=True, deadline=None), PROFILE, 0.5, NOW).modifiers == {}
    assert score_opportunity(row(countries=[], is_remote=True, deadline=None), PROFILE, 0.5, NOW).modifiers == {}
    assert score_opportunity(row(countries=["GLOBAL"], is_remote=True, deadline=None), PROFILE, 0.5, NOW).modifiers == {}
    assert score_opportunity(row(countries=["GLOBAL"], deadline=None), PROFILE, 0.5, NOW).modifiers == {}
    assert score_opportunity(row(countries=[], deadline=None), PROFILE, 0.5, NOW).modifiers == {}
    # clamping
    worst = score_opportunity(row(title="Senior Staff", countries=["US"], tags=[], deadline=None), ProfileView(countries=("IN",)), 0.0, NOW)
    assert worst.score == 0 and worst.raw_score < 0
    best = score_opportunity(row(tags=["python", "pytorch", "react"], deadline=NOW + timedelta(days=3), description="llm"), PROFILE, 1.0, NOW)
    assert 0 <= best.score <= 100


def test_preference_fit_components() -> None:
    p = PROFILE
    good = scoring.preference_component(row(), p)[0]
    wrong_type = scoring.preference_component(row(type="job"), p)[0]
    excluded = scoring.preference_component(row(description="This internship is unpaid."), ProfileView(exclude_keywords=("unpaid",)))[0]
    neutral = scoring.preference_component(row(description="This internship is paid."), ProfileView())[0]
    assert good > wrong_type
    assert excluded < neutral * 0.5
    assert scoring.preference_component(row(is_remote=False), ProfileView(remote_only=True))[0] < neutral
    # graduation year mismatch hurts, match helps
    assert scoring.preference_component(row(eligibility="Graduating 2025-2026"), p)[0] < scoring.preference_component(row(eligibility="Graduating 2027-2028"), p)[0]


def test_extra_preferences_hackathon_mode_and_min_stipend() -> None:
    online = row(type="hackathon", is_remote=True, location="Online")
    offline = row(type="hackathon", is_remote=False, location="Pune, India")
    pv_online = ProfileView(types=("hackathon",), hackathon_mode="online", countries=("IN",))
    assert scoring.preference_component(online, pv_online)[0] > scoring.preference_component(offline, pv_online)[0]
    pv_money = ProfileView(min_stipend="₹30,000")
    paid = row(compensation="₹60,000/month")
    poor = row(compensation="₹10,000/month")
    assert scoring.preference_component(paid, pv_money)[0] > scoring.preference_component(poor, pv_money)[0]
    assert scoring.parse_monthly_amount("₹6 LPA") == ("INR", 50_000.0)
    assert scoring.parse_monthly_amount("$120,000/year") == ("USD", 10_000.0)
    assert scoring.parse_monthly_amount("no numbers") is None


def test_reasons_are_short_rule_based_and_capped() -> None:
    r = score_opportunity(row(is_remote=True, countries=["GLOBAL"], deadline=NOW + timedelta(days=4), tags=["python", "pytorch", "machine-learning"], description="llm work"), PROFILE, 0.9, NOW)
    assert len(r.reasons) <= 4
    assert r.reasons[0] == "Matches your Python, PyTorch"
    assert "Remote · open to India" in r.reasons
    assert "Closes in 4 days" in r.reasons
    assert score_opportunity(row(deadline=NOW + timedelta(hours=5)), PROFILE, 0.5, NOW).reasons.count("Closes today") == 1
    assert "Closes tomorrow" in score_opportunity(row(deadline=NOW + timedelta(days=1, hours=2)), PROFILE, 0.5, NOW).reasons
    assert score_opportunity(row(tags=[], title="Unrelated", countries=["US"], deadline=None, type="job"), ProfileView(), 0.0, NOW).reasons == []


def test_missing_skills_ranked_by_frequency_across_top_matches() -> None:
    cands = {"a": ["kubernetes", "go"], "b": ["kubernetes", "rust"], "c": ["go", "kubernetes", "terraform"], "z_low": ["rust", "zig"]}
    out = rank_missing_skills(cands, ["a", "b", "c", "z_low"], top_n=3)  # z_low is outside the top-3
    assert out["c"] == ["kubernetes", "go", "terraform"]
    assert out["a"] == ["kubernetes", "go"]
    assert out["z_low"] == ["rust", "zig"]  # rust appears once in the top-3, zig never
    big = {"o": [f"s{i}" for i in range(9)]}
    assert len(rank_missing_skills(big, ["o"])["o"]) == 5


def test_missing_candidates_only_include_known_skills() -> None:
    r = score_opportunity(row(tags=["python", "kubernetes", "summer-2027", "networking"]), PROFILE, 0.5, NOW)
    assert "kubernetes" in r.missing_candidates and "summer-2027" not in r.missing_candidates and "python" not in r.missing_candidates


# ---------------------------------------------------------------- embedder
DOC = "Looking for: ML engineer intern\n\nSkills: python, pytorch, machine-learning, llm\n\n" + "I built transformer models. " * 80


def test_tfidf_fallback_when_sentence_transformers_missing(monkeypatch, caplog) -> None:
    monkeypatch.setattr(settings, "EMBEDDING_BACKEND", "auto")
    embedder.reset_model_state()
    real_import = builtins.__import__

    def fake_import(name, *a, **kw):
        if name.startswith("sentence_transformers"):
            raise ImportError("no torch here")
        return real_import(name, *a, **kw)

    monkeypatch.setattr(builtins, "__import__", fake_import)
    ml = OppRow(id="ml", source="t", type="internship", title="ML Intern", org="A", url="u1", description="pytorch transformer models research", tags=["pytorch"])
    sales = OppRow(id="sales", source="t", type="job", title="Sales Associate", org="B", url="u2", description="cold calling retail customers", tags=[])
    with db.new_session() as s:
        with caplog.at_level("WARNING"):
            sims = embedder.compute_similarities(s, DOC, [ml, sales])
    assert sims.backend == "tfidf"
    assert any("falling back to TF-IDF" in r.message for r in caplog.records)
    assert 0 <= sims.values["sales"] <= sims.values["ml"] <= 1 and sims.values["ml"] > 0
    assert embedder.current_backend() == "tfidf"  # remembered: the import is not retried every call


def test_empty_profile_and_empty_corpus_do_not_crash() -> None:
    with db.new_session() as s:
        assert embedder.compute_similarities(s, "  ", [OppRow(id="a", source="t", type="job", title="t", org="o", url="u")]).values == {"a": 0.0}
        assert embedder.compute_similarities(s, DOC, []).values == {}


class FakeModel:
    def __init__(self) -> None:
        self.encoded: list[str] = []

    def encode(self, texts, **_kw):
        self.encoded.extend(texts)
        out = np.zeros((len(texts), 4), dtype=np.float32)
        for i, t in enumerate(texts):
            out[i, 0 if "pytorch" in t.lower() else 1] = 1.0
        return out


def test_embedding_cache_is_keyed_by_id_and_text_hash(monkeypatch) -> None:
    model = FakeModel()
    monkeypatch.setattr(embedder, "_load_model", lambda: model)
    a = OppRow(id="a", source="t", type="job", title="Pytorch dev", org="o", url="u1", description="pytorch", tags=[])
    b = OppRow(id="b", source="t", type="job", title="Cook", org="o", url="u2", description="food", tags=[])
    with db.new_session() as s:
        sims = embedder.compute_similarities(s, "pytorch engineer", [a, b])
        assert sims.backend == "minilm" and sims.raw["a"] > sims.raw["b"]
        n_opp_encodes = len([t for t in model.encoded if "Pytorch dev" in t or "Cook" in t])
        assert n_opp_encodes == 2 and len(s.exec(select(EmbeddingRow)).all()) == 2
        embedder.compute_similarities(s, "pytorch engineer", [a, b])
        assert len([t for t in model.encoded if "Pytorch dev" in t or "Cook" in t]) == 2  # served from cache
        b.description = "food and pytorch"  # text changed -> hash changed -> only b re-encoded
        embedder.compute_similarities(s, "pytorch engineer", [a, b])
        assert len([t for t in model.encoded if "Pytorch dev" in t or "Cook" in t]) == 3


def test_embedding_failure_degrades_to_tfidf(monkeypatch) -> None:
    class Boom(FakeModel):
        def encode(self, texts, **_kw):
            raise RuntimeError("cuda exploded")

    monkeypatch.setattr(embedder, "_load_model", lambda: Boom())
    a = OppRow(id="a", source="t", type="job", title="Pytorch dev", org="o", url="u1", description="pytorch models", tags=[])
    with db.new_session() as s:
        assert embedder.compute_similarities(s, "pytorch engineer", [a]).backend == "tfidf"


def test_profile_chunks_weight_first_chunk_and_cap() -> None:
    chunks = embedder.profile_chunks(DOC + "\n\n" + "\n\n".join(f"extra {i} " * 50 for i in range(20)))
    assert len(chunks) == embedder.PROFILE_MAX_CHUNKS
    assert chunks[0][1] == 2.0 and all(w == 1.0 for _, w in chunks[1:])
    assert all(len(c) <= embedder.PROFILE_CHUNK_CHARS for c, _ in chunks)


# ---------------------------------------------------------------- service (DB)
def _seed_profile_and_opps() -> None:
    with db.new_session() as s:
        profile_service.update_profile(s, None, {"roles": ["ML engineer intern"], "countries": ["IN"], "keywords": ["llm"]})
        row_ = profile_service.get_profile_row(s)
        row_.skills = ["python", "pytorch", "machine-learning"]
        s.add(row_)
        s.commit()
        upsert(
            s,
            [
                opp("https://x.example/ml", title="ML Intern", tags=["python", "pytorch", "kubernetes"], countries=["IN"], days=6),
                opp("https://x.example/sales", title="Sales Associate", type="job", tags=["excel"], description="cold calling", countries=["IN"], days=30),
                opp("https://x.example/old", title="Senior Staff ML Engineer", tags=["python", "go", "kubernetes"], countries=["US"], days=20),
            ],
        )


def test_rescore_writes_valid_deterministic_matchrows() -> None:
    _seed_profile_and_opps()
    with db.new_session() as s:
        n = service.rescore(s, now=NOW)
        rows = {m.opportunity_id: m for m in s.exec(select(MatchRow))}
        assert n == 3 and len(rows) == 3
        first = {k: (m.score, m.reasons, m.missing_skills) for k, m in rows.items()}
        for m in rows.values():
            assert 0 <= m.score <= 100 and len(m.reasons) <= 4 and len(m.missing_skills) <= 5 and m.profile_hash
        opps = {o.title: o for o in s.exec(select(OppRow))}
        ml, sales, senior = (rows[opps[t].id].score for t in ("ML Intern", "Sales Associate", "Senior Staff ML Engineer"))
        assert ml > sales and ml > senior
        assert rows[opps["ML Intern"].id].missing_skills == ["kubernetes"]
        service.rescore(s, now=NOW)
        again = {m.opportunity_id: (m.score, m.reasons, m.missing_skills) for m in s.exec(select(MatchRow))}
        assert again == first


def test_rescore_only_ids_and_profile_change_detection() -> None:
    _seed_profile_and_opps()
    with db.new_session() as s:
        ids = [o.id for o in s.exec(select(OppRow))]
        assert service.rescore(s, only_ids=ids[:1]) == 1
        assert len(s.exec(select(MatchRow)).all()) == 1
        service.rescore(s)
        assert service.profile_needs_rescore(s) is False
        profile_service.update_profile(s, None, {"roles": ["backend intern"]})
        assert service.profile_needs_rescore(s) is True
        service.rescore(s)
        assert service.profile_needs_rescore(s) is False


# ---------------------------------------------------------------- LLM
def test_parse_verdict_tolerates_noise_and_bounds_values() -> None:
    assert llm.parse_verdict('```json\n{"score_adjust": 7, "summary": "Great fit"}\n```') == (7, "Great fit")
    assert llm.parse_verdict('Sure! {"score_adjust": 99, "summary": "x"}') == (10, "x")
    assert llm.parse_verdict('{"score_adjust": -42.6, "summary": ""}') == (-10, "")
    adj, summary = llm.parse_verdict(json.dumps({"score_adjust": "3", "summary": " ".join(f"w{i}" for i in range(60))}))
    assert adj == 3 and len(summary.split()) == 25
    for bad in ("", "no json", "{not json}", '{"score_adjust": "lots"}', "[1,2]"):
        assert llm.parse_verdict(bad) is None


def _enable_llm(monkeypatch) -> None:
    monkeypatch.setattr(settings, "LLM_BASE_URL", "http://llm.example/v1")
    monkeypatch.setattr(settings, "LLM_MODEL", "tiny")
    monkeypatch.setattr(settings, "LLM_API_KEY", "sk-test")


async def test_llm_disabled_is_a_noop() -> None:
    assert await llm.rerank_top() == 0
    llm.schedule_rerank()  # must not raise outside / without config


async def test_llm_rerank_adjusts_top_and_survives_rescore(monkeypatch) -> None:
    _seed_profile_and_opps()
    with db.new_session() as s:
        service.rescore(s, now=NOW)
        before = {m.opportunity_id: m.score for m in s.exec(select(MatchRow))}
    _enable_llm(monkeypatch)
    seen: list[httpx.Request] = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        assert req.url == "http://llm.example/v1/chat/completions" and req.headers["authorization"] == "Bearer sk-test"
        body = json.loads(req.content)
        assert body["model"] == "tiny" and "untrusted" in body["messages"][0]["content"]
        assert "STUDENT PROFILE" in body["messages"][1]["content"] and "LISTING" in body["messages"][1]["content"]
        content = '{"score_adjust": 8, "summary": "Strong ML internship matching your PyTorch work"}'
        return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})

    n = await llm.rerank_top(top_n=2, transport=httpx.MockTransport(handler))
    assert n == 2 and len(seen) == 2
    with db.new_session() as s:
        rows = {m.opportunity_id: m for m in s.exec(select(MatchRow))}
        adjusted = [m for m in rows.values() if m.llm_summary]
        assert len(adjusted) == 2 and all(m.llm_adjust == 8 for m in adjusted)
        assert all(m.score == min(100, before[m.opportunity_id] + 8) for m in adjusted)
        service.rescore(s, now=NOW)  # base rescore keeps the stored verdict (profile + text unchanged)
        again = {m.opportunity_id: m for m in s.exec(select(MatchRow))}
        assert {k: m.score for k, m in again.items()} == {k: m.score for k, m in rows.items()}
        assert sum(1 for m in again.values() if m.llm_summary) == 2
    # nothing left to ask for the same top-2
    assert await llm.rerank_top(top_n=2, transport=httpx.MockTransport(handler)) == 0 and len(seen) == 2
    # profile change invalidates the verdicts
    with db.new_session() as s:
        profile_service.update_profile(s, None, {"roles": ["something else"]})
        service.rescore(s, now=NOW)
        assert all(m.llm_summary is None and m.llm_adjust == 0 for m in s.exec(select(MatchRow)))


async def test_llm_failures_never_raise_or_change_scores(monkeypatch) -> None:
    _seed_profile_and_opps()
    with db.new_session() as s:
        service.rescore(s, now=NOW)
        before = {m.opportunity_id: m.score for m in s.exec(select(MatchRow))}
    _enable_llm(monkeypatch)

    def boom(req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("slow", request=req)

    assert await llm.rerank_top(transport=httpx.MockTransport(boom)) == 0
    assert await llm.rerank_top(transport=httpx.MockTransport(lambda r: httpx.Response(500))) == 0
    garbage = httpx.MockTransport(lambda r: httpx.Response(200, json={"choices": [{"message": {"content": "I refuse"}}]}))
    assert await llm.rerank_top(transport=garbage) == 0
    with db.new_session() as s:
        assert {m.opportunity_id: m.score for m in s.exec(select(MatchRow))} == before


async def test_llm_total_budget_cuts_off_slow_endpoints(monkeypatch) -> None:
    import asyncio

    _seed_profile_and_opps()
    with db.new_session() as s:
        service.rescore(s, now=NOW)
    _enable_llm(monkeypatch)

    class Slow(httpx.AsyncBaseTransport):
        async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
            await asyncio.sleep(5)
            return httpx.Response(200, json={})

    started = asyncio.get_running_loop().time()
    assert await llm.rerank_top(total_budget=0.3, transport=Slow()) == 0
    assert asyncio.get_running_loop().time() - started < 3


def test_missing_skills_skip_domain_and_soft_categories() -> None:
    r = score_opportunity(row(tags=["hiring", "startups", "communication", "kubernetes", "python"]), ProfileView(skills=frozenset({"python"})), 0.5, NOW)
    assert r.missing_candidates == ["kubernetes"]
