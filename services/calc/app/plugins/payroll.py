"""Payroll journal arithmetic. Adds up amounts it is given; it holds no tax or social security rate of any kind."""
from decimal import Decimal

from fastapi import APIRouter
from pydantic import BaseModel

from ..money import ZERO, Amount, to_storage

router = APIRouter()

EARNING = "EARNING"
DEDUCTION = "DEDUCTION"
CONTRIBUTION = "EMPLOYER_CONTRIBUTION"


class PayrollLine(BaseModel):
    employee_id: str
    type: str
    amount: Amount | None = None
    expense_account_id: str | None = None
    liability_account_id: str | None = None


class PayrollRequest(BaseModel):
    lines: list[PayrollLine]


def _credit(book: dict[str, Decimal], account: str | None, value: Decimal) -> None:
    book[account or ""] = book.get(account or "", ZERO) + value


@router.post("/v1/payroll/run")
def payroll_run(req: PayrollRequest) -> dict:
    people: dict[str, dict[str, Decimal]] = {}
    debits: dict[str, Decimal] = {}
    credits: dict[str, Decimal] = {}
    missing = 0
    for line in req.lines:
        person = people.setdefault(line.employee_id, {"gross": ZERO, "deductions": ZERO, "contributions": ZERO})
        if line.amount is None:
            missing += 1
            continue
        if line.type == EARNING:
            person["gross"] += line.amount
            _credit(debits, line.expense_account_id, line.amount)
        elif line.type == DEDUCTION:
            person["deductions"] += line.amount
            _credit(credits, line.liability_account_id, line.amount)
        elif line.type == CONTRIBUTION:
            person["contributions"] += line.amount
            _credit(debits, line.expense_account_id, line.amount)
            _credit(credits, line.liability_account_id, line.amount)
    errors = []
    if missing:
        errors.append({"code": "MISSING_AMOUNTS", "message": f"{missing} amounts have not been entered. Enter 0 where nothing applies."})
    employees = []
    gross = deductions = contributions = net = ZERO
    for employee_id, person in people.items():
        pay = person["gross"] - person["deductions"]
        if pay < ZERO:
            errors.append({"code": "NEGATIVE_NET", "employee_id": employee_id, "message": "Deductions exceed gross pay for this employee."})
        employees.append({
            "employee_id": employee_id, "gross": to_storage(person["gross"]), "deductions": to_storage(person["deductions"]),
            "contributions": to_storage(person["contributions"]), "net_pay": to_storage(pay),
            "employer_cost": to_storage(person["gross"] + person["contributions"]),
        })
        gross += person["gross"]
        deductions += person["deductions"]
        contributions += person["contributions"]
        net += pay
    if not errors and net + deductions + contributions == ZERO:
        errors.append({"code": "EMPTY", "message": "This payroll has no amounts."})
    entries = [{"account_id": k, "debit": to_storage(v), "credit": "0.0000"} for k, v in sorted(debits.items()) if v != ZERO]
    entries += [{"account_id": k, "debit": "0.0000", "credit": to_storage(v)} for k, v in sorted(credits.items()) if v != ZERO]
    return {
        "valid": not errors, "errors": errors, "employees": employees, "entries": entries,
        "gross": to_storage(gross), "deductions": to_storage(deductions), "contributions": to_storage(contributions),
        "net_pay": to_storage(net), "employer_cost": to_storage(gross + contributions),
    }
