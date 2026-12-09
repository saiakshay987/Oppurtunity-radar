"""Unit tests for app.collectors.extract / robots / jobs_common helpers (pure functions, no network)."""
from __future__ import annotations

from datetime import datetime, timezone

import pytest

from app.collectors import extract as ex
from app.collectors.jobs_common import is_internship, keep_job, load_companies
from app.collectors.robots import Robots
from app.schemas import DeadlineSource, OppType

NOW = datetime(2026, 12, 9, 6, 0, tzinfo=timezone.utc)
UA = "OppRadar/1.0 (personal, non-commercial)"


# ------------------------------------------------------------------ urls / ids
def test_canonical_url_strips_tracking_and_id_is_sha1() -> None:
    a = ex.canonical_url("HTTPS://Boards.Greenhouse.io/acme/jobs/1/?utm_source=x&gh_src=y&ref=z&source=q&keep=1#frag")
    assert a == "https://boards.greenhouse.io/acme/jobs/1?keep=1"
    assert ex.make_id("https://x.example/a/?utm_medium=1") == ex.make_id("https://X.example/a")
    assert len(ex.make_id("https://x.example/a")) == 40


# ------------------------------------------------------------------ html_to_text
def test_html_to_text_blocks_entities_and_truncation() -> None:
    t = ex.html_to_text("<div><p>Hello &amp; welcome</p><ul><li>one</li><li>two</li></ul>Tail<script>x()</script></div>")
    assert t == "Hello & welcome\n\n- one\n- two\nTail"  # paragraphs are separated by a blank line
    assert ex.html_to_text(None) == "" and ex.html_to_text("") == ""
    assert ex.html_to_text("a<br>b<p>c") == "a\nb\nc"  # HN-style bare <p>
    long = ex.html_to_text("word " * 2000)
    assert len(long) <= 4000 and long.endswith("…")
    assert len(ex.html_to_text("<p>x</p>" * 3000, max_len=None)) > 4000


def test_extract_links_decodes_entities() -> None:
    html = '<a href="https:&#x2F;&#x2F;acme.io&#x2F;jobs?a=1&amp;b=2" rel="nofollow">https://acme.io/…</a> <a href="/rel">x</a>'
    assert ex.extract_links(html) == ["https://acme.io/jobs?a=1&b=2"]


# ------------------------------------------------------------------ dates
def test_parse_dt_variants() -> None:
    assert ex.parse_dt("2026-12-01T22:56:24-05:00") == datetime(2026, 12, 2, 3, 56, 24, tzinfo=timezone.utc)
    assert ex.parse_dt("2026-12-10T12:30:00.000Z") == datetime(2026, 12, 10, 12, 30, tzinfo=timezone.utc)
    assert ex.parse_dt(1796140920) == datetime(2026, 12, 1, 16, 2, tzinfo=timezone.utc)
    assert ex.parse_dt(1796140920000) == datetime(2026, 12, 1, 16, 2, tzinfo=timezone.utc)
    assert ex.parse_dt("1796140920") == datetime(2026, 12, 1, 16, 2, tzinfo=timezone.utc)
    # late-night IST (what Unstop sends) is stored as UTC: 23:59 IST on 19 Dec = 18:29 UTC the same day
    assert ex.parse_dt("2026-12-19T23:59:00+05:30") == datetime(2026, 12, 19, 18, 29, tzinfo=timezone.utc)
    assert ex.parse_dt("2026-12-22T00:00:00+05:30") == datetime(2026, 12, 21, 18, 30, tzinfo=timezone.utc)  # IST midnight = previous UTC day
    assert ex.parse_dt(None) is None and ex.parse_dt("") is None and ex.parse_dt("not a date at all") is None


@pytest.mark.parametrize(
    "text,expected",
    [
        ("Apply by 20th December 2026 to be considered", datetime(2026, 12, 20, 23, 59, 59, tzinfo=timezone.utc)),
        ("Last date to apply: 2026-12-31", datetime(2026, 12, 31, 23, 59, 59, tzinfo=timezone.utc)),
        ("Application deadline - 15/01/2027", datetime(2027, 1, 15, 23, 59, 59, tzinfo=timezone.utc)),
        ("Deadline: Dec 20", datetime(2026, 12, 20, 23, 59, 59, tzinfo=timezone.utc)),
        ("Registrations close on Jan 5, 2027 11:59 PM IST", datetime(2027, 1, 5, 18, 29, tzinfo=timezone.utc)),
        ("Please apply by end of this month", datetime(2026, 12, 31, 23, 59, 59, tzinfo=timezone.utc)),
        ("applications close end of January", datetime(2027, 1, 31, 23, 59, 59, tzinfo=timezone.utc)),
        ("Registration deadline: 3rd Feb", datetime(2027, 2, 3, 23, 59, 59, tzinfo=timezone.utc)),
    ],
)
def test_find_deadline(text: str, expected: datetime) -> None:
    assert ex.find_deadline(text, NOW) == expected


@pytest.mark.parametrize("text", ["", "no dates here", "Deadline: March 3, 2019", "We were founded on 12 May 2015", "apply now!"])
def test_find_deadline_none(text: str) -> None:
    assert ex.find_deadline(text, NOW) is None


# ------------------------------------------------------------------ contacts
def test_find_contacts_deobfuscates_and_picks_careers_email() -> None:
    text = "Questions? ping founder [at] acme [dot] io or jobs (at) acme (dot) io. LinkedIn: https://www.linkedin.com/company/acme/?x=1"
    c = ex.find_contacts(text)
    assert c is not None
    assert c.email == "jobs@acme.io"
    assert c.linkedin == "https://www.linkedin.com/company/acme"
    assert ex.find_contacts("write to hr at foo dot com").email == "hr@foo.com"  # type: ignore[union-attr]


def test_find_contacts_website_excludes_apply_link_and_ats_hosts() -> None:
    text = "Apply https://boards.greenhouse.io/x/1 or https://jobs.acme.io/apply/7. About us: https://acme.io/about?utm_source=hn"
    c = ex.find_contacts(text, exclude_urls=["https://jobs.acme.io/apply/7"])
    assert c is not None and c.website == "https://acme.io/about"
    assert ex.find_contacts("nothing useful, just words") is None
    assert ex.find_contacts("mail no-reply@acme.io") is None


# ------------------------------------------------------------------ remote / countries
@pytest.mark.parametrize(
    "text,expected",
    [
        ("Remote - India", True), ("Work from home", True), ("Fully remote (US)", True), ("WFH", True),
        ("No remote, onsite only", False), ("Bengaluru (hybrid)", False), ("remote sensing engineer", False),
        ("not a remote role", False), ("", False),
    ],
)
def test_detect_remote(text: str, expected: bool) -> None:
    assert ex.detect_remote(text) is expected


@pytest.mark.parametrize(
    "text,expected",
    [
        ("Bengaluru, Karnataka, India", ["IN"]), ("Pune", ["IN"]), ("Mumbai / Bangalore", ["IN"]),
        ("San Francisco, CA | Seattle, WA", ["US"]), ("NYC", ["US"]), ("Remote (US)", ["US"]),
        ("Remote - Worldwide", ["GLOBAL"]), ("Toronto, ON", ["CA"]), ("London, UK", ["GB"]),
        ("Berlin, Germany", ["DE"]), ("Singapore", ["SG"]), ("Atlantis", []), ("", []),
    ],
)
def test_detect_countries(text: str, expected: list[str]) -> None:
    assert ex.detect_countries(text) == expected


def test_detect_countries_us_state_names_and_misc_places_seen_in_real_data() -> None:
    assert ex.detect_countries("North Carolina") == ["US"]
    assert ex.detect_countries("Florida; Georgia") == ["US"]
    assert ex.detect_countries("LA") == ["US"]
    assert ex.detect_countries("Doha, Qatar") == ["QA"] and ex.detect_countries("Belgrade") == ["RS"]
    assert ex.detect_countries("Pune, Maharashtra") == ["IN"]  # state names must not leak into other countries


def test_detect_countries_multiple_and_never_uses_the_word_us() -> None:
    assert ex.detect_countries("Bengaluru, India | London, UK") == ["IN", "GB"]
    assert ex.detect_countries("join us in making things") == []


# ------------------------------------------------------------------ tags / compensation
def test_extract_tags_normalizes_and_respects_ambiguity() -> None:
    tags = ex.extract_tags("We use Python, PyTorch and machine learning with C++ and Node.js.")
    assert {"python", "pytorch", "machine-learning", "c++"} <= set(tags)
    assert all(t == t.lower() for t in tags)
    # "go to market" / "swift reply" must not tag Go / Swift
    plain = ex.extract_tags("Our go to market team gives a swift reply and a ruby ring")
    assert not ({"go", "swift", "ruby"} & set(plain))
    assert len(ex.extract_tags("python " * 5 + "java rust Rust kotlin scala sql react docker aws gcp azure", limit=3)) == 3


@pytest.mark.parametrize(
    "text,expected",
    [
        ("Annual Salary: $300,000 - $405,000 USD plus equity", "$300,000 - $405,000"),
        ("Monthly Stipend: ₹21,000", "₹21,000"),
        ("CTC up to ₹12 LPA", "₹12 LPA"),
        ("stipend of Rs. 15,000 per month", "Rs. 15,000 per month"),
        ("Pay range $40/hour", "$40/hour"),
        ("we raised $5 million in funding", None),
        ("", None),
    ],
)
def test_find_compensation(text: str, expected: str | None) -> None:
    assert ex.find_compensation(text) == expected


# ------------------------------------------------------------------ build_opportunity
def test_build_opportunity_enforces_contract_invariants() -> None:
    o = ex.build_opportunity(
        source="t", type="hackathon", title="  A   B ", org="", url="https://x.example/p/?utm_source=a",
        fetched_at=NOW, description="d" * 5000, countries=["IN", "IN", ""], tags=["a", "a"],
    )
    assert o.title == "A B" and o.org == "Unknown" and len(o.description) == 4000
    assert o.countries == ["IN"] and o.tags == ["a"]
    assert o.deadline is None and o.deadline_source is DeadlineSource.none
    assert o.id == ex.make_id("https://x.example/p")
    d = ex.build_opportunity(source="t", type=OppType.job, title="t", org="o", url="https://x.example/q", fetched_at=NOW, deadline=NOW)
    assert d.deadline_source is DeadlineSource.explicit  # a deadline with no stated source defaults to explicit
    i = ex.build_opportunity(source="t", type="job", title="t", org="o", url="https://x.example/q", fetched_at=NOW, deadline=NOW, deadline_source="inferred")
    assert i.deadline_source is DeadlineSource.inferred


# ------------------------------------------------------------------ internship / relevance rules
@pytest.mark.parametrize(
    "title,desc,emp,expected",
    [
        ("Machine Learning Intern (Summer 2027)", "", None, True),
        ("Graduate Trainee Engineer", "", None, True),
        ("Software Engineer", "", "Intern", True),
        ("Internal Communications Manager", "", None, False),          # "intern" substring must not match
        ("International Payroll Specialist", "", None, False),
        ("Backend Engineer", "This internship is for students graduating in 2027.", None, True),
        ("Senior Engineer", "You will mentor interns and run the internship program.", None, False),
        ("Backend Engineer", "Relocation stipend and home office stipend included.", None, False),
    ],
)
def test_is_internship(title: str, desc: str, emp: str | None, expected: bool) -> None:
    assert is_internship(title, desc, emp) is expected


def test_keep_job_rules() -> None:
    assert keep_job("Data Analyst Intern", is_remote=False, countries=["US"], internship=True)
    assert keep_job("Backend Engineer", is_remote=True, countries=[])
    assert keep_job("ML Engineer", is_remote=False, countries=["IN"])
    assert not keep_job("ML Engineer", is_remote=False, countries=["US"])            # on-site abroad
    assert not keep_job("Account Executive", is_remote=True, countries=["IN"])        # not technical


def test_company_loader_flat_and_grouped(tmp_path) -> None:
    flat = tmp_path / "flat.yaml"
    flat.write_text("companies:\n  - {name: A, board: lever, token: a}\n  - {name: A2, board: lever, token: a}\n  - {name: B, board: nope, token: b}\n", encoding="utf-8")
    cs = load_companies(path=flat)
    assert [(c.name, c.board, c.token) for c in cs] == [("A", "lever", "a")]  # duplicate + unknown board dropped
    grouped = tmp_path / "grouped.yaml"
    grouped.write_text("greenhouse:\n  - {name: G, token: g}\nashby: []\n", encoding="utf-8")
    assert [(c.board, c.token) for c in load_companies(path=grouped)] == [("greenhouse", "g")]
    assert load_companies("greenhouse", path=tmp_path / "missing.yaml") == []


def test_shipped_companies_yaml_is_well_formed() -> None:
    cs = load_companies()
    assert len(cs) >= 60
    assert {c.board for c in cs} == {"greenhouse", "lever", "ashby"}
    assert len({(c.board, c.token) for c in cs}) == len(cs)


# ------------------------------------------------------------------ robots
def test_robots_wildcards_and_longest_match() -> None:
    r = Robots.parse(
        "User-agent: *\nAllow: /api/public/*\nDisallow: /api/*\nDisallow: /competitions/*/register\nDisallow: /u/*\n"
        "User-agent: BadBot\nDisallow: /\n"
    )
    assert r.can_fetch(UA, "https://unstop.com/api/public/opportunity/search-result?x=1")
    assert not r.can_fetch(UA, "https://unstop.com/api/other")
    assert not r.can_fetch(UA, "https://unstop.com/competitions/abc/register")
    assert r.can_fetch(UA, "https://unstop.com/hackathons/x")
    assert not r.can_fetch("BadBot/1.0", "https://unstop.com/hackathons/x")


def test_robots_specific_group_and_empty_disallow() -> None:
    r = Robots.parse("User-agent: *\nDisallow:\n\nUser-agent: oppradar\nDisallow: /private$\n")
    assert r.can_fetch(UA, "https://h.example/anything")
    assert not r.can_fetch(UA, "https://h.example/private")
    assert r.can_fetch(UA, "https://h.example/private/ok")  # `$` anchors the rule
    assert not Robots.deny_all().can_fetch(UA, "https://h.example/")
