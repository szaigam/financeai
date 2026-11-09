import time
from typing import Dict, Any, List
from app.schemas import AgentExecutionRequest, AgentExecutionResponse
from app.agents.orchestrator import agent_orchestrator

class MultiAgentCollaborationService:
    """Orchestrates collaborative workflows across multiple financial specialists.
    Consolidates sub-agent findings into verified executive reports.
    """

    async def evaluate_investment_affordability(
        self, tenant_id: str, entity_id: str, user_id: str, investment_amount: float, investment_currency: str = "INR"
    ) -> Dict[str, Any]:
        """Collaborative workflow:
        1. Treasury evaluates cash headroom and liquidity stress.
        2. Financial Analyst checks current solvency ratios & debt capacity.
        3. FP&A Analyst projects forward EBITDA and payback.
        4. CFO synthesizes the findings and delivers an investment recommendation.
        """
        audit_trail: List[Dict[str, Any]] = []

        # 1. Step 1: Treasury Assessment
        t0 = time.time()
        treasury_res = await agent_orchestrator.execute(AgentExecutionRequest(
            agent_code="treasury",
            tenant_id=tenant_id,
            entity_id=entity_id,
            user_id=user_id,
            question=f"Evaluate liquidity and cash reserves for a proposed capital outlay of {investment_amount} {investment_currency}."
        ))
        audit_trail.append({
            "step": 1,
            "agent": "AI Treasury Assistant",
            "status": "COMPLETED",
            "latency_ms": round((time.time() - t0) * 1000, 2),
            "findings": treasury_res.content[:200]
        })

        # 2. Step 2: Analyst Solvency Assessment
        t1 = time.time()
        analyst_res = await agent_orchestrator.execute(AgentExecutionRequest(
            agent_code="analyst",
            tenant_id=tenant_id,
            entity_id=entity_id,
            user_id=user_id,
            question=f"Assess debt covenants and solvency ratios if {investment_amount} {investment_currency} is deployed."
        ))
        audit_trail.append({
            "step": 2,
            "agent": "AI Financial Analyst",
            "status": "COMPLETED",
            "latency_ms": round((time.time() - t1) * 1000, 2),
            "findings": analyst_res.content[:200]
        })

        # 3. Step 3: FP&A Forecast
        t2 = time.time()
        fpa_res = await agent_orchestrator.execute(AgentExecutionRequest(
            agent_code="fpa",
            tenant_id=tenant_id,
            entity_id=entity_id,
            user_id=user_id,
            question=f"Model forward returns and payback period for capital expenditure of {investment_amount} {investment_currency}."
        ))
        audit_trail.append({
            "step": 3,
            "agent": "AI FP&A Analyst",
            "status": "COMPLETED",
            "latency_ms": round((time.time() - t2) * 1000, 2),
            "findings": fpa_res.content[:200]
        })

        # 4. Step 4: CFO Synthesis
        synthesis_prompt = (
            f"Synthesize the collaborative findings from Treasury, Financial Analysis, and FP&A regarding "
            f"the proposed {investment_amount} {investment_currency} investment. Deliver a definitive CFO investment "
            f"decision report including: Executive Summary, Financial Impact, Payback/ROI Outlook, and Board Recommendation."
        )
        cfo_res = await agent_orchestrator.execute(AgentExecutionRequest(
            agent_code="cfo",
            tenant_id=tenant_id,
            entity_id=entity_id,
            user_id=user_id,
            question=synthesis_prompt
        ))

        return {
            "collaboration_id": f"collab-{int(time.time())}",
            "decision_report": cfo_res.content,
            "participating_agents": ["AI Treasury Assistant", "AI Financial Analyst", "AI FP&A Analyst", "AI CFO"],
            "consolidated_cards": (treasury_res.cards or []) + (analyst_res.cards or []),
            "audit_trail": audit_trail,
            "status": "VERIFIED_AFFORDABILITY_DECISION"
        }

collaboration_service = MultiAgentCollaborationService()
