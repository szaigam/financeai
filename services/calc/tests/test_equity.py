from app.plugins.equity import EquityRequest, equity_changes


def acct(id_, section, side, debit="0", credit="0", statement=None):
    return {"account_id": id_, "code": id_, "name": id_, "statement": statement or ("PL" if section in ("REVENUE", "OPEX") else "BS"),
            "section": section, "normal_side": side, "debit": debit, "credit": credit}


def test_opening_profit_and_movements_close_to_the_balance_sheet():
    opening = [acct("capital", "EQUITY", "CREDIT", credit="1000"), acct("sales", "REVENUE", "CREDIT", credit="300"), acct("cash", "CURRENT_ASSET", "DEBIT", debit="1300")]
    period = [acct("capital", "EQUITY", "CREDIT", credit="500"), acct("sales", "REVENUE", "CREDIT", credit="200"), acct("rent", "OPEX", "DEBIT", debit="50"),
              acct("cash", "CURRENT_ASSET", "DEBIT", debit="650")]
    closing = [acct("capital", "EQUITY", "CREDIT", credit="1500"), acct("sales", "REVENUE", "CREDIT", credit="500"), acct("rent", "OPEX", "DEBIT", debit="50"),
               acct("cash", "CURRENT_ASSET", "DEBIT", debit="1950")]
    r = equity_changes(EquityRequest(opening=opening, period=period, closing=closing, movements=[
        {"journal_id": "j1", "label": "Shares issued", "account_id": "capital", "debit": "0", "credit": "500"},
    ]))
    assert [c["account_id"] for c in r["columns"]] == ["capital"]
    assert r["opening"]["total"] == "1300.0000"
    assert r["profit"]["results"] == "150.0000"
    assert r["movements"][0]["cells"]["capital"] == "500.0000"
    assert r["closing"]["cells"]["capital"] == "1500.0000"
    assert r["closing"]["results"] == "450.0000"
    assert r["closing"]["total"] == r["balance_sheet_equity"] == "1950.0000"
    assert r["balanced"]


def test_a_dividend_reduces_equity():
    r = equity_changes(EquityRequest(
        opening=[acct("re", "EQUITY", "CREDIT", credit="800")], period=[acct("re", "EQUITY", "CREDIT", debit="100")],
        closing=[acct("re", "EQUITY", "CREDIT", debit="100", credit="800")],
        movements=[{"journal_id": "j", "label": "Dividend", "account_id": "re", "debit": "100", "credit": "0"}],
    ))
    assert r["movements"][0]["total"] == "-100.0000"
    assert r["closing"]["total"] == "700.0000"
    assert r["balanced"]
