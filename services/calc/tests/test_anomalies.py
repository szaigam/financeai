from decimal import Decimal

from app.plugins.anomalies import BenfordRequest, JournalsRequest, benford, journals, leading

FIRST_BANDS = [
    {"code": "CLOSE", "label": "Close conformity", "max_mad": "0.006"},
    {"code": "ACCEPTABLE", "label": "Acceptable conformity", "max_mad": "0.012"},
    {"code": "MARGINAL", "label": "Marginally acceptable conformity", "max_mad": "0.015"},
    {"code": "NONCONFORMITY", "label": "Nonconformity", "max_mad": None},
]
TWO_BANDS = [
    {"code": "CLOSE", "label": "Close conformity", "max_mad": "0.0012"},
    {"code": "ACCEPTABLE", "label": "Acceptable conformity", "max_mad": "0.0018"},
    {"code": "MARGINAL", "label": "Marginally acceptable conformity", "max_mad": "0.0022"},
    {"code": "NONCONFORMITY", "label": "Nonconformity", "max_mad": None},
]
FIRST = {"code": "FIRST", "label": "First digit", "digits": 1, "chi_square_critical": "15.507", "bands": FIRST_BANDS}
FIRST_TWO = {"code": "FIRST_TWO", "label": "First two digits", "digits": 2, "chi_square_critical": "112.022", "bands": TWO_BANDS}


def run(amounts, min_records=300, tests=(FIRST,)):
    return benford(BenfordRequest(amounts=amounts, min_amount="10", min_records=min_records, z_critical="1.96", tests=list(tests)))


def sample(counts, scale=100):
    """Amounts whose first digits follow the given counts for digits 1..9, e.g. 105, 205."""
    out = []
    for d, c in enumerate(counts, 1):
        out += [str(d * scale + 5)] * c
    return out


def test_leading_digits():
    assert leading(Decimal("1234.5"), 1) == 1 and leading(Decimal("1234.5"), 2) == 12
    assert leading(Decimal("99.9999"), 2) == 99 and leading(Decimal("10"), 2) == 10 and leading(Decimal("0.07"), 1) == 7


def test_first_digit_small_sample_hand_worked():
    # 20 amounts with first digits 1x8, 2x4, 3x2, 4x2, 5..8 x1, 9x0; 9.99 and 5 are below the minimum of 10; zero is dropped.
    r = run(sample([8, 4, 2, 2, 1, 1, 1, 1, 0]) + ["9.99", "0", "-5"])["tests"][0]
    assert r["records"] == 20 and r["below_minimum"] == 2
    one, four, five = r["rows"][0], r["rows"][3], r["rows"][4]
    # Digit 1: p = 0.40, p0 = log10 2 = 0.30103. |diff| 0.09897 exceeds 1/(2N) = 0.025, so z = 0.07397 / sqrt(0.30103 x 0.69897 / 20) = 0.07397 / 0.10257
    assert one == {"digit": 1, "observed": 8, "expected": "6.02", "expected_pct": "30.10", "observed_pct": "40.00", "difference_pct": "9.90", "z": "0.7212", "significant": False}
    # Digit 4: |diff| 0.00309 is below 0.025, so no correction: 0.00309 / sqrt(0.09691 x 0.90309 / 20) = 0.00309 / 0.06615
    assert four["z"] == "0.0467"
    # Digit 5: |diff| 0.02918 - 0.025 = 0.00418 over sqrt(0.07918 x 0.92082 / 20) = 0.06038
    assert five["z"] == "0.0693" and five["difference_pct"] == "-2.92"
    # Sum of |p - p0| over nine digits = 0.25194, / 9; chi-square sums (O - E)^2 / E, the empty 9 alone giving 0.9151.
    assert r["mad"] == "0.027993" and r["chi_square"] == "2.0558" and r["degrees_of_freedom"] == 8 and not r["chi_square_exceeds"]
    assert r["sufficient"] is False and r["conformity"] is None
    assert r["conclusion"].startswith("Too few records for a conclusion: 20 amounts tested, at least 300")


def test_benford_shaped_sample_conforms_closely():
    # 1,000 amounts in Benford's proportions rounded to whole counts: 301, 176, 125, 97, 79, 67, 58, 51, 46.
    r = run(sample([301, 176, 125, 97, 79, 67, 58, 51, 46]))["tests"][0]
    assert r["records"] == 1000 and r["sufficient"]
    assert Decimal(r["mad"]) < Decimal("0.0006")
    assert r["conformity"] == {"code": "CLOSE", "label": "Close conformity"}
    assert r["significant_digits"] == [] and not r["chi_square_exceeds"]


def test_uniform_sample_is_nonconforming_and_digits_stand_out():
    # 900 amounts, 100 per digit. MAD = sum |1/9 - p0| / 9; digit 1 alone is 0.18992 below expectation.
    r = run(sample([100] * 9))["tests"][0]
    assert r["conformity"]["code"] == "NONCONFORMITY" and r["chi_square_exceeds"]
    assert r["rows"][0]["difference_pct"] == "-18.99"
    # z for digit 1: (0.189919 - 1/1800) / sqrt(0.30103 x 0.69897 / 900) = 0.189363 / 0.015290
    assert r["rows"][0]["z"] == "12.3846" and 1 in r["significant_digits"]


def test_bands_choose_the_first_that_holds():
    # A sample in Benford proportions but with 30 moved from digit 1 to digit 9 (N = 1,000): MAD = (0.03 + 0.03 + small) / 9.
    r = run(sample([271, 176, 125, 97, 79, 67, 58, 51, 76]))["tests"][0]
    assert Decimal("0.006") < Decimal(r["mad"]) <= Decimal("0.012")
    assert r["conformity"]["code"] == "ACCEPTABLE"


def test_first_two_digits_use_amounts_of_ten_and_over():
    r = run(["10", "10.5", "99", "1234", "12", "5"], min_records=1, tests=(FIRST_TWO,))["tests"][0]
    assert len(r["rows"]) == 90 and r["degrees_of_freedom"] == 89 and r["records"] == 5
    by = {row["digit"]: row for row in r["rows"]}
    assert by[10]["observed"] == 2 and by[12]["observed"] == 2 and by[99]["observed"] == 1
    # Expected share of 10 is log10(1 + 1/10) = 4.14%; of 99 is log10(100/99) = 0.44%.
    assert by[10]["expected_pct"] == "4.14" and by[99]["expected_pct"] == "0.44"
    assert r["conformity"]["code"] == "NONCONFORMITY"


def test_no_amounts():
    r = run([])["tests"][0]
    assert r["records"] == 0 and r["mad"] is None and r["chi_square"] is None and r["rows"][0]["z"] is None
    assert r["conclusion"].startswith("No amounts")


# ---------------------------------------------------------------- journal rules

RULES = {
    "WEEKEND": {"code": "WEEKEND", "name": "Weekend", "weight": 15, "params": {"weekend_days": "6,7"}},
    "OUTSIDE_PERIOD": {"code": "OUTSIDE_PERIOD", "name": "Outside period", "weight": 10, "params": {"days_after_period_end": "10"}},
    "ROUND_AMOUNT": {"code": "ROUND_AMOUNT", "name": "Round", "weight": 10, "params": {"multiple": "1000", "min_amount": "10000"}},
    "BELOW_THRESHOLD": {"code": "BELOW_THRESHOLD", "name": "Below threshold", "weight": 25, "params": {"band_percent": "10"}},
    "SAME_USER": {"code": "SAME_USER", "name": "Same user", "weight": 25, "params": {"exempt_sources": "REVERSAL"}},
    "RARE_ACCOUNT": {"code": "RARE_ACCOUNT", "name": "Rare account", "weight": 15, "params": {"sources": "MANUAL", "lookback_days": "365", "min_prior_lines": "3"}},
    "LARGE_VS_HISTORY": {"code": "LARGE_VS_HISTORY", "name": "Large", "weight": 25, "params": {"std_devs": "3", "lookback_days": "365", "min_history": "5"}},
    "PERIOD_END": {"code": "PERIOD_END", "name": "Period end", "weight": 10, "params": {"days_before_end": "3", "max_share_percent": "25", "min_journals": "4"}},
}


def jn(id, date, total="100", lines=None, source="MANUAL", approved_by="b", submitted_by="a", posted_at=None, period=("P1", "Jan 2026", "2026-01-01", "2026-01-31")):
    pid, name, start, end = period
    return {
        "id": id, "date": date, "source": source, "created_by": "a", "submitted_by": submitted_by, "approved_by": approved_by,
        "posted_at": posted_at or f"{date} 10:00:00.000", "period_id": pid, "period_name": name, "period_start": start, "period_end": end,
        "total": total, "lines": lines if lines is not None else [{"account_id": "X", "account": "6000 Rent", "amount": total}],
    }


def check(codes, js, **extra):
    return journals(JournalsRequest(rules=[RULES[c] for c in codes], journals=js, **extra))


def test_weekend_uses_the_configured_days():
    # 2026-01-03 is a Saturday, 2026-01-09 a Friday.
    r = check(["WEEKEND"], [jn("sat", "2026-01-03"), jn("fri", "2026-01-09")])
    assert [j["id"] for j in r["journals"]] == ["sat"]
    assert r["journals"][0]["flags"][0]["reasons"] == ["Dated Saturday 2026-01-03, a non-working day."]
    rule = dict(RULES["WEEKEND"], params={"weekend_days": "5,6"})  # a Friday-Saturday weekend
    r = journals(JournalsRequest(rules=[rule], journals=[jn("sat", "2026-01-03"), jn("fri", "2026-01-09")]))
    assert {j["id"] for j in r["journals"]} == {"sat", "fri"}


def test_outside_period_and_late_posting():
    r = check(["OUTSIDE_PERIOD"], [
        jn("ok", "2026-01-31", posted_at="2026-02-10 09:00:00.000"),  # 10 days after the end, within the allowance
        jn("late", "2026-01-31", posted_at="2026-02-11 09:00:00.000"),
        jn("out", "2026-02-02"),
    ])
    by = {j["id"]: j["flags"][0]["reasons"] for j in r["journals"]}
    assert set(by) == {"late", "out"}
    assert by["late"] == ["Posted 2026-02-11, 11 days after Jan 2026 ended (allowance 10 days)."]
    assert by["out"][0].startswith("Dated 2026-02-02, outside its period Jan 2026")


def test_round_amounts_above_the_size():
    lines = [{"account_id": "X", "account": "6000 Rent", "amount": "25000"}, {"account_id": "Y", "account": "1000 Bank", "amount": "25000.0000"}]
    r = check(["ROUND_AMOUNT"], [
        jn("round", "2026-01-05", "25000", lines), jn("small", "2026-01-05", "9000"), jn("odd", "2026-01-05", "25000.5"),
    ])
    assert [j["id"] for j in r["journals"]] == ["round"]
    assert r["journals"][0]["flags"][0]["reasons"][0] == "25,000.00 on 6000 Rent is an exact multiple of 1,000.00."


def test_below_threshold_reads_the_thresholds_or_says_it_did_not_run():
    js = [jn("near", "2026-01-05", "45000"), jn("under", "2026-01-05", "44999.99"), jn("at", "2026-01-05", "50000")]
    r = check(["BELOW_THRESHOLD"], js, approval_thresholds=[{"amount": "50000", "approver": "CFO"}])
    # Band 10%: 45,000 to just under 50,000. 50,000 itself reaches the threshold and needs the approver.
    assert [j["id"] for j in r["journals"]] == ["near"]
    assert r["journals"][0]["flags"][0]["reasons"] == ["Total 45,000.00 is 5,000.00 below the 50,000.00 threshold for approval by CFO (band 10%)."]
    r = check(["BELOW_THRESHOLD"], js)
    assert r["journals"] == [] and r["rules"][0] == {"code": "BELOW_THRESHOLD", "hits": 0, "ran": False, "note": "Not run: the organisation has no approval thresholds set."}


def test_same_user_and_unapproved():
    r = check(["SAME_USER"], [
        jn("clean", "2026-01-05"), jn("none", "2026-01-05", approved_by=None), jn("self", "2026-01-05", approved_by="a"),
        jn("rev", "2026-01-05", approved_by=None, source="REVERSAL"),
    ])
    by = {j["id"]: j["flags"][0]["reasons"][0] for j in r["journals"]}
    assert by == {"none": "Posted without a second person's approval.", "self": "Prepared and approved by the same user."}


def history(account, amounts, start_day=1, journal="h"):
    return [{"journal_id": f"{journal}{i}", "account_id": account, "date": f"2026-01-{start_day + i:02d}", "amount": a} for i, a in enumerate(amounts)]


def test_rare_account_counts_prior_lines_only():
    hist = history("X", ["10", "20"]) + history("Y", ["1", "2", "3"]) + [{"journal_id": "m", "account_id": "X", "date": "2026-01-20", "amount": "5"}]
    lines = [{"account_id": "X", "account": "7999 Suspense", "amount": "5"}, {"account_id": "Y", "account": "1000 Bank", "amount": "5"}]
    r = check(["RARE_ACCOUNT"], [jn("m", "2026-01-20", "5", lines), jn("sys", "2026-01-20", "5", lines, source="SALES_INVOICE")], history=hist)
    # X has two earlier lines (fewer than 3); the journal's own line is not history. Y has three. Only manual journals are tested.
    assert [j["id"] for j in r["journals"]] == ["m"]
    assert r["journals"][0]["flags"][0]["reasons"] == ["7999 Suspense had 2 posted lines in the 365 days before (fewer than 3)."]


def test_large_versus_history_hand_worked():
    # Earlier amounts 10, 12, 14, 16, 18: mean 14, sample sd sqrt(40 / 4) = 3.1623. Limit 14 + 3 x 3.1623 = 23.4868.
    hist = history("X", ["10", "12", "14", "16", "18"])
    big = [{"account_id": "X", "account": "6000 Rent", "amount": "23.49"}]
    edge = [{"account_id": "X", "account": "6000 Rent", "amount": "23.48"}]
    r = check(["LARGE_VS_HISTORY"], [jn("big", "2026-01-10", "23.49", big), jn("edge", "2026-01-10", "23.48", edge)], history=hist)
    assert [j["id"] for j in r["journals"]] == ["big"]
    # (23.49 - 14) / 3.16228 = 3.0010
    assert r["journals"][0]["flags"][0]["reasons"] == ["23.49 on 6000 Rent is 3.00 standard deviations above its 5 earlier amounts (mean 14.00, limit 3 standard deviations)."]
    # With four earlier amounts there is too little history to judge.
    r = check(["LARGE_VS_HISTORY"], [jn("big", "2026-01-10", "500", [{"account_id": "X", "amount": "500"}])], history=hist[:4])
    assert r["journals"] == []


def test_period_end_clustering():
    # Five January journals; the last three days are 29 to 31. Three of five (60%) fall there, above 25%.
    js = [jn("a", "2026-01-05"), jn("b", "2026-01-15"), jn("c", "2026-01-29"), jn("d", "2026-01-30"), jn("e", "2026-01-31")]
    r = check(["PERIOD_END"], js)
    assert sorted(j["id"] for j in r["journals"]) == ["c", "d", "e"]
    assert r["journals"][0]["flags"][0]["reasons"] == ["Dated in the last 3 days of Jan 2026, where 3 of its 5 journals (60.0%) fall, above 25%."]
    # Below the minimum number of journals the period is not judged.
    assert check(["PERIOD_END"], js[2:])["journals"] == []


def test_scores_add_the_weights_of_each_rule_once_and_sort():
    lines = [{"account_id": "X", "account": "6000 Rent", "amount": "20000"}, {"account_id": "Y", "account": "1000 Bank", "amount": "20000"}]
    r = check(["WEEKEND", "ROUND_AMOUNT", "SAME_USER"], [jn("one", "2026-01-05", approved_by=None), jn("three", "2026-01-03", "20000", lines, approved_by=None)])
    assert [(j["id"], j["score"]) for j in r["journals"]] == [("three", 50), ("one", 25)]
    three = r["journals"][0]
    assert [f["rule"] for f in three["flags"]] == ["WEEKEND", "ROUND_AMOUNT", "SAME_USER"] and len(three["flags"][1]["reasons"]) == 2
    assert r["tested"] == 2 and r["max_score"] == 50
    assert {s["code"]: s["hits"] for s in r["rules"]} == {"WEEKEND": 1, "ROUND_AMOUNT": 1, "SAME_USER": 2}
