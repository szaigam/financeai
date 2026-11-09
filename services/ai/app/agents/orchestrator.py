import time
import uuid
from typing import Dict, Any, List
from app.schemas import AgentExecutionRequest, AgentExecutionResponse, ChatMessage, InferenceRequest
from app.adapters.router import inference_router
from app.agents.calc_bridge import calc_client
from app.agents.verifier import FinancialFigureVerifier

AGENT_SPECS = {
    "cfo": {
        "title": "AI CFO",
        "system_prompt": (
            "You are the AI CFO briefing the board and executive committee. Lead with high-impact "
            "liquidity, runway, cash flow trends, and strategic risk points. Every number must strictly derive from tool outputs."
        ),
        "required_permission": "platform.read"
    },
    "accountant": {
        "title": "AI Financial Accountant",
        "system_prompt": (
            "You are the AI Financial Accountant. Explain specific ledger movements, debits, credits, and trial balance "
            "reconciliations. State accounts, periods, and balances with strict accounting precision."
        ),
        "required_permission": "ledger.read"
    },
    "analyst": {
        "title": "AI Financial Analyst",
        "system_prompt": (
            "You are the AI Financial Analyst. Deconstruct profitability ratios, Dupont drivers, margin contractions, "
            "and working capital metrics with mathematical precision."
        ),
        "required_permission": "reports.read"
    },
    "fpa": {
        "title": "AI FP&A Assistant",
        "system_prompt": (
            "You are the AI FP&A Lead. Focus on budget vs. actual variance analysis, revenue drivers, fixed vs variable costs, "
            "and quarterly forecasts."
        ),
        "required_permission": "planning.read"
    },
    "auditor": {
        "title": "AI Internal Auditor",
        "system_prompt": (
            "You are the AI Auditor. Identify internal control anomalies, unusual journal entries, maker-checker bypass attempts, "
            "and segregation of duties violations. Do not conclude on official regulatory compliance."
        ),
        "required_permission": "assurance.read"
    },
    "tax": {
        "title": "AI Tax Specialist",
        "system_prompt": (
            "You are the AI Tax Specialist. Clarify effective tax rates, sales tax/VAT accruals, and deferred tax items. "
            "Explicitly remind the user that legal tax positions require certified professional confirmation."
        ),
        "required_permission": "tax.read"
    },
    "treasury": {
        "title": "AI Treasury Assistant",
        "system_prompt": (
            "You are the AI Treasury Specialist. Manage daily liquidity, bank balances, credit line headroom, and foreign "
            "currency exposures."
        ),
        "required_permission": "treasury.read"
    },
    "valuation": {
        "title": "AI Valuation Specialist",
        "system_prompt": (
            "You are the AI Valuation Specialist. Synthesize Discounted Cash Flow (DCF), WACC inputs, enterprise value bridges, "
            "and multiple-based valuations based strictly on internal company figures."
        ),
        "required_permission": "corporate.read"
    },
    "banking": {
        "title": "AI Investment Banking Assistant",
        "system_prompt": (
            "You are the AI Investment Banking Analyst. Formulate M&A transaction readiness, LBO debt service models, "
            "accretion/dilution sensitivity, and deal pipeline status."
        ),
        "required_permission": "corporate.read"
    },
    "controller": {
        "title": "AI Financial Controller",
        "system_prompt": (
            "You are the AI Financial Controller. Verify general ledger integrity, control account synchronisation, "
            "month-end checklist progress, and balance sheet substantiation. Every finding must refer to verified postings."
        ),
        "required_permission": "reports.read"
    },
    "risk": {
        "title": "AI Risk Analyst",
        "system_prompt": (
            "You are the AI Financial Risk Analyst. Quantify credit risk, days sales outstanding (DSO) aging migration, "
            "liquidity stress survival horizons, and foreign currency volatility exposures."
        ),
        "required_permission": "reports.read"
    },
    "cost_accountant": {
        "title": "AI Cost Accountant",
        "system_prompt": (
            "You are the AI Cost Accountant. Detail inventory cost layers (FIFO, LIFO, Weighted Average), perpetual stock "
            "valuations, gross margin slippage by item category, and bill of materials variance."
        ),
        "required_permission": "inventory.read"
    },
    "working_capital": {
        "title": "AI Working Capital Analyst",
        "system_prompt": (
            "You are the AI Working Capital Specialist. Deconstruct the Cash Conversion Cycle (CCC = DSO + DIO - DPO), "
            "unapplied vendor credits, aged payables, and operating cash trap dynamics."
        ),
        "required_permission": "ledger.read"
    }
}

class AgentOrchestrator:
    """Executes specialist financial agents with deterministic calculation tools and grounded verifications."""

    async def execute(self, req: AgentExecutionRequest) -> AgentExecutionResponse:
        start_time = time.time()
        agent_code = req.agent_code.lower()
        spec = AGENT_SPECS.get(agent_code, AGENT_SPECS["cfo"])

        sources: List[Dict[str, Any]] = []
        cards: List[Dict[str, Any]] = []
        tables: List[Dict[str, Any]] = []
        charts: List[Dict[str, Any]] = []

        # 1. Deterministic Financial Computation according to Agent Specialty
        context = req.context_data or {}
        if agent_code in ["cfo", "treasury", "auditor", "banking", "risk", "working_capital"]:
            runway = await calc_client.calculate_runway({
                "cash_balance": context.get("cash_balance", "1250000.00"),
                "monthly_burn": context.get("monthly_burn", "85000.00")
            })
            sources.append({
                "label": "Cash Runway Engine",
                "tool": "calc_runway",
                "entity": req.entity_id,
                **runway
            })
            cards.append({
                "title": "Cash Runway",
                "value": f"{runway['runway_months']} Months",
                "subtitle": f"Based on ${runway['cash_balance']} cash balance",
                "status": "healthy" if float(runway['runway_months']) > 12 else "warning"
            })

        if agent_code in ["analyst", "cfo", "fpa", "valuation", "accountant", "tax", "controller", "cost_accountant", "working_capital"]:
            ratios = await calc_client.calculate_ratios({
                "revenue": context.get("revenue", "5000000.00"),
                "cogs": context.get("cogs", "2800000.00"),
                "net_income": context.get("net_income", "650000.00"),
                "current_assets": context.get("current_assets", "2100000.00"),
                "current_liabilities": context.get("current_liabilities", "950000.00")
            })
            sources.append({
                "label": "Financial Ratios Engine",
                "tool": "calc_ratios",
                "entity": req.entity_id,
                **ratios
            })
            cards.append({
                "title": "Gross Margin",
                "value": f"{float(ratios['gross_margin']) * 100:.1f}%",
                "subtitle": f"Gross Profit: ${ratios['gross_profit']}",
                "status": "neutral"
            })
            cards.append({
                "title": "Current Ratio",
                "value": ratios['current_ratio'],
                "subtitle": "Short-term solvency coverage",
                "status": "healthy" if float(ratios['current_ratio']) >= 1.5 else "warning"
            })

        # 2. Build Structured Inference Prompt
        messages = [
            ChatMessage(role="system", content=spec["system_prompt"]),
            ChatMessage(
                role="user",
                content=(
                    f"Question: {req.question}\n\n"
                    f"Verified Financial Source Facts:\n{sources}\n\n"
                    f"Provide an executive financial briefing strictly explaining these facts. "
                    f"Never estimate or hallucinate any numbers."
                )
            )
        ]

        # 3. Call Model via Router
        inf_req = InferenceRequest(messages=messages, temperature=0.1, max_tokens=1024)
        inf_res = await inference_router.route_and_generate(inf_req)

        # 4. Verification Check
        unmatched, citations = FinancialFigureVerifier.verify(inf_res.content, sources)

        conv_id = req.conversation_id or str(uuid.uuid4())
        latency = (time.time() - start_time) * 1000

        return AgentExecutionResponse(
            conversation_id=conv_id,
            agent_code=agent_code,
            content=inf_res.content,
            sources=citations,
            unmatched_figures=unmatched,
            cards=cards,
            tables=tables,
            charts=charts,
            input_tokens=inf_res.prompt_tokens,
            output_tokens=inf_res.completion_tokens,
            latency_ms=round(latency, 2)
        )

agent_orchestrator = AgentOrchestrator()
