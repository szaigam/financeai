"""What the service says when no language model is available.

It never writes analysis. It returns the figures the FinAI calculation engine already produced (the tool results the
API passes in) exactly as given, and says plainly that no model was available to interpret them. It states no fact
that is not in those results: no assessment of liquidity, covenants, controls or performance.
"""


class FinancialReasoningEngine:
    """Grounded fallback. The name is kept so existing imports keep working."""

    NO_MODEL = (
        "No language model is available, so FinAI has not written an analysis of this question. "
        "Nothing below is an interpretation."
    )

    @classmethod
    def synthesize(cls, system_prompt: str, user_prompt: str, tool_results: str) -> str:
        marker = "Tool Results:"
        figures = tool_results.split(marker, 1)[1].strip() if marker in tool_results else ""
        if not figures:
            return (
                f"{cls.NO_MODEL}\n\nNo figures were retrieved for this question. Open the relevant statement, "
                "or ask again once a model is configured under AI Infrastructure."
            )
        return (
            f"{cls.NO_MODEL}\n\n### Figures from the FinAI calculation engine\n\n{figures}\n\n"
            "These are the engine's results as returned, for the company and period the question was asked in."
        )
