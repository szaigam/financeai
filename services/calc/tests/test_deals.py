from app.plugins.deals import PipelineRequest, pipeline

STAGES = [
    {"code": "SOURCING", "is_closed": False, "is_won": False, "probability": "10"},
    {"code": "NEGOTIATION", "is_closed": False, "is_won": False, "probability": "60"},
    {"code": "WON", "is_closed": True, "is_won": True, "probability": "100"},
    {"code": "LOST", "is_closed": True, "is_won": False, "probability": "0"},
]


def deal(id, value, created, events, type="M&A", probability=None):
    return {"id": id, "type": type, "value": value, "probability": probability, "created_at": created, "events": [{"to": t, "at": a} for t, a in events]}


DEALS = [
    deal("a", "100", "2026-01-05 10:00:00.000", [("SOURCING", "2026-01-05 10:00:00.000"), ("NEGOTIATION", "2026-02-10 09:00:00.000")]),
    deal("b", "50", "2026-01-20 10:00:00.000", [("SOURCING", "2026-01-20 10:00:00.000"), ("WON", "2026-03-01 09:00:00.000")], type="Raise"),
    deal("c", "30", "2026-02-01 10:00:00.000", [("SOURCING", "2026-02-01 10:00:00.000"), ("LOST", "2026-03-15 09:00:00.000")]),
    deal("d", None, "2026-03-20 10:00:00.000", [("SOURCING", "2026-03-20 10:00:00.000")], probability="50"),
]


def request(**extra):
    return PipelineRequest(stages=STAGES, deals=DEALS, as_of="2026-03-31 23:59:59.999", previous_as_of="2026-02-28 23:59:59.999", **extra)


def test_counts_values_and_win_rate_as_at_the_date():
    k = pipeline(request())["kpis"]
    assert k["total"] == {"value": 4, "change_pct": "33.33"}, "three deals existed at the end of February"
    assert k["active"]["value"] == 2 and k["active"]["amount"] == "100.0000"
    assert k["won"] == {"value": 1, "amount": "50.0000", "change_pct": None}
    assert k["win_rate"] == {"value": "50.00", "change_pp": None}, "one won of two decided; none decided a month earlier"
    assert k["pipeline_value"]["weighted"] == "60.0000", "100 at 60%; the unvalued deal adds nothing"
    assert k["pipeline_value"]["unvalued"] == 1


def test_stages_and_types_read_the_current_position():
    r = pipeline(request())
    by = {s["code"]: s for s in r["stages"]}
    assert by["NEGOTIATION"] == {"code": "NEGOTIATION", "count": 1, "value": "100.0000", "share_pct": "25.0", "deal_ids": ["a"]}
    assert by["SOURCING"]["deal_ids"] == ["d"]
    assert [(t["type"], t["count"], t["share_pct"]) for t in r["by_type"]] == [("M&A", 3, "75.0"), ("Raise", 1, "25.0")]


def test_trend_reads_each_month_end():
    months = [{"label": "Jan", "end": "2026-01-31 23:59:59.999"}, {"label": "Feb", "end": "2026-02-28 23:59:59.999"}, {"label": "Mar", "end": "2026-03-31 23:59:59.999"}]
    t = pipeline(request(months=months))["trend"]
    assert [(m["pipeline_value"], m["won_value"]) for m in t] == [("150.0000", "0.0000"), ("180.0000", "0.0000"), ("100.0000", "50.0000")]


def test_a_deal_not_yet_created_is_not_counted():
    early = PipelineRequest(stages=STAGES, deals=DEALS, as_of="2026-01-10 00:00:00.000", previous_as_of="2025-12-31 23:59:59.999")
    k = pipeline(early)["kpis"]
    assert k["total"] == {"value": 1, "change_pct": None}
