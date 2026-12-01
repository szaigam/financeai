from decimal import Decimal

from app.plugins.consolidation import (
    AdjustmentRequest,
    ConsolidationRequest,
    RateRequest,
    RevaluationRequest,
    adjustment,
    consolidate,
    rate,
    revaluation,
)

ACCOUNTS = [
    ("cash", "1000", "ASSET", "BS", "CURRENT_ASSET", "DEBIT"),
    ("rec", "1180", "ASSET", "BS", "CURRENT_ASSET", "DEBIT"),
    ("inv", "1680", "ASSET", "BS", "NON_CURRENT_ASSET", "DEBIT"),
    ("gw", "1690", "ASSET", "BS", "NON_CURRENT_ASSET", "DEBIT"),
    ("diff", "1695", "ASSET", "BS", "CURRENT_ASSET", "DEBIT"),
    ("pay", "2180", "LIABILITY", "BS", "CURRENT_LIABILITY", "CREDIT"),
    ("cap", "3000", "EQUITY", "BS", "EQUITY", "CREDIT"),
    ("cta", "3180", "EQUITY", "BS", "EQUITY", "CREDIT"),
    ("nci", "3185", "EQUITY", "BS", "EQUITY", "CREDIT"),
    ("rev", "4000", "REVENUE", "PL", "REVENUE", "CREDIT"),
    ("icinc", "4890", "REVENUE", "PL", "OTHER_INCOME", "CREDIT"),
    ("exp", "6100", "EXPENSE", "PL", "OPEX", "DEBIT"),
    ("icexp", "6490", "EXPENSE", "PL", "OPEX", "DEBIT"),
    ("fx", "7100", "EXPENSE", "PL", "OTHER_INCOME", "CREDIT"),
]
PL = [
    ("SECTION", "REVENUE"), ("SECTION", "COGS"), ("TOTAL", "gross_profit"), ("SECTION", "OPEX"), ("TOTAL", "ebitda"),
    ("SECTION", "DEPRECIATION"), ("TOTAL", "ebit"), ("SECTION", "OTHER_INCOME"), ("SECTION", "FINANCE_COST"),
    ("TOTAL", "profit_before_tax"), ("SECTION", "TAX"), ("TOTAL", "net_income"),
]
BS = [
    ("SECTION", "CURRENT_ASSET"), ("TOTAL", "current_assets"), ("SECTION", "NON_CURRENT_ASSET"), ("TOTAL", "total_assets"),
    ("SECTION", "CURRENT_LIABILITY"), ("TOTAL", "current_liabilities"), ("SECTION", "NON_CURRENT_LIABILITY"),
    ("TOTAL", "total_liabilities"), ("SECTION", "EQUITY"), ("TOTAL", "total_equity"),
    ("TOTAL", "liabilities_and_equity"), ("LABEL", "accumulated_results"),
]
RATES = [
    ("JPY", "USD", "2026-04-01", "0.0070"), ("JPY", "USD", "2026-05-01", "0.0068"), ("JPY", "USD", "2026-05-31", "0.0064"),
]


def bucket(account, date, debit="0", credit="0", pre=False):
    return {"account_id": account, "date": date, "debit": debit, "credit": credit, "pre_acquisition": pre}


def rates(rows=RATES):
    return [{"from_currency": f, "to_currency": t, "rate_date": d, "rate": r} for f, t, d, r in rows]


def request(**over):
    base = {
        "presentation_currency": "USD", "presentation_minor_units": 2, "as_of": "2026-05-31", "from_date": "2026-04-01",
        "opening_as_of": "2026-03-31",
        "roles": {"translation_reserve": "cta", "nci": "nci", "goodwill": "gw", "investment": "inv", "ic_difference": "diff", "fx_gain_loss": "fx"},
        "accounts": [
            {"account_id": a, "code": c, "name": a, "type": t, "statement": s, "section": x, "normal_side": n}
            for a, c, t, s, x, n in ACCOUNTS
        ],
        "members": [
            {
                "entity_id": "P", "name": "Parent", "functional_currency": "USD",
                "stakes": [{"percent": "100", "effective_from": "2026-01-01"}],
                "buckets": [
                    bucket("cash", "2026-04-30", debit="1000000"), bucket("cap", "2026-04-01", credit="1000000"),
                    bucket("inv", "2026-04-30", debit="910000"), bucket("cash", "2026-04-30", credit="910000"),
                ],
            },
            {
                "entity_id": "S", "name": "Sub", "functional_currency": "JPY",
                "stakes": [{"holder_entity_id": "P", "percent": "80", "cost": "910000", "effective_from": "2026-04-01"}],
                "buckets": [
                    bucket("cash", "2026-04-30", debit="150000000"), bucket("cap", "2026-04-01", credit="150000000", pre=True),
                    bucket("cash", "2026-05-31", debit="15000000"), bucket("rev", "2026-05-31", credit="30000000"),
                    bucket("exp", "2026-05-31", debit="15000000"),
                ],
            },
        ],
        "rates": rates(),
        "pl_layout": [{"kind": k, "line_key": x, "label": x} for k, x in PL],
        "bs_layout": [{"kind": k, "line_key": x, "label": x} for k, x in BS],
        "labels": {"retained": "Accumulated results brought forward"},
    }
    return ConsolidationRequest(**{**base, **over})


def amount(result, key):
    row = next((r for r in result["rows"] if r["key"] == key), None)
    return row["consolidated"] if row else None


def total(statement, key):
    return next(r["current"] for r in statement["rows"] if r["key"] == key)


def test_translation_goodwill_and_nci_agree_with_a_hand_calculation():
    # Net assets at acquisition 150m x 0.0070 = 1,050,000. 80% = 840,000, so goodwill on 910,000 is 70,000 (JPY 10m).
    # May profit 15m at the May average 0.0066 = 99,000. Closing net assets 165m x 0.0064 = 1,056,000.
    result = consolidate(request())
    assert result["valid"] and result["balanced"]
    sub = next(e for e in result["entities"] if e["entity_id"] == "S")
    assert sub["net_assets"] == "1056000.0000"
    # 1,056,000 - 1,050,000 - 99,000 = -93,000, a debit reserve.
    assert sub["translation_difference"] == "93000.0000"
    assert sub["translation_proof"] == "93000.0000" and sub["proof_ok"]
    assert sub["goodwill"] == "64000.0000"  # JPY 10m x 0.0064
    assert sub["nci"] == "211200.0000"  # 20% of 1,056,000
    assert amount(result, "cash") == "1146000.0000"  # 90,000 + 1,056,000
    assert amount(result, "gw") == "64000.0000"
    assert amount(result, "inv") is None or Decimal(amount(result, "inv")) == 0
    assert Decimal(amount(result, "nci")) == Decimal("-211200")
    # Group share of the reserve: 80% of 93,000 = 74,400, plus 6,000 on goodwill.
    assert Decimal(amount(result, "cta")) == Decimal("80400")
    assert result["attribution"]["net_income"] == "99000.0000"
    assert result["attribution"]["nci"] == "19800.0000"
    assert result["attribution"]["owners"] == "79200.0000"
    assert total(result["balance_sheet"], "total_assets") == "1210000.0000"
    assert total(result["balance_sheet"], "liabilities_and_equity") == "1210000.0000"
    assert all(c["ok"] for c in result["checks"])


def test_statement_of_changes_rolls_to_closing_equity():
    result = consolidate(request())
    rows = {r["key"]: r for r in result["changes_in_equity"]["rows"]}
    assert rows["opening"]["total"] == "0.0000"  # the parent's capital arrives on 1 April, inside the range
    assert rows["movements"]["capital"] == "1000000.0000"
    assert rows["profit"]["nci"] == "19800.0000" and rows["profit"]["owners"] == "79200.0000"
    assert rows["oci"]["translation"] == "-80400.0000" and rows["oci"]["nci"] == "-18600.0000"
    # NCI: acquired 210,000 + 19,800 - 18,600 = 211,200.
    assert rows["movements"]["nci"] == "210000.0000"
    assert rows["closing"]["nci"] == "211200.0000"
    assert rows["closing"]["total"] == total(result["balance_sheet"], "total_equity")
    assert rows["closing"]["total"] == "1210000.0000"


def test_a_missing_rate_is_reported_and_nothing_is_assumed():
    result = consolidate(request(rates=rates(RATES[:1])))
    assert not result["valid"]
    assert {(m["kind"], m["when"]) for m in result["missing"]} >= {("closing", "2026-05-31"), ("average", "2026-05")}
    missing = consolidate(request(as_of="2026-06-30", rates=rates()))["missing"]
    assert {"from": "JPY", "to": "USD", "kind": "closing", "when": "2026-06-30",
            "message": "No closing rate from JPY to USD for 2026-06-30. Add it under Exchange Rates."} in missing


def test_a_rate_held_the_other_way_round_is_inverted_exactly():
    result = rate(RateRequest(from_currency="JPY", to_currency="USD", on="2026-05-20", rates=rates([("USD", "JPY", "2026-05-01", "160")])))
    assert result["rate"] == "0.0062500000"


def test_rate_lookup_never_reaches_into_another_month():
    result = rate(RateRequest(from_currency="JPY", to_currency="USD", on="2026-06-02", rates=rates()))
    assert result["rate"] is None and result["missing"][0]["kind"] == "historical"


def test_intercompany_balances_eliminate_and_a_difference_stays_visible():
    lines = [
        {"from_entity_id": "P", "to_entity_id": "S", "kind": "TRADE", "currency": "JPY", "side": "RECEIVABLE", "account_id": "rec",
         "date": "2026-05-10", "txn_debit": "1000000", "debit": "6800", "credit": "0"},
        {"from_entity_id": "P", "to_entity_id": "S", "kind": "TRADE", "currency": "JPY", "side": "PAYABLE", "account_id": "pay",
         "date": "2026-05-10", "txn_credit": "1000000", "debit": "0", "credit": "1000000"},
    ]
    data = [_dump(m) for m in request().members]
    data[0]["buckets"] += [bucket("rec", "2026-05-31", debit="6800"), bucket("rev", "2026-05-31", credit="6800")]
    data[1]["buckets"] += [bucket("exp", "2026-05-31", debit="1000000"), bucket("pay", "2026-05-31", credit="1000000")]
    result = consolidate(request(members=data, ic_lines=lines))
    row = result["reconciliation"][0]
    # The receivable sits at 6,800; the payable translates to 6,400 until the holder revalues.
    assert row["receivable"] == "6800.0000" and row["payable"] == "6400.0000" and row["difference"] == "400.0000"
    assert row["difference_txn"] == "0.0000" and not row["reconciled"]
    assert amount(result, "diff") == "400.0000"
    assert result["balanced"]
    assert next(c for c in result["checks"] if c["key"] == "intercompany")["ok"] is False


def test_income_and_expense_eliminate_and_the_rate_gap_stays_in_exchange_differences():
    flows = [
        {"from_entity_id": "P", "to_entity_id": "S", "entity_id": "P", "account_id": "icinc", "date": "2026-05-10", "debit": "0", "credit": "6800"},
        {"from_entity_id": "P", "to_entity_id": "S", "entity_id": "S", "account_id": "icexp", "date": "2026-05-10", "debit": "1000000", "credit": "0"},
    ]
    req = request(ic_flows=flows)
    req.members[0].buckets.append(req.members[0].buckets[0].model_copy(update={"account_id": "icinc", "date": "2026-05-31", "debit": Decimal(0), "credit": Decimal("6800")}))
    req.members[0].buckets.append(req.members[0].buckets[0].model_copy(update={"account_id": "cash", "date": "2026-05-31", "debit": Decimal("6800"), "credit": Decimal(0)}))
    req.members[1].buckets.append(req.members[1].buckets[0].model_copy(update={"account_id": "icexp", "date": "2026-05-31", "debit": Decimal("1000000"), "credit": Decimal(0)}))
    req.members[1].buckets.append(req.members[1].buckets[0].model_copy(update={"account_id": "cash", "date": "2026-05-31", "debit": Decimal(0), "credit": Decimal("1000000")}))
    result = consolidate(req)
    assert Decimal(amount(result, "icinc")) == 0 and Decimal(amount(result, "icexp")) == 0
    assert amount(result, "fx") == "-200.0000"  # 6,800 eliminated against 1m x 0.0066 = 6,600
    assert result["balanced"]


def test_chain_of_holdings_multiplies_and_nci_uses_the_effective_interest():
    req = request()
    subsub = {
        "entity_id": "T", "name": "Tier two", "functional_currency": "USD",
        "stakes": [{"holder_entity_id": "S", "percent": "50", "cost": "0", "effective_from": "2026-04-01"}],
        "buckets": [bucket("cash", "2026-04-01", debit="1000", pre=True), bucket("cap", "2026-04-01", credit="1000", pre=True)],
    }
    result = consolidate(request(members=[*[_dump(m) for m in req.members], subsub]))
    tier = next(e for e in result["entities"] if e["entity_id"] == "T")
    assert tier["interest_percent"] == "40.0000" and tier["nci_percent"] == "60.0000"


def _dump(member):
    data = member.model_dump()
    data["stakes"] = [{**s, "percent": str(s["percent"]), "cost": str(s["cost"])} for s in data["stakes"]]
    data["buckets"] = [{**b, "debit": str(b["debit"]), "credit": str(b["credit"])} for b in data["buckets"]]
    return data


def test_an_ownership_step_moves_between_nci_and_group_equity():
    req = request()
    data = [_dump(m) for m in req.members]
    data[1]["stakes"] = [
        {"holder_entity_id": "P", "percent": "80", "cost": "910000", "effective_from": "2026-04-01", "effective_to": "2026-05-14"},
        {"holder_entity_id": "P", "percent": "90", "cost": "90000", "effective_from": "2026-05-15"},
    ]
    data[0]["buckets"] += [bucket("inv", "2026-05-31", debit="90000"), bucket("cash", "2026-05-31", credit="90000")]
    result = consolidate(request(members=data))
    assert result["balanced"]
    assert Decimal(amount(result, "nci")) == Decimal("-105600")  # 10% of 1,056,000
    assert next(c for c in result["checks"] if c["key"] == "investment")["ok"]


def test_negative_goodwill_is_a_gain_in_accumulated_results_not_an_asset():
    data = [_dump(m) for m in request().members]
    data[1]["stakes"][0]["cost"] = "800000"
    data[0]["buckets"][2]["debit"] = "800000"
    data[0]["buckets"][3]["credit"] = "800000"
    result = consolidate(request(members=data))
    assert amount(result, "gw") is None or Decimal(amount(result, "gw")) == 0
    assert result["balanced"]


def test_approved_adjustments_are_a_separate_layer_and_prior_period_pl_rolls_forward():
    adj = [
        {"number": "CA-1", "narration": "x", "account_id": "exp", "date": "2026-05-31", "debit": "500", "credit": "0"},
        {"number": "CA-1", "narration": "x", "account_id": "cash", "date": "2026-05-31", "debit": "0", "credit": "500"},
    ]
    base = consolidate(request())
    result = consolidate(request(adjustments=adj))
    row = next(r for r in result["rows"] if r["key"] == "exp")
    assert row["adjustments"] == "500.0000" and row["aggregate"] == "99000.0000" and row["consolidated"] == "99500.0000"
    assert Decimal(result["attribution"]["net_income"]) == Decimal(base["attribution"]["net_income"]) - 500
    assert result["balanced"]
    later = consolidate(request(adjustments=adj, from_date="2026-06-01", as_of="2026-05-31", opening_as_of="2026-05-31"))
    assert next(r for r in later["rows"] if r["key"] == "retained")["adjustments"] == "500.0000"


def test_an_unbalanced_adjustment_is_refused():
    assert adjustment(AdjustmentRequest(lines=[{"debit": "10", "credit": "0"}, {"debit": "0", "credit": "9"}]))["valid"] is False
    assert adjustment(AdjustmentRequest(lines=[{"debit": "10", "credit": "0"}, {"debit": "0", "credit": "10"}]))["valid"] is True
    assert adjustment(AdjustmentRequest(lines=[{"debit": "10", "credit": "10"}, {"debit": "0", "credit": "0"}]))["valid"] is False


def reval(items, rows=RATES, currency="USD", minor=2):
    return revaluation(RevaluationRequest(functional_currency=currency, functional_minor_units=minor, as_of="2026-05-31", items=items, rates=rates(rows)))


def test_revaluation_books_the_difference_to_closing_and_the_gain_or_loss():
    result = reval([{"account_id": "rec", "posted_account_id": "rec", "currency": "JPY", "foreign_balance": "1000000", "carrying": "6800"}])
    assert result["lines"][0]["revalued"] == "6400.0000" and result["lines"][0]["adjustment"] == "-400.0000"
    assert result["net_gain"] == "-400.0000"
    assert result["entries"] == [
        {"role": None, "account_id": "rec", "debit": "0.0000", "credit": "400.0000"},
        {"role": "FX_GAIN_LOSS", "account_id": None, "debit": "400.0000", "credit": "0.0000"},
    ]


def test_revaluing_a_liability_moves_the_other_way():
    result = reval([{"account_id": "pay", "posted_account_id": "pay", "currency": "JPY", "foreign_balance": "-1000000", "carrying": "-6800"}])
    assert result["net_gain"] == "400.0000"
    assert result["entries"][0] == {"role": None, "account_id": "pay", "debit": "400.0000", "credit": "0.0000"}


def test_revaluation_respects_functional_minor_units():
    result = reval(
        [{"account_id": "b", "posted_account_id": "b", "currency": "USD", "foreign_balance": "33.33", "carrying": "5000"}],
        rows=[("USD", "JPY", "2026-05-31", "150.15")], currency="JPY", minor=0,
    )
    assert result["lines"][0]["revalued"] == "5004.0000"  # 5,004.4995 rounds to whole yen


def test_a_settled_balance_with_a_leftover_carrying_amount_is_released():
    result = reval([{"account_id": "rec", "posted_account_id": "rec", "currency": "JPY", "foreign_balance": "0", "carrying": "120"}])
    assert result["net_gain"] == "-120.0000"


def test_revaluation_without_a_closing_rate_is_refused():
    result = reval([{"account_id": "rec", "posted_account_id": "rec", "currency": "EUR", "foreign_balance": "1", "carrying": "1"}])
    assert not result["valid"] and result["missing"][0]["from"] == "EUR" and result["lines"] == []
