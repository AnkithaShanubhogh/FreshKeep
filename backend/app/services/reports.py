from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..domain import month_bounds_utc
from ..models import SupplierReturn, WasteLog
from ..serializers import iso, serialize_return, serialize_waste


def build_monthly_report(db: Session, month: str) -> dict:
    start_utc, end_utc, start_date, end_date = month_bounds_utc(month, get_settings().timezone)

    refunded = db.scalars(
        select(SupplierReturn)
        .where(
            SupplierReturn.status == "refunded",
            SupplierReturn.refunded_at.is_not(None),
            SupplierReturn.refunded_at >= start_utc,
            SupplierReturn.refunded_at < end_utc,
        )
        .order_by(SupplierReturn.refunded_at.desc())
    ).all()
    waste_logs = db.scalars(
        select(WasteLog)
        .where(WasteLog.created_at >= start_utc, WasteLog.created_at < end_utc)
        .order_by(WasteLog.created_at.desc())
    ).all()

    expected_refunded = sum((ret.expected_refund for ret in refunded), Decimal("0.00"))
    recovered = sum((ret.actual_refund_amount or Decimal("0.00") for ret in refunded), Decimal("0.00"))
    lost = sum((log.loss_amount for log in waste_logs), Decimal("0.00"))
    by_type = {key: Decimal("0.00") for key in ("expired", "damaged", "surplus")}
    for log in waste_logs:
        by_type[log.waste_type] += log.loss_amount

    return {
        "month": month,
        "period_start": start_date.isoformat(),
        "period_end": (end_date).isoformat(),
        "recovered": float(recovered),
        "expected_refunded": float(expected_refunded),
        "variance": float(recovered - expected_refunded),
        "lost": float(lost),
        "net": float(recovered - lost),
        "refunded_count": len(refunded),
        "waste_count": len(waste_logs),
        "waste_by_type": {key: float(value) for key, value in by_type.items()},
        "refunded_returns": [serialize_return(ret) for ret in refunded],
        "waste_logs": [serialize_waste(log) for log in waste_logs],
    }
