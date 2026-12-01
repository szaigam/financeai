from app.plugins.planning import MeasuresRequest, measures


def rows(series, bucket, revenue, cogs, opex, tax="0"):
    return [
        {"series": series, "bucket": bucket, "section": "REVENUE", "amount": revenue},
        {"series": series, "bucket": bucket, "section": "COGS", "amount": cogs},
        {"series": series, "bucket": bucket, "section": "OPEX", "amount": opex},
        {"series": series, "bucket": bucket, "section": "TAX", "amount": tax},
    ]


def request(**extra):
    data = [
        *rows("ACTUAL", "2026-01", "1000", "400", "300", "50"), *rows("ACTUAL", "2026-02", "1200", "500", "320", "60"),
        *rows("BUDGET", "2026-01", "900", "360", "330", "40"), *rows("BUDGET", "2026-02", "1000", "400", "330", "40"),
        *rows("BUDGET", "2026-03", "1100", "440", "330", "50"),
        *rows("FORECAST", "2026-03", "1300", "520", "340", "70"),
    ]
    return MeasuresRequest(series=["ACTUAL", "BUDGET", "FORECAST"], buckets=["2026-01", "2026-02", "2026-03"], rows=data, **extra)


def test_profit_measures_per_series_and_bucket_follow_the_income_statement():
    r = measures(request())
    jan = r["buckets"][0]["series"]["ACTUAL"]
    assert jan == {"revenue": "1000.0000", "gross_profit": "600.0000", "operating_expenses": "300.0000", "ebitda": "300.0000", "net_income": "250.0000"}
    assert r["buckets"][2]["series"]["ACTUAL"] is None, "no actuals yet is not the same as zero"
    assert r["buckets"][2]["series"]["FORECAST"]["revenue"] == "1300.0000"
    assert r["totals"]["BUDGET"]["revenue"] == "3000.0000"


def test_variance_compares_only_months_with_both_actuals_and_plan():
    r = measures(request(actual="ACTUAL", plan="BUDGET"))
    assert r["compared_buckets"] == ["2026-01", "2026-02"]
    by = {c["measure"]: c for c in r["comparison"]}
    assert by["revenue"] == {"measure": "revenue", "actual": "2200.0000", "plan": "1900.0000", "variance": "300.0000", "variance_percent": "15.79", "favourable": True}
    assert by["operating_expenses"]["variance"] == "-40.0000"
    assert by["operating_expenses"]["favourable"] is True, "spending less than planned is favourable"


def test_equal_actual_and_plan_is_neither_favourable_nor_adverse():
    data = [*rows("ACTUAL", "2026-01", "100", "0", "0"), *rows("BUDGET", "2026-01", "100", "0", "0")]
    r = measures(MeasuresRequest(series=["ACTUAL", "BUDGET"], buckets=["2026-01"], rows=data, actual="ACTUAL", plan="BUDGET"))
    assert {c["measure"]: c["favourable"] for c in r["comparison"]}["revenue"] is None


def test_comparison_can_cover_one_month_and_names_the_largest_differences():
    data = [
        {"series": "ACTUAL", "bucket": "2026-01", "section": "REVENUE", "amount": "1000", "key": "sales"},
        {"series": "ACTUAL", "bucket": "2026-01", "section": "OPEX", "amount": "500", "key": "rent"},
        {"series": "ACTUAL", "bucket": "2026-02", "section": "REVENUE", "amount": "1200", "key": "sales"},
        {"series": "ACTUAL", "bucket": "2026-02", "section": "OPEX", "amount": "300", "key": "rent"},
        {"series": "BUDGET", "bucket": "2026-01", "section": "REVENUE", "amount": "900", "key": "sales"},
        {"series": "BUDGET", "bucket": "2026-01", "section": "OPEX", "amount": "400", "key": "rent"},
        {"series": "BUDGET", "bucket": "2026-02", "section": "REVENUE", "amount": "1300", "key": "sales"},
        {"series": "BUDGET", "bucket": "2026-02", "section": "OPEX", "amount": "400", "key": "rent"},
    ]
    r = measures(MeasuresRequest(series=["ACTUAL", "BUDGET"], buckets=["2026-01", "2026-02"], rows=data, actual="ACTUAL", plan="BUDGET", compare=["2026-02"], driver_count=5))
    assert r["compared_buckets"] == ["2026-02"]
    assert {c["measure"]: c["variance"] for c in r["comparison"]}["revenue"] == "-100.0000"
    assert [(d["key"], d["variance"], d["favourable"]) for d in r["drivers"]] == [("sales", "-100.0000", False), ("rent", "-100.0000", True)]


def test_a_complete_series_reads_zero_where_it_has_no_rows_up_to_its_last_bucket():
    data = rows("ACTUAL", "2026-02", "100", "0", "0")
    r = measures(MeasuresRequest(series=["ACTUAL"], buckets=["2026-01", "2026-02", "2026-03"], rows=data, complete_through={"ACTUAL": "2026-02"}))
    assert r["buckets"][0]["series"]["ACTUAL"]["revenue"] == "0.0000", "no postings in a past month is zero"
    assert r["buckets"][1]["series"]["ACTUAL"]["revenue"] == "100.0000"
    assert r["buckets"][2]["series"]["ACTUAL"] is None, "a month after the last is not known yet"


def test_a_budgeted_month_without_postings_is_compared_as_zero_actual():
    data = [*rows("ACTUAL", "2026-02", "100", "0", "0"), *rows("BUDGET", "2026-01", "80", "0", "0"), *rows("BUDGET", "2026-02", "90", "0", "0")]
    r = measures(MeasuresRequest(series=["ACTUAL", "BUDGET"], buckets=["2026-01", "2026-02"], rows=data, actual="ACTUAL", plan="BUDGET", complete_through={"ACTUAL": "2026-02"}))
    assert r["compared_buckets"] == ["2026-01", "2026-02"]
    assert {c["measure"]: c["variance"] for c in r["comparison"]}["revenue"] == "-70.0000", "nothing earned in January against 80 planned"


def test_without_an_actual_and_plan_there_is_no_comparison():
    assert measures(request())["comparison"] == []
