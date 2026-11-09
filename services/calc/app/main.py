import hmac
import importlib
import os
import pkgutil

from fastapi import Depends, FastAPI, Header, HTTPException

from . import inventory, ledger, plugins, statements, subledger, tax_assets

app = FastAPI(title="Financial calculation engine", docs_url=None, redoc_url=None, openapi_url=None)
SECRET = os.environ.get("CALC_SHARED_SECRET", "")


def require_secret(x_calc_secret: str = Header(default="")) -> None:
    if not SECRET or not hmac.compare_digest(x_calc_secret, SECRET):
        raise HTTPException(status_code=401, detail="invalid service credentials")


guarded = [Depends(require_secret)]


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}


@app.post("/v1/journal/validate", dependencies=guarded)
def validate_journal(req: ledger.JournalRequest) -> dict:
    return ledger.validate_journal(req)


@app.post("/v1/trial-balance", dependencies=guarded)
def trial_balance(req: ledger.TrialBalanceRequest) -> dict:
    return ledger.trial_balance(req)


@app.post("/v1/ledger/running-balance", dependencies=guarded)
def running_balance(req: ledger.RunningBalanceRequest) -> dict:
    return ledger.running_balance(req)


@app.post("/v1/statements/income", dependencies=guarded)
def income_statement(req: statements.IncomeStatementRequest) -> dict:
    return statements.income_statement(req)


@app.post("/v1/statements/balance-sheet", dependencies=guarded)
def balance_sheet(req: statements.BalanceSheetRequest) -> dict:
    return statements.balance_sheet(req)


@app.post("/v1/statements/cash-flow", dependencies=guarded)
def cash_flow(req: statements.CashFlowRequest) -> dict:
    return statements.cash_flow(req)


@app.post("/v1/dashboard", dependencies=guarded)
def dashboard(req: statements.DashboardRequest) -> dict:
    return statements.dashboard(req)


@app.post("/v1/subledger/document", dependencies=guarded)
def subledger_document(req: subledger.DocumentRequest) -> dict:
    return subledger.document(req)


@app.post("/v1/subledger/settlement", dependencies=guarded)
def subledger_settlement(req: subledger.SettlementRequest) -> dict:
    return subledger.settlement(req)


@app.post("/v1/subledger/aging", dependencies=guarded)
def subledger_aging(req: subledger.AgingRequest) -> dict:
    return subledger.aging(req)


@app.post("/v1/subledger/reconcile", dependencies=guarded)
def subledger_reconcile(req: subledger.ReconcileRequest) -> dict:
    return subledger.reconcile(req)


@app.post("/v1/bank/match", dependencies=guarded)
def bank_match(req: subledger.MatchRequest) -> dict:
    return subledger.bank_match(req)


@app.post("/v1/bank/summary", dependencies=guarded)
def bank_summary(req: subledger.BankSummaryRequest) -> dict:
    return subledger.bank_summary(req)


@app.post("/v1/tax/return", dependencies=guarded)
def tax_return(req: tax_assets.TaxReturnRequest) -> dict:
    return tax_assets.tax_return(req)


@app.post("/v1/assets/depreciation", dependencies=guarded)
def depreciation(req: tax_assets.DepreciationRequest) -> dict:
    return tax_assets.depreciation(req)


@app.post("/v1/assets/disposal", dependencies=guarded)
def disposal(req: tax_assets.DisposalRequest) -> dict:
    return tax_assets.disposal(req)


@app.post("/v1/assets/register", dependencies=guarded)
def asset_register(req: tax_assets.RegisterRequest) -> dict:
    return tax_assets.register(req)


@app.post("/v1/inventory/issue", dependencies=guarded)
def inventory_issue(req: inventory.IssueRequest) -> dict:
    return inventory.issue(req)


@app.post("/v1/inventory/receipt", dependencies=guarded)
def inventory_receipt(req: inventory.ReceiptRequest) -> dict:
    return inventory.receipt(req)


@app.post("/v1/inventory/write-down", dependencies=guarded)
def inventory_write_down(req: inventory.WriteDownRequest) -> dict:
    return inventory.write_down(req)


@app.post("/v1/inventory/valuation", dependencies=guarded)
def inventory_valuation(req: inventory.ValuationRequest) -> dict:
    return inventory.valuation(req)


@app.post("/v1/expenses/claim", dependencies=guarded)
def expense_claim(req: inventory.ClaimRequest) -> dict:
    return inventory.claim(req)


@app.post("/v1/inventory/sum", dependencies=guarded)
def inventory_sum(req: inventory.SumRequest) -> dict:
    return inventory.total(req)


# Each module in app/plugins exposes a router, so adding one needs no change here.
for module in pkgutil.iter_modules(plugins.__path__):
    plugin = importlib.import_module(f"{plugins.__name__}.{module.name}")
    app.include_router(plugin.router, dependencies=guarded)
