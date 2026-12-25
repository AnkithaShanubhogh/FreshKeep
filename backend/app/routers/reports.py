from fastapi import APIRouter, Query

from ..deps import DbSession, OwnerUser
from ..domain import current_month_key, parse_month
from ..errors import AppError
from ..services.reports import build_monthly_report

router = APIRouter(prefix="/reports", tags=["reports"])


@router.get("/monthly")
def monthly_report(
    _: OwnerUser,
    db: DbSession,
    month: str | None = Query(default=None, description="Month in YYYY-MM format; defaults to the current month"),
) -> dict:
    selected = (month or current_month_key()).strip()
    try:
        parse_month(selected)
    except ValueError as exc:
        raise AppError(422, "INVALID_MONTH", "Month must be in YYYY-MM format.") from exc
    return build_monthly_report(db, selected)
