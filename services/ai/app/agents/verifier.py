import re
from typing import List, Dict, Any, Tuple

class FinancialFigureVerifier:
    """Verifies that every numerical amount stated in LLM commentary exists in verified source records.
    Catches and flags any ungrounded figures.
    """
    NUMBER_PATTERN = re.compile(r'\b(?:\$|€|£)?([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]+)?|[0-9]+(?:\.[0-9]+)?%?)\b')

    @classmethod
    def extract_figures(cls, text: str) -> List[str]:
        raw_matches = cls.NUMBER_PATTERN.findall(text)
        cleaned = []
        for m in raw_matches:
            val = m.replace(',', '').replace('$', '').replace('%', '').strip()
            # Filter out single digits that might be bullets or years like 2026
            if val and val not in {"0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "2024", "2025", "2026", "2027"}:
                cleaned.append(val)
        return list(set(cleaned))

    @classmethod
    def verify(cls, response_text: str, source_records: List[Dict[str, Any]]) -> Tuple[List[str], List[Dict[str, Any]]]:
        """Returns (unmatched_figures, citations)."""
        source_numbers = set()
        citations = []

        for src in source_records:
            citations.append({
                "label": src.get("label", "Source Record"),
                "tool": src.get("tool", "financial_engine"),
                "entity": src.get("entity", "Default Entity")
            })
            for k, v in src.items():
                if isinstance(v, (int, float, str)):
                    for f in cls.extract_figures(str(v)):
                        source_numbers.add(f)

        text_figures = cls.extract_figures(response_text)
        unmatched = [fig for fig in text_figures if fig not in source_numbers]

        return unmatched, citations
