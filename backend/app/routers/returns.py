from datetime import datetime, timezone
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, lazyload

from ..deps import CurrentUser, DbSession
from ..domain import compute_batch_state, expected_refund, local_today, money
from ..errors import AppError
from ..models import Batch, ReturnItem, Supplier, SupplierReturn
from ..schemas import ReturnAction, ReturnCreate
from ..serializers import serialize_batch, serialize_return, serialize_supplier
from ..services.alerts import sync_alerts
from ..services.settings_service import get_settings_row

router = APIRouter(prefix="/returns", tags=["returns"])


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _load_return(db: Session, return_id: int) -> SupplierReturn:
    ret = db.scalar(select(SupplierReturn).where(SupplierReturn.id == return_id))
    if ret is None:  # pragma: no cover - callers only pass existing ids
        raise AppError(404, "RETURN_NOT_FOUND", "That return does not exist.")
    return ret


def _lock_batch(db: Session, batch_id: int) -> Batch | None:
    return db.scalar(
        select(Batch)
        .options(lazyload(Batch.product), lazyload(Batch.supplier), lazyload(Batch.creator))
        .where(Batch.id == batch_id)
        .with_for_update()
    )


@router.get("")
def list_returns(
    _: CurrentUser,
    db: DbSession,
    status: Literal["draft", "sent", "refunded", "cancelled"] | None = Query(default=None),
    supplier_id: int | None = Query(default=None, ge=1),
) -> list[dict]:
    stmt = select(SupplierReturn)
    if status is not None:
        stmt = stmt.where(SupplierReturn.status == status)
    if supplier_id is not None:
        stmt = stmt.where(SupplierReturn.supplier_id == supplier_id)
    stmt = stmt.order_by(SupplierReturn.id.desc())
    returns = db.scalars(stmt).all()
    return [serialize_return(ret) for ret in returns]


@router.get("/returnable")
def returnable_batches(_: CurrentUser, db: DbSession) -> list[dict]:
    settings_row = get_settings_row(db)
    today = local_today()
    rows = db.scalars(
        select(Batch)
        .where(Batch.quantity_remaining > 0, Batch.return_deadline >= today)
        .order_by(Batch.expiry_date.asc(), Batch.id.asc())
    ).all()

    groups: dict[int, dict] = {}
    for batch in rows:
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
        if not state.is_returnable:
            continue
        expected = expected_refund(batch.quantity_remaining, batch.cost_price, batch.refund_percentage)
        group = groups.get(batch.supplier_id)
        if group is None:
            group = {
                "supplier": serialize_supplier(batch.supplier),
                "batches": [],
                "expected_refund_total": Decimal("0.00"),
                "total_units": 0,
            }
            groups[batch.supplier_id] = group
        group["batches"].append(serialize_batch(batch, settings_row.red_days, settings_row.yellow_days, today))
        group["expected_refund_total"] += expected
        group["total_units"] += batch.quantity_remaining

    result = []
    for group in groups.values():
        group["expected_refund_total"] = float(group["expected_refund_total"])
        result.append(group)
    result.sort(key=lambda g: g["supplier"]["name"].lower())
    return result


@router.post("", status_code=201)
def create_return(payload: ReturnCreate, user: CurrentUser, db: DbSession) -> dict:
    supplier = db.get(Supplier, payload.supplier_id)
    if supplier is None:
        raise AppError(404, "SUPPLIER_NOT_FOUND", "That supplier does not exist.")

    ids = sorted(item.batch_id for item in payload.items)
    batches = db.scalars(
        select(Batch)
        .options(lazyload(Batch.product), lazyload(Batch.supplier), lazyload(Batch.creator))
        .where(Batch.id.in_(ids))
        .order_by(Batch.id)
        .with_for_update()
    ).all()
    by_id = {batch.id: batch for batch in batches}
    if len(by_id) != len(ids):
        raise AppError(404, "BATCH_NOT_FOUND", "One of the selected batches no longer exists.")

    today = local_today()
    line_specs: list[tuple[Batch, int, Decimal]] = []
    total = Decimal("0.00")
    for requested in sorted(payload.items, key=lambda item: item.batch_id):
        batch = by_id[requested.batch_id]
        if batch.supplier_id != supplier.id:
            raise AppError(409, "BATCH_SUPPLIER_MISMATCH", "All batches in a return must belong to the same supplier.")
        if requested.quantity > batch.quantity_remaining:
            raise AppError(409, "INSUFFICIENT_QUANTITY", "A selected batch does not have enough stock left.")
        if batch.quantity_remaining <= 0 or batch.return_deadline < today:
            raise AppError(409, "BATCH_NOT_RETURNABLE", "One of the selected batches is no longer returnable.")
        line_expected = expected_refund(requested.quantity, batch.cost_price, batch.refund_percentage)
        line_specs.append((batch, requested.quantity, line_expected))
        total += line_expected

    supplier_return = SupplierReturn(
        supplier_id=supplier.id,
        status="draft",
        expected_refund=money(total),
        notes=payload.notes,
        created_by=user.id,
    )
    db.add(supplier_return)
    db.flush()

    for batch, quantity, line_expected in line_specs:
        # Reserve stock immediately so it cannot be returned or wasted twice.
        batch.quantity_remaining -= quantity
        db.add(
            ReturnItem(
                return_id=supplier_return.id,
                batch_id=batch.id,
                quantity=quantity,
                unit_cost=batch.cost_price,
                refund_percentage=batch.refund_percentage,
                expected_refund=line_expected,
            )
        )
    db.commit()
    sync_alerts(db)
    return serialize_return(_load_return(db, supplier_return.id))


@router.patch("/{return_id}")
def update_return(return_id: int, payload: ReturnAction, user: CurrentUser, db: DbSession) -> dict:
    ret = db.scalar(
        select(SupplierReturn)
        .options(
            lazyload(SupplierReturn.supplier),
            lazyload(SupplierReturn.creator),
            lazyload(SupplierReturn.sent_by_user),
            lazyload(SupplierReturn.refunded_by_user),
        )
        .where(SupplierReturn.id == return_id)
        .with_for_update()
    )
    if ret is None:
        raise AppError(404, "RETURN_NOT_FOUND", "That return does not exist.")
    now = _utcnow()

    if payload.action == "send":
        if ret.status != "draft":
            raise AppError(409, "INVALID_RETURN_STATE", "Only a prepared return can be marked as sent.")
        ret.status = "sent"
        ret.sent_at = now
        ret.sent_by = user.id
        if payload.notes is not None:
            ret.notes = payload.notes
        db.commit()
        return serialize_return(_load_return(db, ret.id))

    if payload.action == "cancel":
        if ret.status != "draft":
            raise AppError(409, "INVALID_RETURN_STATE", "Only a prepared return can be cancelled.")
        for item in ret.items:
            batch = _lock_batch(db, item.batch_id)
            if batch is None:  # pragma: no cover
                raise AppError(404, "BATCH_NOT_FOUND", "A batch in this return no longer exists.")
            batch.quantity_remaining += item.quantity
        ret.status = "cancelled"
        ret.cancelled_at = now
        if payload.notes is not None:
            ret.notes = payload.notes
        db.commit()
        sync_alerts(db)
        return serialize_return(_load_return(db, ret.id))

    # action == "refund"
    if user.role != "owner":
        raise AppError(403, "FORBIDDEN", "Only the owner can record a refund.")
    if ret.status != "sent":
        raise AppError(409, "INVALID_RETURN_STATE", "Only a return marked as sent can be recorded as refunded.")
    if payload.actual_refund_amount is None:
        raise AppError(422, "ACTUAL_AMOUNT_REQUIRED", "Enter the refund amount you actually received.")
    ret.status = "refunded"
    ret.actual_refund_amount = money(payload.actual_refund_amount)
    ret.refunded_at = now
    ret.refunded_by = user.id
    if payload.notes is not None:
        ret.notes = payload.notes
    db.commit()
    return serialize_return(_load_return(db, ret.id))
