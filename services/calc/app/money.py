"""Exact decimal helpers. Amounts cross the wire as strings, never floats."""
from decimal import ROUND_HALF_UP, Decimal, DefaultContext, InvalidOperation, setcontext
from typing import Annotated

from pydantic import BeforeValidator

# Worker threads inherit DefaultContext, so this applies across the request threadpool.
DefaultContext.prec = 38
setcontext(DefaultContext)

ZERO = Decimal("0")
STORAGE_PLACES = 4  # matches DECIMAL(19,4) in the ledger


def _parse_decimal(value: object) -> Decimal:
    if not isinstance(value, str):
        raise ValueError("amounts must be decimal strings, not JSON numbers")
    try:
        parsed = Decimal(value)
    except InvalidOperation as exc:
        raise ValueError(f"invalid decimal: {value!r}") from exc
    if not parsed.is_finite():
        raise ValueError("amounts must be finite")
    return parsed


Amount = Annotated[Decimal, BeforeValidator(_parse_decimal)]


def quantize(value: Decimal, places: int) -> Decimal:
    return value.quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_UP)


def fmt(value: Decimal | None) -> str | None:
    return None if value is None else format(value, "f")


def to_storage(value: Decimal) -> str:
    return format(quantize(value, STORAGE_PLACES), "f")


def ratio(numerator: Decimal, denominator: Decimal, places: int = 4) -> Decimal | None:
    """None when undefined; a zero denominator must never render as a number."""
    if denominator == ZERO:
        return None
    return quantize(numerator / denominator, places)


def pct_change(current: Decimal, previous: Decimal) -> Decimal | None:
    if previous == ZERO:
        return None
    return quantize((current - previous) / abs(previous) * 100, 2)
