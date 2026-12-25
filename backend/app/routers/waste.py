from fastapi import APIRouter, Query
from sqlalchemy import select
from sqlalchemy.orm import lazyload

from ..deps import CurrentUser, DbSession
from ..domain import money, month_bounds_utc, parse_month
from ..errors import AppError
from ..models import Batch, WasteLog
from ..schemas import WasteCreate
from ..serializers import serialize_waste
from ..services.alerts import sync_alerts
from ..services.settings_service import get_settings_row

router = APIRouter(prefix="/waste", tags=["waste"])


def _month_range_utc(month: str):
    start_utc, end_utc, _, _ = month_bounds_utc(month)
    return start_utc, end_utc


@router.get("")
def list_waste(
    _: CurrentUser,
    db: DbSession,
    month: str | None = Query(default=None, description="Filter by month in YYYY-MM format"),
) -> list[dict]:
    stmt = select(WasteLog)
    if month:
        try:
            parse_month(month)
        except ValueError as exc:
            raise AppError(422, "INVALID_MONTH", "Month must be in YYYY-MM format.") from exc
        start_utc, end_utc = _month_range_utc(month)
        stmt = stmt.where(WasteLog.created_at >= start_utc, WasteLog.created_at < end_utc)
    logs = db.scalars(stmt.order_by(WasteLog.created_at.desc(), WasteLog.id.desc()).limit(500)).all()
    return [serialize_waste(log) for log in logs]


@router.post("", status_code=201)
def create_waste(payload: WasteCreate, user: CurrentUser, db: DbSession) -> dict:
    batch = db.scalar(
        select(Batch)
        .options(lazyload(Batch.product), lazyload(Batch.supplier), lazyload(Batch.creator))
        .where(Batch.id == payload.batch_id)
        .with_for_update()
    )
    if batch is None:
        raise AppError(404, "BATCH_NOT_FOUND", "That batch does not exist.")
    if payload.quantity > batch.quantity_remaining:
        raise AppError(409, "INSUFFICIENT_QUANTITY", "There is not enough stock remaining in this batch.")

    batch.quantity_remaining -= payload.quantity
    loss = money(payload.quantity * batch.cost_price)
    log = WasteLog(
        batch_id=batch.id,
        waste_type=payload.waste_type,
        quantity=payload.quantity,
        unit_cost=batch.cost_price,
        loss_amount=loss,
        note=payload.note,
        logged_by=user.id,
    )
    db.add(log)
    db.commit()
    sync_alerts(db)
    saved = db.scalar(select(WasteLog).where(WasteLog.id == log.id))
    return serialize_waste(saved)
