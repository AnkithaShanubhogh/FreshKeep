from decimal import Decimal

from fastapi import APIRouter
from sqlalchemy import func, select

from ..deps import ShopUser, DbSession
from ..domain import compute_batch_state, current_month_key, local_today, money
from ..models import Alert, Batch, SupplierReturn
from ..services.reports import build_monthly_report
from ..services.settings_service import get_settings_row

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get("")
def dashboard(user: ShopUser, db: DbSession) -> dict:
    settings_row = get_settings_row(db)
    today = local_today()
    batches = db.scalars(select(Batch).where(Batch.quantity_remaining > 0)).all()

    counts = {"red": 0, "yellow": 0, "green": 0}
    expired_count = 0
    returnable_batches = 0
    returnable_expected = Decimal("0.00")
    for batch in batches:
        state = compute_batch_state(
            expiry_date=batch.expiry_date,
            return_deadline=batch.return_deadline,
            quantity_remaining=batch.quantity_remaining,
            cost_price=batch.cost_price,
            refund_percentage=batch.refund_percentage,
            red_days=settings_row.red_days,
            yellow_days=settings_row.yellow_days,
            today=today,
        )
        counts[state.status] += 1
        if state.expiry_state == "expired":
            expired_count += 1
        if state.is_returnable:
            returnable_batches += 1
            returnable_expected += state.expected_refund_remaining

    open_returns = db.scalars(select(SupplierReturn).where(SupplierReturn.status.in_(("draft", "sent")))).all()
    open_expected = sum((ret.expected_refund for ret in open_returns), Decimal("0.00"))
    expected_refund_total = money(returnable_expected + open_expected)

    unread_alerts = int(
        db.scalar(
            select(func.count())
            .select_from(Alert)
            .where(Alert.user_id == user.id, Alert.read_at.is_(None))
        )
        or 0
    )

    summary = {
        "red": counts["red"],
        "yellow": counts["yellow"],
        "green": counts["green"],
        "active_batches": len(batches),
        "expired_count": expired_count,
        "returnable_batches": returnable_batches,
        "open_returns": len(open_returns),
        "expected_refund_total": float(expected_refund_total),
        "unread_alerts": unread_alerts,
        "thresholds": {"red_days": settings_row.red_days, "yellow_days": settings_row.yellow_days},
    }

    if user.role == "owner":
        month_report = build_monthly_report(db, current_month_key(today))
        summary["month"] = month_report["month"]
        summary["month_recovered"] = month_report["recovered"]
        summary["month_lost"] = month_report["lost"]
        summary["month_net"] = month_report["net"]
        summary["month_donated_count"] = month_report["donated_count"]
        summary["month_donated_units"] = month_report["donated_units"]
        summary["month_donated_value"] = month_report["donated_value"]

    return summary
