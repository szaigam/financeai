from __future__ import annotations

from collections import defaultdict, deque
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_EVEN, ROUND_HALF_UP
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from . import anomalies, assurance, corporate, planning, scores, treasury

ZERO = Decimal(0)

router = APIRouter(prefix="/v1/formulas", tags=["formula-registry"])

_FORMULA_PREFIXES = ("INP-", "STM-", "RAT-", "SCR-", "TRS-", "FPA-", "CORP-", "AUD-", "REG-", "ANO-", "KPI-")
_ROUNDING = {"HALF_UP": ROUND_HALF_UP, "HALF_EVEN": ROUND_HALF_EVEN}


class _MissingInput(Exception):
    def __init__(self, missing: list[str]):
        super().__init__(",".join(missing))
        self.missing = missing


class _ZeroDenominator(Exception):
    pass


class FormulaDefinitionIn(BaseModel):
    formula_id: str
    formula_version: int = 1
    metric_key: str
    name: str = ""
    module_code: str = "RATIOS"
    schedule_ref: str = ""
    formula_expression: str = ""
    expression_spec: dict[str, Any] = Field(default_factory=dict)
    dependencies: list[str] = Field(default_factory=list)
    basis_mode: str = "CLOSING"
    precision_digits: int = 4
    rounding_mode: str = "HALF_UP"
    missing_input_policy: str = "INCOMPLETE"
    zero_denominator_policy: str = "NOT_AVAILABLE"
    is_active: bool = True
    # What a result is (financial_formula_definitions.result_kind): INPUT is a source value read as it stands, DERIVED is
    # worked out from others, FORECAST and SCENARIO come from forecast or scenario assumptions.
    result_kind: str = "DERIVED"
    # Set when the formula uses a stated proxy (closing balance for an average, revenue for credit sales); the result is
    # then ESTIMATED and the note says what was assumed.
    proxy_note: str | None = None
    # Values that must be above zero for the formula to mean anything (profit before tax for an effective tax rate).
    requires_positive: list[str] = Field(default_factory=list)
    not_applicable_reason: str | None = None


class DagValidateRequest(BaseModel):
    definitions: list[FormulaDefinitionIn]


class ImpactRequest(BaseModel):
    definitions: list[FormulaDefinitionIn]
    changed_keys: list[str]


class ExecuteDagRequest(BaseModel):
    definitions: list[FormulaDefinitionIn]
    inputs: dict[str, Any] = Field(default_factory=dict)
    comparative_inputs: dict[str, Any] = Field(default_factory=dict)
    assumptions: dict[str, Any] = Field(default_factory=dict)
    source_references: dict[str, list[dict[str, Any]]] = Field(default_factory=dict)
    prior_results: dict[str, Any] = Field(default_factory=dict)
    changed_keys: list[str] | None = None
    target_formula_ids: list[str] | None = None
    basis: str = "closing"
    # Problems with the company's data (an unbalanced trial balance, lines awaiting a mapping): every result read from it
    # is UNVERIFIED until they are resolved.
    data_issues: list[str] = Field(default_factory=list)
    # Uploaded lines with no confirmed account: a missing ledger figure is then UNMAPPED rather than MISSING_INPUT.
    unmapped_lines: int = 0



def _tax_rate(env: dict, miss: list) -> Decimal | None:
    """Effective tax rate (tax / profit before tax). Without a positive profit before tax there is none: it is listed as
    missing, never assumed."""
    pbt, tax = env.get("profit_before_tax"), env.get("tax")
    if pbt is None or tax is None or pbt <= 0:
        miss.append("effective tax rate (needs tax and a positive profit before tax)")
        return None
    return tax / pbt


def _debt_cost(env: dict, miss: list) -> Decimal | None:
    """Finance cost over debt. With no debt the cost does not matter and is zero; with debt but no finance cost it is
    missing, never assumed."""
    debt, cost = env.get("total_debt"), env.get("finance_cost")
    if debt is None:
        miss.append("total_debt")
        return None
    if debt == 0:
        return Decimal("0")
    if cost is None:
        miss.append("finance_cost")
        return None
    return cost / debt

def _to_dec(v: Any) -> Decimal | None:
    if v is None or v == "":
        return None
    if isinstance(v, Decimal):
        return v
    return Decimal(str(v))


def _quant(v: Decimal, digits: int, mode: str) -> Decimal:
    q = Decimal("1") if digits <= 0 else Decimal(10) ** -digits
    return v.quantize(q, rounding=_ROUNDING.get(mode, ROUND_HALF_UP))


def _build_dag(definitions: list[FormulaDefinitionIn]) -> dict[str, Any]:
    by_id: dict[str, FormulaDefinitionIn] = {}
    duplicates: list[str] = []
    for d in definitions:
        if not d.is_active:
            continue
        if d.formula_id in by_id:
            duplicates.append(d.formula_id)
        by_id[d.formula_id] = d

    missing_formula_refs: list[dict[str, str]] = []
    upstream_formulas: dict[str, list[str]] = defaultdict(list)
    downstream_formulas: dict[str, list[str]] = defaultdict(list)
    all_downstream_by_key: dict[str, list[str]] = defaultdict(list)

    for fid, d in by_id.items():
        for dep in d.dependencies:
            all_downstream_by_key[dep].append(fid)
            if dep in by_id:
                upstream_formulas[fid].append(dep)
                downstream_formulas[dep].append(fid)
            elif dep.startswith(_FORMULA_PREFIXES):
                missing_formula_refs.append({"formula_id": fid, "missing_ref": dep})

    in_deg = {fid: len(upstream_formulas[fid]) for fid in by_id}
    queue = deque([fid for fid, deg in in_deg.items() if deg == 0])
    levels: list[list[str]] = []
    level_of: dict[str, int] = {}
    order: list[str] = []

    while queue:
        batch = sorted(queue)
        queue.clear()
        cur_lvl: list[str] = []
        for fid in batch:
            lvl = max((level_of[u] + 1 for u in upstream_formulas[fid]), default=0)
            level_of[fid] = lvl
            cur_lvl.append(fid)
            order.append(fid)
            for nxt in downstream_formulas[fid]:
                in_deg[nxt] -= 1
                if in_deg[nxt] == 0:
                    queue.append(nxt)
        if cur_lvl:
            levels.append(cur_lvl)

    cycles = [fid for fid, deg in in_deg.items() if deg > 0]
    valid = not duplicates and not missing_formula_refs and not cycles
    return {
        "valid": valid,
        "node_count": len(by_id),
        "duplicate_formula_ids": duplicates,
        "missing_formula_refs": missing_formula_refs,
        "circular_dependencies": cycles,
        "levels": levels,
        "execution_order": order,
        "by_id": by_id,
        "upstream": dict(upstream_formulas),
        "downstream": dict(all_downstream_by_key),
    }


def _compute_impact(dag: dict[str, Any], changed_keys: list[str]) -> list[str]:
    downstream = dag["downstream"]
    by_id = dag["by_id"]
    visited: set[str] = set()
    q = deque(changed_keys)
    # Also seed if a changed key matches a metric_key on a formula
    for k in list(changed_keys):
        for fid, d in by_id.items():
            if d.metric_key == k and fid not in visited:
                visited.add(fid)
                q.append(fid)
    while q:
        cur = q.popleft()
        if cur in by_id and cur not in visited:
            visited.add(cur)
        for dep_fid in downstream.get(cur, []):
            if dep_fid not in visited:
                visited.add(dep_fid)
                q.append(dep_fid)
    return [fid for fid in dag["execution_order"] if fid in visited]


def _collect_vars(node: Any, out: set[str]) -> None:
    if isinstance(node, dict):
        if "var" in node:
            out.add(str(node["var"]))
        elif "coalesce" in node:
            for item in node["coalesce"]:
                _collect_vars(item, out)
        elif "args" in node:
            for item in node["args"]:
                _collect_vars(item, out)


def _eval_ast(node: Any, env: dict[str, Decimal | None], zero_policy: str) -> Decimal:
    if isinstance(node, (int, float, str)):
        return Decimal(str(node))
    if not isinstance(node, dict):
        raise ValueError(f"Unsupported AST node: {node!r}")

    if "const" in node:
        return Decimal(str(node["const"]))

    if "var" in node:
        key = str(node["var"])
        val = env.get(key)
        if val is None:
            raise _MissingInput([key])
        return val

    if "coalesce" in node:
        missing_all: list[str] = []
        for candidate in node["coalesce"]:
            try:
                return _eval_ast(candidate, env, zero_policy)
            except _MissingInput as mi:
                missing_all.extend(mi.missing)
        raise _MissingInput(missing_all)

    op = node.get("op")
    args = node.get("args", [])
    if op == "add":
        total = Decimal("0")
        for a in args:
            total += _eval_ast(a, env, zero_policy)
        return total
    if op == "sub":
        return _eval_ast(args[0], env, zero_policy) - _eval_ast(args[1], env, zero_policy)
    if op == "mul":
        prod = Decimal("1")
        for a in args:
            prod *= _eval_ast(a, env, zero_policy)
        return prod
    if op == "div":
        num = _eval_ast(args[0], env, zero_policy)
        den = _eval_ast(args[1], env, zero_policy)
        if den == 0:
            raise _ZeroDenominator()
        return num / den
    if op == "abs":
        return abs(_eval_ast(args[0], env, zero_policy))
    if op == "neg":
        return -_eval_ast(args[0], env, zero_policy)
    if op == "max":
        return max(_eval_ast(a, env, zero_policy) for a in args)
    if op == "min":
        return min(_eval_ast(a, env, zero_policy) for a in args)
    raise ValueError(f"Unsupported op: {op}")


def _exec_plugin(plugin_ref: str, extract: str | None, env: dict[str, Decimal | None], cmp: dict[str, Decimal | None], assump: dict[str, Decimal | None]) -> tuple[Decimal | None, str | None, str, list[str], dict[str, Any]]:
    def need(*keys: str) -> list[str]:
        return [k for k in keys if env.get(k) is None]

    def need_cmp(*keys: str) -> list[str]:
        return [f"comparative.{k}" for k in keys if cmp.get(k) is None and env.get(f"{k}_open") is None]

    def g_cmp(k: str) -> Decimal | None:
        return env.get(f"{k}_open") if env.get(f"{k}_open") is not None else cmp.get(k)

    if plugin_ref == "statements.cfo":
        miss = need("net_income", "depreciation", "receivables", "inventory", "payables") + need_cmp("receivables", "inventory", "payables")
        if miss:
            return None, None, "INCOMPLETE", miss, {}
        d_ar = env["receivables"] - g_cmp("receivables")  # type: ignore[operator]
        d_inv = env["inventory"] - g_cmp("inventory")  # type: ignore[operator]
        d_ap = env["payables"] - g_cmp("payables")  # type: ignore[operator]
        cfo = env["net_income"] + env["depreciation"] - d_ar - d_inv + d_ap  # type: ignore[operator]
        return cfo, None, "COMPLETE", [], {"d_ar": str(d_ar), "d_inv": str(d_inv), "d_ap": str(d_ap)}

    if plugin_ref == "statements.cfi":
        miss = need("non_current_assets", "depreciation", "short_term_investments") + need_cmp("non_current_assets", "short_term_investments")
        if miss:
            return None, None, "INCOMPLETE", miss, {}
        d_ppe = env["non_current_assets"] - g_cmp("non_current_assets")  # type: ignore[operator]
        d_sti = env["short_term_investments"] - g_cmp("short_term_investments")  # type: ignore[operator]
        cfi = -(d_ppe + env["depreciation"] + d_sti)  # type: ignore[operator]
        return cfi, None, "COMPLETE", [], {"net_capex": str(d_ppe + env["depreciation"]), "d_sti": str(d_sti)}  # type: ignore[operator]

    if plugin_ref == "statements.cff":
        miss = need("short_term_debt", "long_term_debt", "share_capital") + need_cmp("short_term_debt", "long_term_debt", "share_capital", "retained_earnings")
        if miss:
            return None, None, "INCOMPLETE", miss, {}
        div = env.get("INP-014")
        if div is None:
            div = g_cmp("retained_earnings") + env["net_income"] - env["retained_earnings"]  # type: ignore[operator]
        cff = (env["short_term_debt"] - g_cmp("short_term_debt")) + (env["long_term_debt"] - g_cmp("long_term_debt")) + (env["share_capital"] - g_cmp("share_capital")) - div  # type: ignore[operator]
        return cff, None, "COMPLETE", [], {"implied_dividends": str(div)}

    if plugin_ref == "scores.altman_z":
        miss = need("working_capital", "total_assets", "retained_earnings", "ebit", "market_cap", "total_liabilities", "revenue")
        if miss:
            return None, None, "INCOMPLETE", miss, {}
        ta, tl = env["total_assets"], env["total_liabilities"]
        if not ta or not tl:
            return None, None, "NOT_AVAILABLE", [], {}
        x1 = env["working_capital"] / ta  # type: ignore[operator]
        x2 = env["retained_earnings"] / ta  # type: ignore[operator]
        x3 = env["ebit"] / ta  # type: ignore[operator]
        x4 = env["market_cap"] / tl  # type: ignore[operator]
        x5 = env["revenue"] / ta  # type: ignore[operator]
        z = Decimal("1.2") * x1 + Decimal("1.4") * x2 + Decimal("3.3") * x3 + Decimal("0.6") * x4 + Decimal("1.0") * x5
        zone = "Safe" if z > Decimal("2.99") else ("Grey" if z >= Decimal("1.81") else "Distress")
        return z, zone, "COMPLETE", [], {"X1": str(x1), "X2": str(x2), "X3": str(x3), "X4": str(x4), "X5": str(x5), "zone": zone}

    if plugin_ref == "scores.altman_zpp":
        miss = need("working_capital", "total_assets", "retained_earnings", "ebit", "total_equity", "total_liabilities")
        if miss:
            return None, None, "INCOMPLETE", miss, {}
        ta, tl = env["total_assets"], env["total_liabilities"]
        if not ta or not tl:
            return None, None, "NOT_AVAILABLE", [], {}
        x1 = env["working_capital"] / ta  # type: ignore[operator]
        x2 = env["retained_earnings"] / ta  # type: ignore[operator]
        x3 = env["ebit"] / ta  # type: ignore[operator]
        x4 = env["total_equity"] / tl  # type: ignore[operator]
        zpp = Decimal("6.56") * x1 + Decimal("3.26") * x2 + Decimal("6.72") * x3 + Decimal("1.05") * x4
        zone = "Safe" if zpp > Decimal("2.6") else ("Grey" if zpp >= Decimal("1.1") else "Distress")
        return zpp, zone, "COMPLETE", [], {"X1": str(x1), "X2": str(x2), "X3": str(x3), "X4": str(x4), "zone": zone}

    if plugin_ref == "scores.piotroski_f":
        miss = need("net_income", "total_assets", "long_term_debt", "current_assets", "current_liabilities", "share_capital", "gross_profit", "revenue") + need_cmp("net_income", "total_assets", "long_term_debt", "current_assets", "current_liabilities", "share_capital", "gross_profit", "revenue")
        cfo = env.get("STM-003") or env.get("operating_cash_flow")
        if cfo is None:
            miss.append("operating_cash_flow")
        if miss:
            return None, None, "INCOMPLETE", miss, {}
        ta_c, ta_p = env["total_assets"], g_cmp("total_assets")
        if not ta_c or not ta_p or not env["revenue"] or not g_cmp("revenue") or not env["current_liabilities"] or not g_cmp("current_liabilities"):
            return None, None, "NOT_AVAILABLE", [], {}
        roa_c, roa_p = env["net_income"] / ta_c, g_cmp("net_income") / ta_p  # type: ignore[operator]
        signals = {
            "roa_positive": int(roa_c > 0),
            "cfo_positive": int(cfo > 0),
            "roa_improved": int(roa_c > roa_p),
            "accrual": int(cfo > env["net_income"]),  # type: ignore[operator]
            "leverage_fell": int((env["long_term_debt"] / ta_c) < (g_cmp("long_term_debt") / ta_p)),  # type: ignore[operator]
            "liquidity_improved": int((env["current_assets"] / env["current_liabilities"]) > (g_cmp("current_assets") / g_cmp("current_liabilities"))),  # type: ignore[operator]
            "no_equity_issued": int(env["share_capital"] <= g_cmp("share_capital")),  # type: ignore[operator]
            "margin_improved": int((env["gross_profit"] / env["revenue"]) > (g_cmp("gross_profit") / g_cmp("revenue"))),  # type: ignore[operator]
            "turnover_improved": int((env["revenue"] / ta_c) > (g_cmp("revenue") / ta_p)),  # type: ignore[operator]
        }
        pts = Decimal(sum(signals.values()))
        band = "Strong" if pts >= 7 else ("Average" if pts >= 4 else "Weak")
        return pts, band, "COMPLETE", [], {"signals": signals, "band": band}

    if plugin_ref == "scores.beneish_m":
        miss = need("receivables", "revenue", "gross_profit", "current_assets", "non_current_assets", "total_assets", "depreciation", "opex", "net_income", "total_liabilities") + need_cmp("receivables", "revenue", "gross_profit", "current_assets", "non_current_assets", "total_assets", "depreciation", "opex", "total_liabilities")
        cfo = env.get("STM-003") or env.get("operating_cash_flow")
        if cfo is None:
            miss.append("operating_cash_flow")
        if miss:
            return None, None, "INCOMPLETE", miss, {}
        rev_c, rev_p = env["revenue"], g_cmp("revenue")
        ta_c, ta_p = env["total_assets"], g_cmp("total_assets")
        if not rev_c or not rev_p or not ta_c or not ta_p:
            return None, None, "NOT_AVAILABLE", [], {}
        dsri = (env["receivables"] / rev_c) / (g_cmp("receivables") / rev_p)  # type: ignore[operator]
        gmi = (g_cmp("gross_profit") / rev_p) / (env["gross_profit"] / rev_c)  # type: ignore[operator]
        soft_c = Decimal("1") - (env["current_assets"] + env["non_current_assets"]) / ta_c  # type: ignore[operator]
        soft_p = Decimal("1") - (g_cmp("current_assets") + g_cmp("non_current_assets")) / ta_p  # type: ignore[operator]
        aqi = Decimal("1") if soft_p == 0 else soft_c / soft_p
        sgi = rev_c / rev_p  # type: ignore[operator]
        dep_ppe_c = env.get("depreciable_ppe") if env.get("depreciable_ppe") is not None else env["non_current_assets"]
        dep_ppe_p = g_cmp("depreciable_ppe") if g_cmp("depreciable_ppe") is not None else (g_cmp("non_current_assets") - (g_cmp("land") or Decimal("0")))  # type: ignore[operator]
        dep_c = env["depreciation"] / (env["depreciation"] + dep_ppe_c)  # type: ignore[operator]
        dep_p = g_cmp("depreciation") / (g_cmp("depreciation") + dep_ppe_p)  # type: ignore[operator]
        depi = Decimal("1") if dep_c == 0 else dep_p / dep_c
        sga_c = env.get("sga") if env.get("sga") is not None else (env["opex"] - (env.get("rd") or Decimal("0")))  # type: ignore[operator]
        sga_p = g_cmp("sga") if g_cmp("sga") is not None else (g_cmp("opex") - (g_cmp("rd") or Decimal("0")))  # type: ignore[operator]
        sgai = (sga_c / rev_c) / (sga_p / rev_p)  # type: ignore[operator]
        lvgi = (env["total_liabilities"] / ta_c) / (g_cmp("total_liabilities") / ta_p)  # type: ignore[operator]
        tata = (env["net_income"] - cfo) / ta_c  # type: ignore[operator]
        m = (
            Decimal("-4.84")
            + Decimal("0.920") * dsri
            + Decimal("0.528") * gmi
            + Decimal("0.404") * aqi
            + Decimal("0.892") * sgi
            + Decimal("0.115") * depi
            - Decimal("0.172") * sgai
            + Decimal("4.679") * tata
            - Decimal("0.327") * lvgi
        )
        verdict = "Investigate" if m > Decimal("-1.78") else "Low"
        return m, verdict, "COMPLETE", [], {"dsri": str(dsri), "gmi": str(gmi), "aqi": str(aqi), "sgi": str(sgi), "depi": str(depi), "sgai": str(sgai), "lvgi": str(lvgi), "tata": str(tata), "verdict": verdict}

    if plugin_ref == "treasury.surplus_analysis":
        miss = [k for k in ("min_operating_cash_days", "sti_market_yield") if env.get(k) is None] + need("cogs", "opex", "finance_cost", "tax", "cash", "short_term_investments", "total_debt")
        if miss:
            return None, None, "INCOMPLETE", miss, {}
        tax_r, eff_rate = _tax_rate(env, miss), _debt_cost(env, miss)
        if miss:
            return None, None, "INCOMPLETE", miss, {}
        res = treasury.surplus_analysis(treasury.SurplusAnalysisRequest(
            cogs=str(env["cogs"]), opex=str(env["opex"]), interest_expense=str(env["finance_cost"]),
            tax_expense=str(env["tax"]), cash=str(env["cash"]), short_term_investments=str(env["short_term_investments"]),
            total_debt=str(env["total_debt"]), days_in_year=int(env.get("days_in_year") or 365),
            min_cash_days=str(env["min_operating_cash_days"]), effective_interest_rate=str(eff_rate),
            sti_market_yield=str(env["sti_market_yield"]), tax_rate=str(tax_r),
        ))
        return Decimal(res["after_tax_debt_prepay_saving"]), res["recommendation"], "COMPLETE", [], res

    if plugin_ref == "planning.flexed_bridge":
        miss = need("revenue", "cogs", "opex") + need_cmp("revenue", "cogs", "opex")
        g = env.get("revenue_growth_y1")
        if g is None:
            miss.append("revenue_growth_y1")
        if miss:
            return None, None, "INCOMPLETE", miss, {}
        res = planning.flexed_bridge(planning.FlexedBridgeRequest(lines=[
            {"key": "rev", "label": "Revenue", "prior_actual": str(g_cmp("revenue")), "actual": str(env["revenue"]), "budget_growth": str(g), "cost_behavior": "REVENUE"},
            {"key": "cogs", "label": "COGS", "prior_actual": str(g_cmp("cogs")), "actual": str(env["cogs"]), "budget_growth": str(g), "cost_behavior": "VARIABLE"},
            {"key": "opex", "label": "Opex", "prior_actual": str(g_cmp("opex")), "actual": str(env["opex"]), "budget_growth": str(g), "cost_behavior": "FIXED"},
        ]))
        eb = res["ebitda_bridge"]
        return Decimal(eb["actual_ebitda"]), None, "COMPLETE", [], eb

    if plugin_ref == "planning.afn_growth":
        miss = need("net_income", "total_equity", "total_assets", "short_term_investments", "payables", "revenue")
        g = env.get("revenue_growth_y1")
        if g is None:
            miss.append("revenue_growth_y1")
        if miss:
            return None, None, "INCOMPLETE", miss, {}
        s0 = env["revenue"]  # type: ignore[assignment]
        if s0 <= 0 or env.get("dividend_payout_ratio") is None:  # type: ignore[operator]
            return None, None, "INCOMPLETE", (["revenue above zero"] if s0 <= 0 else []) + (["dividend_payout_ratio"] if env.get("dividend_payout_ratio") is None else []), {}  # type: ignore[operator]
        s1 = s0 * (Decimal("1") + g)  # type: ignore[operator]
        margin = env["net_income"] / s0  # type: ignore[operator]
        res = planning.afn_growth(planning.AFNGrowthRequest(
            net_income=str(env["net_income"]), equity=str(env["total_equity"]), total_assets=str(env["total_assets"]),
            short_term_investments=str(env["short_term_investments"]), payables=str(env["payables"]),
            revenue_s0=str(s0), revenue_s1=str(s1), net_margin_s1=str(margin),
            payout_ratio=str(env["dividend_payout_ratio"]), planned_growth=str(g),
        ))
        # The registry names the result it wants either way (sgr or sgr_pct); an unknown name is an error, never AFN by
        # default, which once made the growth rates read as the funding amount.
        key = {"sgr": "sgr_pct", "sgr_pct": "sgr_pct", "igr": "igr_pct", "igr_pct": "igr_pct", "afn": "afn"}.get(extract or "afn")
        if key is None:
            return None, None, "INCOMPLETE", [f"unknown result '{extract}' for planning.afn_growth"], {}
        return Decimal(res[key]), None, "COMPLETE", [], res

    if plugin_ref == "planning.scenario_suite":
        miss = need("revenue", "non_current_assets", "total_debt", "cash", "short_term_investments", "receivables", "inventory", "payables", "retained_earnings", "share_capital")
        for ak in ("terminal_growth_rate", "forecast_da_rate", "scheduled_ltd_repayment", "shares_outstanding", "revenue_growth_y1"):
            if env.get(ak) is None:
                miss.append(ak)
        miss += need("gross_profit", "opex", "cogs") + [k for k in ("growth_fade_pp", "capex_pct_revenue", "dividend_payout_ratio") if env.get(k) is None]
        i_rate, tax_r = _debt_cost(env, miss), _tax_rate(env, miss)
        if not miss and (env["revenue"] <= 0 or env["cogs"] <= 0):  # type: ignore[operator]
            miss.append("revenue and cost of sales above zero")
        if miss:
            return None, None, "INCOMPLETE", miss, {}
        rev = env["revenue"]
        gm = env["gross_profit"] / rev  # type: ignore[operator]
        op_pct = env["opex"] / rev  # type: ignore[operator]
        days = Decimal(str(env.get("days_in_year") or 365))
        dso = (env["receivables"] / rev) * days  # type: ignore[operator]
        dio = (env["inventory"] / env["cogs"]) * days  # type: ignore[operator]
        dpo = (env["payables"] / env["cogs"]) * days  # type: ignore[operator]
        # A company without a land account holds no land: zero is the ledger's answer, not an assumption.
        land_v = env.get("land") or Decimal("0")
        res = planning.scenario_suite(planning.ScenarioSuiteRequest(
            base_revenue=str(rev), base_depreciable_ppe=str(env["non_current_assets"] - land_v),  # type: ignore[operator]
            base_land=str(land_v), base_total_debt=str(env["total_debt"]), base_cash=str(env["cash"]),
            base_sti=str(env["short_term_investments"]), base_ar=str(env["receivables"]),
            base_inventory=str(env["inventory"]), base_ap=str(env["payables"]),
            base_retained_earnings=str(env["retained_earnings"]), base_share_capital=str(env["share_capital"]),
            terminal_growth=str(env["terminal_growth_rate"]), depreciation_rate=str(env["forecast_da_rate"]),
            tax_rate=str(tax_r), payout_ratio=str(env["dividend_payout_ratio"]),
            scheduled_debt_repayment=str(env["scheduled_ltd_repayment"]), shares_outstanding=str(env["shares_outstanding"]),
            days_in_year=int(days),
            scenarios={
                "BASE": {
                    "rev_growth_y1": str(env["revenue_growth_y1"]),
                    "growth_fade": str(env["growth_fade_pp"]),
                    "gross_margin": str(gm),
                    "sm_pct": str(op_pct), "rd_pct": "0", "ga_pct": "0",
                    "capex_pct": str(env["capex_pct_revenue"]),
                    "dso": str(dso), "dio": str(dio), "dpo": str(dpo), "interest_rate": str(i_rate),
                }
            },
        ))
        return Decimal(res["projection"][4]["revenue"]), "Year 5 Revenue", "COMPLETE", [], {"y1": res["projection"][0], "y5": res["projection"][4]}

    if plugin_ref == "corporate.wacc":
        miss = need("market_cap", "total_debt") + [k for k in ("risk_free_rate", "equity_beta", "equity_risk_premium") if env.get(k) is None]
        tax_r, kd = _tax_rate(env, miss), _debt_cost(env, miss)
        if miss:
            return None, None, "INCOMPLETE", miss, {}
        tax_pct, kd_pct = tax_r * 100, kd * 100  # type: ignore[operator]
        res = corporate.run_model(corporate.ModelRequest(engine="WACC", assumptions={
            "risk_free_rate": str(env["risk_free_rate"] * 100),  # type: ignore[operator]
            "beta": str(env["equity_beta"]),
            "equity_risk_premium": str(env["equity_risk_premium"] * 100),  # type: ignore[operator]
            "pre_tax_cost_of_debt": str(kd_pct),
            "tax_rate": str(tax_pct),
            "equity_value": str(env["market_cap"]),
            "debt_value": str(env["total_debt"]),
        }))
        if not res.get("valid", True) or "summary" not in res:
            return None, res.get("message") or "WACC model unavailable", "NOT_AVAILABLE", [], res
        wacc_val = next((f["value"] for f in res["summary"] if "WACC" in f["label"]), None)
        return (_to_dec(wacc_val) if wacc_val is not None else None), None, "COMPLETE", [], res

    if plugin_ref == "corporate.capital_structure":
        miss = need("market_cap", "total_debt", "total_equity") + [k for k in ("risk_free_rate", "equity_beta", "equity_risk_premium") if env.get(k) is None]
        tax_r = _tax_rate(env, miss)
        if miss:
            return None, None, "INCOMPLETE", miss, {}
        tax_pct = tax_r * 100  # type: ignore[operator]
        res = corporate.run_model(corporate.ModelRequest(engine="CAPITAL_STRUCTURE", assumptions={
            "total_debt": str(env["total_debt"]),
            "book_equity": str(env["total_equity"]),
            "market_equity": str(env["market_cap"]),
            "risk_free_rate": str(env["risk_free_rate"] * 100),  # type: ignore[operator]
            "levered_beta": str(env["equity_beta"]),
            "equity_risk_premium": str(env["equity_risk_premium"] * 100),  # type: ignore[operator]
            "tax_rate": str(tax_pct),
        }))
        if not res.get("valid", True) or "summary" not in res:
            return None, res.get("message") or "Capital structure model unavailable", "NOT_AVAILABLE", [], res
        bu = next((f["value"] for f in res["summary"] if "Unlevered beta" in f["label"]), None)
        return (_to_dec(bu) if bu is not None else None), None, "COMPLETE", [], res

    if plugin_ref == "corporate.eva":
        wacc_val = env.get("CORP-C03-WACC")
        miss = need("ebit", "total_debt", "total_equity", "cash", "short_term_investments", "market_cap")
        if wacc_val is None:
            miss.append("CORP-C03-WACC")
        tax_r = _tax_rate(env, miss)
        if miss:
            return None, None, "INCOMPLETE", miss, {}
        tax_pct = tax_r * 100  # type: ignore[operator]
        res = corporate.run_model(corporate.ModelRequest(engine="EVA", assumptions={
            "ebit": str(env["ebit"]), "tax_rate": str(tax_pct),
            "total_debt": str(env["total_debt"]), "book_equity": str(env["total_equity"]),
            "cash": str(env["cash"]), "short_term_investments": str(env["short_term_investments"]),
            "wacc": str(wacc_val), "market_cap": str(env["market_cap"]),
            **({"net_income": str(env["net_income"])} if env.get("net_income") is not None else {}),
            **({"total_assets": str(env["total_assets"])} if env.get("total_assets") is not None else {}),
        }))
        if not res.get("valid", True) or "summary" not in res:
            return None, res.get("message") or "EVA model unavailable", "NOT_AVAILABLE", [], res
        eva_val = next((f["value"] for f in res["summary"] if "Economic value added" in f["label"]), None)
        return (_to_dec(eva_val) if eva_val is not None else None), None, "COMPLETE", [], res

    if plugin_ref == "assurance.schedule_iii":
        miss = need("current_assets", "current_liabilities", "total_debt", "total_equity", "total_assets", "revenue", "cogs", "net_income", "depreciation", "finance_cost", "ebit", "inventory", "receivables", "payables", "short_term_investments") + need_cmp("current_assets", "current_liabilities", "total_debt", "total_equity", "total_assets", "revenue", "cogs", "net_income", "depreciation", "finance_cost", "ebit", "inventory", "receivables", "payables", "short_term_investments")
        if miss:
            return None, None, "INCOMPLETE", miss, {}
        def snap(s: dict[str, Decimal | None], label: str) -> dict[str, Any]:
            return {
                "label": label, "current_assets": str(s["current_assets"]), "current_liabilities": str(s["current_liabilities"]),
                "total_debt": str(s["total_debt"]), "total_equity": str(s["total_equity"]), "total_assets": str(s["total_assets"]),
                "revenue": str(s["revenue"]), "cogs": str(s["cogs"]), "net_income": str(s["net_income"]),
                "depreciation": str(s["depreciation"]), "interest_expense": str(s["finance_cost"]), "ebit": str(s["ebit"]),
                "inventory": str(s["inventory"]), "receivables": str(s["receivables"]), "payables": str(s["payables"]),
                "short_term_investments": str(s["short_term_investments"]), "principal_repaid": str(s.get("principal_reduction_actual") or s.get("scheduled_ltd_repayment") or 0),
            }
        cmp_full = {k: g_cmp(k) for k in ("current_assets", "current_liabilities", "total_debt", "total_equity", "total_assets", "revenue", "cogs", "net_income", "depreciation", "finance_cost", "ebit", "inventory", "receivables", "payables", "short_term_investments")}
        cmp_full["scheduled_ltd_repayment"] = env.get("scheduled_ltd_repayment")
        res = assurance.schedule_iii(assurance.ScheduleIIIRequest(current=snap(env, "Current"), comparative=snap(cmp_full, "Comparative")))
        return Decimal(res["explain_count"]), f"{res['explain_count']} ratio(s) > 25%", "COMPLETE", [], res

    if plugin_ref == "anomalies.statement_movements":
        miss = need("revenue", "cogs", "net_income", "total_assets") + need_cmp("revenue", "cogs", "net_income", "total_assets")
        if miss:
            return None, None, "INCOMPLETE", miss, {}
        # Overall materiality from R07 when it ran, else the company's percentage of profit before tax; performance
        # materiality from the platform setting. Neither is assumed.
        mat = env.get("AUD-R07-MAT")
        if mat is None and env.get("audit_materiality_pct") is not None and env.get("profit_before_tax") is not None:
            mat = env["profit_before_tax"] * env["audit_materiality_pct"]  # type: ignore[operator]
        if mat is None or env.get("audit_performance_materiality_pct") is None:
            return None, None, "INCOMPLETE", (["AUD-R07-MAT or audit_materiality_pct"] if mat is None else []) + (["audit_performance_materiality_pct"] if env.get("audit_performance_materiality_pct") is None else []), {}
        perf_mat = mat * env["audit_performance_materiality_pct"]  # type: ignore[operator]
        lines = [
            {"key": k, "label": k.replace("_", " ").title(), "statement": "PL" if k in ("revenue", "cogs", "net_income") else "BS", "prior": str(g_cmp(k)), "current": str(env[k])}
            for k in ("revenue", "cogs", "net_income", "total_assets") if env.get(k) is not None and g_cmp(k) is not None
        ]
        if env.get("anomaly_movement_pct_threshold") is None or env.get("anomaly_consistency_tolerance") is None:
            return None, None, "INCOMPLETE", [k for k in ("anomaly_movement_pct_threshold", "anomaly_consistency_tolerance") if env.get(k) is None], {}
        res = anomalies.statement_movements(anomalies.StatementMovementsRequest(
            lines=lines, amount_threshold=str(perf_mat), pct_threshold=str(env["anomaly_movement_pct_threshold"]),
            consistency_tolerance=str(env["anomaly_consistency_tolerance"])))
        return Decimal(res["flagged_count"]), f"{res['flagged_count']} flagged", "COMPLETE", [], res

    return None, None, "NOT_AVAILABLE", [plugin_ref], {}


CALCULATION_STATUSES = (
    "ACTUAL", "CALCULATED", "ESTIMATED", "FORECAST", "SCENARIO", "PARTIAL", "MISSING_INPUT", "UNMAPPED", "UNVERIFIED",
    "NOT_APPLICABLE", "BLOCKED",
)


def _source_of(var: str, req: "ExecuteDagRequest") -> str:
    """Where a raw input comes from, in words, so a missing one says where to look."""
    if var.endswith("_open"):
        return "Opening balance: posted journals before the period (or the prior year's upload)"
    if " or " in var:
        var = var.split(" or ")[-1].strip()
    if var in req.assumptions:
        return "Company assumptions (company settings)"
    return "Posted journals (ledger measure)"


def _action(missing: list[str], req: "ExecuteDagRequest", lead: str = "") -> str:
    """What to do about missing inputs, naming each one and the place it is provided."""
    settings = [_words(m) for m in missing if _source_of(m, req).startswith("Company assumptions")]
    ledger = [_words(m) for m in missing if not _source_of(m, req).startswith("Company assumptions")]
    parts = []
    if settings:
        parts.append(f"Set {', '.join(settings)} in the company's assumptions (Company settings).")
    if ledger:
        parts.append(f"Post or upload figures for {', '.join(ledger)}.")
    return " ".join(([lead] if lead else []) + parts)


_INPUT_WORDS = {
    "revenue_growth_y1": "revenue growth for year 1", "growth_fade_pp": "growth fade (points a year)", "forecast_da_rate": "forecast depreciation rate",
    "scheduled_ltd_repayment": "scheduled long-term debt repayment", "sti_market_yield": "short-term investment yield",
    "min_operating_cash_days": "minimum operating cash (days)", "capex_pct_revenue": "capex as % of revenue", "audit_materiality_pct": "audit materiality %",
}


def _words(key: str) -> str:
    """An input's name as people say it: share_price → share price, comparative.share_capital → share capital last period."""
    if key.startswith("comparative."):
        return f"{_words(key.split('.', 1)[1])} last period"
    if " or " in key:  # "AUD-R07-MAT or audit_materiality_pct": the input a person can give is the last one
        return _words(key.split(" or ")[-1])
    return _INPUT_WORDS.get(key, key.replace("_pct", " %").replace("_", " ").strip())


def _classify(d: FormulaDefinitionIn, status: str, value: Decimal | None, missing: list[str], by_id: dict, dag: dict,
              req: "ExecuteDagRequest", env: dict[str, Decimal | None], roots: list[str] | None = None) -> tuple[str, dict[str, Any] | None]:
    """The brief's calculation status for one result, with what is missing, where it should come from, which other
    calculations it holds up, and what to do. Nothing unavailable is left unexplained."""
    metrics = {f.metric_key: fid for fid, f in by_id.items()}
    affected = [x for x in _compute_impact(dag, [d.formula_id]) if x != d.formula_id]

    def explain(inputs: list[str], sources: list[str], action: str, reason: str | None = None) -> dict[str, Any]:
        return {"missing_inputs": inputs, "required_sources": sources, "affected_calculations": affected, "recommended_action": action,
                **({"reason": reason} if reason else {})}

    for key in d.requires_positive:
        dv = env.get(key)
        if dv is not None and dv <= ZERO:
            return "NOT_APPLICABLE", explain([], [], "None: the measure does not apply in this period.",
                                             d.not_applicable_reason or f"{key} is not above zero.")
    if value is None:
        if "zero_denominator" in missing:
            return "NOT_APPLICABLE", explain([], [], "None: the measure does not apply while its denominator is zero.",
                                             d.not_applicable_reason or "Its denominator is zero, so the ratio has no meaning.")
        upstream = [m for m in missing if m in by_id or m in metrics]
        raw = [m for m in missing if m not in upstream]
        if upstream and not raw:
            ids = sorted({metrics.get(m, m) for m in upstream})
            waiting_on = ", ".join(by_id[i].name for i in ids if i in by_id) or ", ".join(ids)
            base = [r for r in (roots or []) if r not in by_id and r not in metrics]
            if base:
                # Named by what is missing at the root, with where to provide it.
                return "BLOCKED", explain(base, [_source_of(r, req) for r in base], _action(base, req, f"It waits on {waiting_on}."))
            return "BLOCKED", explain(ids, [f"Formula {n}" for n in ids], f"It waits on {waiting_on}, which cannot be worked out yet.")
        if raw:
            ledger = [m for m in raw if _source_of(m, req).startswith("Posted journals")]
            if ledger and req.unmapped_lines:
                return "UNMAPPED", explain(raw, [_source_of(m, req) for m in raw],
                                           f"Map the {req.unmapped_lines} uploaded line(s) still without a confirmed account (Account Mapping).")
            return "MISSING_INPUT", explain(raw, [_source_of(m, req) for m in raw], _action(raw, req))
        return "MISSING_INPUT", explain(missing, [], "Provide the missing inputs.")
    if status == "INCOMPLETE":
        return "PARTIAL", explain(missing, [_source_of(m, req) for m in missing], "Some parts could not be worked out; provide the inputs named.")
    if req.data_issues and d.result_kind in ("INPUT", "DERIVED"):
        return "UNVERIFIED", explain([], [], "Resolve the data problems on Data Validation, then recalculate.", "; ".join(req.data_issues))
    if d.result_kind == "INPUT":
        return "ACTUAL", None
    if d.result_kind in ("FORECAST", "SCENARIO"):
        return d.result_kind, None
    if d.proxy_note:
        return "ESTIMATED", {"assumption": d.proxy_note}
    return "CALCULATED", None


@router.post("/validate-dag")
def validate_dag(req: DagValidateRequest) -> dict:
    dag = _build_dag(req.definitions)
    return {
        "valid": dag["valid"],
        "node_count": dag["node_count"],
        "duplicate_formula_ids": dag["duplicate_formula_ids"],
        "missing_formula_refs": dag["missing_formula_refs"],
        "circular_dependencies": dag["circular_dependencies"],
        "levels": dag["levels"],
        "execution_order": dag["execution_order"],
        "upstream": dag["upstream"],
        "downstream": dag["downstream"],
    }


@router.post("/impact")
def impact(req: ImpactRequest) -> dict:
    dag = _build_dag(req.definitions)
    if dag["circular_dependencies"]:
        raise HTTPException(status_code=422, detail={"code": "CIRCULAR_DEPENDENCY", "cycle": dag["circular_dependencies"]})
    affected = _compute_impact(dag, req.changed_keys)
    return {
        "changed_keys": req.changed_keys,
        "affected_formula_ids": affected,
        "count": len(affected),
        "execution_order": affected,
    }


@router.post("/execute")
def execute_dag(req: ExecuteDagRequest) -> dict:
    dag = _build_dag(req.definitions)
    if dag["circular_dependencies"]:
        raise HTTPException(status_code=422, detail={"code": "CIRCULAR_DEPENDENCY", "cycle": dag["circular_dependencies"]})

    # Seed environment from normalized inputs + persisted assumptions + prior results (for incremental runs)
    env: dict[str, Decimal | None] = {}
    for k, v in req.prior_results.items():
        if (dv := _to_dec(v)) is not None:
            env[k] = dv
    for k, v in req.inputs.items():
        if (dv := _to_dec(v)) is not None:
            env[k] = dv
    for k, v in req.assumptions.items():
        if (dv := _to_dec(v)) is not None:
            env[k] = dv
    cmp_env: dict[str, Decimal | None] = {}
    for k, v in req.comparative_inputs.items():
        if (dv := _to_dec(v)) is not None:
            cmp_env[k] = dv

    # Opening figures: the registry's own formulas run on the comparative period's inputs, so opening equity or opening
    # payables have the same definition as their closing counterparts. A value the caller supplied is kept.
    if cmp_env:
        opening: dict[str, Decimal | None] = dict(cmp_env)
        for ofid in dag["execution_order"]:
            od = dag["by_id"][ofid]
            ospec = od.expression_spec or {}
            if not ospec or "plugin" in ospec:
                continue
            try:
                ov = _quant(_eval_ast(ospec, opening, od.zero_denominator_policy), od.precision_digits, od.rounding_mode)
            except (_MissingInput, _ZeroDenominator):
                continue
            opening[ofid] = ov
            opening[od.metric_key] = ov
        for k, v in opening.items():
            if v is not None and not k[:1].isupper():
                env.setdefault(f"{k}_open", v)

    if req.target_formula_ids:
        target_set = set(req.target_formula_ids)
        scope = [fid for fid in dag["execution_order"] if fid in target_set]
    elif req.changed_keys:
        scope = _compute_impact(dag, req.changed_keys)
    else:
        scope = list(dag["execution_order"])

    by_id: dict[str, FormulaDefinitionIn] = dag["by_id"]
    level_index = {fid: idx for idx, batch in enumerate(dag["levels"]) for fid in batch}
    now_iso = datetime.now(timezone.utc).isoformat()
    results: list[dict[str, Any]] = []
    refs_env: dict[str, list[dict[str, Any]]] = {k: list(v) for k, v in req.source_references.items()}

    def _collect_refs(var_names: set[str]) -> list[dict[str, Any]]:
        collected: list[dict[str, Any]] = []
        seen_ref_keys: set[tuple[str, str]] = set()
        visited_vars: set[str] = set()
        stack = sorted(var_names)
        while stack:
            v = stack.pop(0)
            if v in visited_vars:
                continue
            visited_vars.add(v)
            direct_refs = refs_env.get(v)
            if direct_refs:
                for ref in direct_refs:
                    rkey = (str(ref.get("account_id", "")), str(ref.get("amount", "")))
                    if rkey not in seen_ref_keys:
                        seen_ref_keys.add(rkey)
                        collected.append(ref)
            elif v in by_id:
                up = by_id[v]
                up_vars: set[str] = set(up.dependencies)
                if up.expression_spec:
                    _collect_vars(up.expression_spec, up_vars)
                for uv in sorted(up_vars):
                    if uv not in visited_vars:
                        stack.append(uv)
        return collected

    metric_fid = {f.metric_key: f_id for f_id, f in by_id.items()}
    root_missing: dict[str, list[str]] = {}
    for fid in scope:
        d = by_id[fid]
        spec = d.expression_spec or {}
        used_vars: set[str] = set()
        _collect_vars(spec, used_vars)
        used_vars.update(d.dependencies)
        used_inputs = {v: (str(env[v]) if env.get(v) is not None else None) for v in sorted(used_vars) if v in env or v in d.dependencies}
        src_refs = _collect_refs(used_vars)

        result_val: Decimal | None = None
        result_text: str | None = None
        status = "COMPLETE"
        missing_deps: list[str] = []
        intermediate: dict[str, Any] = {}

        if "plugin" in spec:
            result_val, result_text, status, missing_deps, intermediate = _exec_plugin(
                str(spec["plugin"]), spec.get("extract"), env, cmp_env, {k: _to_dec(v) for k, v in req.assumptions.items()}
            )
            if result_val is not None:
                result_val = _quant(result_val, d.precision_digits, d.rounding_mode)
        else:
            try:
                raw = _eval_ast(spec, env, d.zero_denominator_policy)
                result_val = _quant(raw, d.precision_digits, d.rounding_mode)
            except _MissingInput as mi:
                status = "INCOMPLETE"
                missing_deps = sorted(set(mi.missing))
            except _ZeroDenominator:
                status = "NOT_AVAILABLE"
                missing_deps = ["zero_denominator"]

        # What is missing at the root: a figure that waits on another formula waits on what that formula is missing, so a
        # blocked result names the share price or the assumption a person can provide, not the formula in between.
        if result_val is None and missing_deps:
            roots: set[str] = set()
            for m in missing_deps:
                up = m if m in by_id else metric_fid.get(m)
                roots.update(root_missing.get(up, [up]) if up else [m])
            root_missing[fid] = sorted(roots)
        calc_status, explanation = _classify(d, status, result_val, missing_deps, by_id, dag, req, env, root_missing.get(fid))
        if calc_status == "NOT_APPLICABLE" and result_val is not None:
            # A number that does not apply (a tax rate on a loss) is withheld rather than shown.
            result_val, status = None, "NOT_AVAILABLE"
        if result_val is not None:
            env[fid] = result_val
            env[d.metric_key] = result_val
        if src_refs:
            refs_env[fid] = src_refs
            refs_env[d.metric_key] = src_refs

        results.append({
            "formula_id": fid,
            "formula_version": d.formula_version,
            "metric": d.metric_key,
            "name": d.name,
            "module_code": d.module_code,
            "schedule_ref": d.schedule_ref,
            "basis": d.basis_mode,
            "execution_level": level_index.get(fid, 0),
            "inputs": used_inputs,
            "intermediate": intermediate,
            "result": str(result_val) if result_val is not None else None,
            "result_text": result_text,
            "status": status,
            "calculation_status": calc_status,
            "explanation": explanation,
            "missing_dependencies": missing_deps,
            "source_references": src_refs,
            "calculation_timestamp": now_iso,
        })

    return {
        "valid": True,
        "dag_levels": dag["levels"],
        "scope_count": len(scope),
        "complete_count": sum(1 for r in results if r["status"] == "COMPLETE"),
        "incomplete_count": sum(1 for r in results if r["status"] == "INCOMPLETE"),
        "status_counts": {k: sum(1 for r in results if r["calculation_status"] == k) for k in sorted({r["calculation_status"] for r in results})},
        "results": results,
    }


# ---------------------------------------------------------------------------------------------------------------------
# Registry inputs. The formula registry's raw inputs are built here from ledger rows, by account subtype and tag, so the
# API holds no second copy of the arithmetic. A row's tags come from plan_account_tags (LAND, SHARE_CAPITAL,
# RESEARCH_DEVELOPMENT) and from the company's control accounts (RETAINED_EARNINGS); nothing is decided by account name.

class InputRow(BaseModel):
    account_id: str
    code: str = ""
    name: str = ""
    statement: str
    section: str = ""
    subtype: str = ""
    normal_side: str
    debit: Decimal = Decimal(0)
    credit: Decimal = Decimal(0)
    is_debt: bool = False
    tags: list[str] = Field(default_factory=list)


class PeriodRows(BaseModel):
    closing: list[InputRow]
    movements: list[InputRow]


class InputsRequest(BaseModel):
    current: PeriodRows
    comparative: PeriodRows | None = None


# Buckets that are zero when the company has no such account (a true ledger zero); every other bucket is missing then.
# Total equity (equity_total) is every equity account plus profit not yet closed, whatever is tagged. Share capital and
# retained earnings exist only where an account carries their tag; otherwise they are missing, never zero, so a measure
# that needs them (new shares issued, implied dividends) says so instead of reading a false zero.
OPTIONAL_BUCKETS = {"short_term_investments", "other_current_assets", "land", "short_term_debt", "other_current_liabilities",
                    "other_non_current_liabilities", "other_equity", "other_income", "rd"}
BUCKETS = ["cash", "short_term_investments", "receivables", "inventory", "other_current_assets", "non_current_assets", "land",
           "payables", "short_term_debt", "other_current_liabilities", "long_term_debt", "other_non_current_liabilities",
           "retained_earnings", "share_capital", "other_equity", "equity_total", "revenue", "other_income", "cogs", "opex", "rd", "sga",
           "depreciation", "finance_cost", "tax"]
BS_BUCKET = {"CASH": "cash", "SHORT_TERM_INVESTMENT": "short_term_investments", "RECEIVABLES": "receivables",
             "INVENTORY": "inventory", "OTHER_CURRENT_ASSET": "other_current_assets", "NON_CURRENT_ASSET": "non_current_assets",
             "PAYABLES": "payables", "SHORT_TERM_DEBT": "short_term_debt", "LONG_TERM_DEBT": "long_term_debt"}
PL_BUCKET = {"REVENUE": "revenue", "OTHER_INCOME": "other_income", "COGS": "cogs", "OPEX": "opex", "DEPRECIATION": "depreciation",
             "FINANCE_COST": "finance_cost", "TAX": "tax"}


def _signed(r: InputRow) -> Decimal:
    net = r.debit - r.credit
    return -net if r.normal_side == "CREDIT" else net


def _period_inputs(p: PeriodRows) -> tuple[dict[str, str | None], dict[str, list[dict]], bool]:
    if not p.closing and not p.movements:
        return {}, {}, False
    buckets: dict[str, Decimal] = {}
    refs: dict[str, list[dict]] = {}

    def add(key: str, amount: Decimal, row: InputRow | None = None) -> None:
        buckets[key] = buckets.get(key, ZERO) + amount
        if row is not None and amount != ZERO:
            refs.setdefault(key, []).append({"account_id": row.account_id, "code": row.code, "name": row.name, "subtype": row.subtype,
                                             "amount": format(amount, "f")})

    results = ZERO
    for r in p.closing:
        amt = _signed(r)
        if r.statement == "PL":
            # Profit and loss not yet closed to retained earnings belongs to them at the period end.
            results += amt if r.section in ("REVENUE", "OTHER_INCOME") else -amt
            continue
        if r.subtype in BS_BUCKET:
            add(BS_BUCKET[r.subtype], amt, r)
            if r.subtype == "NON_CURRENT_ASSET" and "LAND" in r.tags:
                add("land", amt, r)
        elif r.subtype == "OTHER_CURRENT_LIABILITY":
            add("short_term_debt" if r.is_debt else "other_current_liabilities", amt, r)
        elif r.subtype == "OTHER_NON_CURRENT_LIABILITY":
            add("long_term_debt" if r.is_debt else "other_non_current_liabilities", amt, r)
        elif r.subtype == "EQUITY":
            add("retained_earnings" if "RETAINED_EARNINGS" in r.tags else "share_capital" if "SHARE_CAPITAL" in r.tags else "other_equity", amt, r)
            add("equity_total", amt)
    has_equity = any(r.statement == "BS" and r.subtype == "EQUITY" for r in p.closing)
    if has_equity or results != ZERO:
        add("equity_total", results)
    # Profit not yet closed belongs to retained earnings, when the company has a retained earnings account.
    if "retained_earnings" in buckets:
        add("retained_earnings", results)
    for r in p.movements:
        if r.statement != "PL" or r.section not in PL_BUCKET:
            continue
        amt = _signed(r)
        add(PL_BUCKET[r.section], amt, r)
        if r.section == "OPEX":
            add("rd" if "RESEARCH_DEVELOPMENT" in r.tags else "sga", amt, r)
    values = {k: (format(buckets[k], "f") if k in buckets else ("0" if k in OPTIONAL_BUCKETS else None)) for k in BUCKETS}
    return values, refs, True


@router.post("/inputs")
def registry_inputs(req: InputsRequest) -> dict:
    """The registry's raw inputs for a period and, when given, its comparative period. Derived comparative figures
    (opening equity, opening payables) are not added up here: execute runs the registry's own formulas on the comparative
    inputs, so each figure has one definition."""
    values, refs, has_data = _period_inputs(req.current)
    out: dict[str, Any] = {"has_data": has_data, "values": values, "refs": refs, "comparative_values": {}}
    if req.comparative is not None:
        cmp_values, _, cmp_has = _period_inputs(req.comparative)
        if cmp_has:
            out["comparative_values"] = cmp_values
            debt_now = sum((Decimal(values[k] or "0") for k in ("short_term_debt", "long_term_debt")), ZERO)
            debt_before = sum((Decimal(cmp_values[k] or "0") for k in ("short_term_debt", "long_term_debt")), ZERO)
            # Debt repaid on the balance sheet's evidence: the fall in total debt, or nothing if debt rose.
            out["principal_reduction_actual"] = format(max(debt_before - debt_now, ZERO), "f")
    return out
