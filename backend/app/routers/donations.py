from datetime import datetime, timezone

from fastapi import APIRouter, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..deps import DbSession, ShopUser
from ..domain import (
    DONATION_STATUSES,
    batch_donation_block_reason,
    end_of_day_utc,
    local_today,
    money,
)
from ..errors import AppError
from ..models import Batch, Donation, Ngo
from ..schemas import DonationAction, DonationCreate
from ..serializers import serialize_batch, serialize_donation
from ..services.alerts import sync_alerts
from ..services.donations import (
    add_event,
    as_utc,
    ensure_ngo_available,
    load_donation,
    lock_batch,
    restore_batch_stock,
    validate_pickup_time,
)
from ..services.settings_service import get_settings_row

router = APIRouter(prefix="/donations", tags=["donations"])

BLOCK_MESSAGES = {
    "NOT_FOOD": "Only food items can be donated.",
    "NO_STOCK": "This batch has no stock left to donate.",
    "EXPIRED_BATCH": "Expired stock cannot be donated. Log it as waste instead.",
    "NOT_EXPIRING_SOON": "Only stock expiring soon can be donated. Pick a batch inside the expiry window.",
}


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


@router.get("/eligible-batches")
def eligible_batches(_: ShopUser, db: DbSession) -> list[dict]:
    settings_row = get_settings_row(db)
    today = local_today()
    batches = db.scalars(
        select(Batch)
        .where(Batch.quantity_remaining > 0)
        .order_by(Batch.expiry_date.asc(), Batch.id.asc())
    ).all()
    eligible: list[dict] = []
    for batch in batches:
        reason = batch_donation_block_reason(
            is_food=batch.product.is_food,
            quantity_remaining=batch.quantity_remaining,
            expiry_date=batch.expiry_date,
            yellow_days=settings_row.yellow_days,
            today=today,
        )
        if reason is None:
            eligible.append(serialize_batch(batch, settings_row.red_days, settings_row.yellow_days, today))
    return eligible


@router.get("")
def list_donations(
    _: ShopUser,
    db: DbSession,
    status: str | None = Query(default=None),
) -> list[dict]:
    if status is not None and status not in DONATION_STATUSES:
        raise AppError(422, "INVALID_STATUS", "That donation status is not supported.")
    stmt = select(Donation)
    if status is not None:
        stmt = stmt.where(Donation.status == status)
    donations = db.scalars(stmt.order_by(Donation.created_at.desc(), Donation.id.desc()).limit(500)).all()
    return [serialize_donation(donation) for donation in donations]


@router.get("/{donation_id}")
def get_donation(donation_id: int, _: ShopUser, db: DbSession) -> dict:
    donation = db.get(Donation, donation_id)
    if donation is None:
        raise AppError(404, "DONATION_NOT_FOUND", "That donation does not exist.")
    return serialize_donation(donation)


@router.post("", status_code=201)
def create_donation(payload: DonationCreate, user: ShopUser, db: DbSession) -> dict:
    if not payload.safety_confirmed:
        raise AppError(
            422,
            "SAFETY_CONFIRMATION_REQUIRED",
            "Confirm that the food is safe to eat, stored hygienically and given free of cost (not for sale).",
        )

    now = _utcnow()
    start = as_utc(payload.pickup_window_start)
    end = as_utc(payload.pickup_window_end)
    if end <= start:
        raise AppError(422, "INVALID_PICKUP_WINDOW", "The pickup window must end after it starts.")
    if end <= now:
        raise AppError(422, "PICKUP_WINDOW_PASSED", "The pickup window must end in the future.")

    contact_name = payload.contact_name or user.full_name

    if payload.source == "batch":
        if payload.batch_id is None:
            raise AppError(422, "BATCH_REQUIRED", "Choose a batch to donate.")
        batch = lock_batch(db, payload.batch_id)
        if batch is None:
            raise AppError(404, "BATCH_NOT_FOUND", "That batch does not exist.")
        settings_row = get_settings_row(db)
        product = batch.product
        reason = batch_donation_block_reason(
            is_food=product.is_food,
            quantity_remaining=batch.quantity_remaining,
            expiry_date=batch.expiry_date,
            yellow_days=settings_row.yellow_days,
            today=local_today(),
        )
        if reason is not None:
            raise AppError(409, reason, BLOCK_MESSAGES[reason])
        if payload.quantity > batch.quantity_remaining:
            raise AppError(409, "INSUFFICIENT_QUANTITY", "There is not enough stock remaining in this batch.")

        food_type = payload.food_type or "packaged"
        unit = "units"
        food_name = product.name
        brand = product.brand
        best_before_at = end_of_day_utc(batch.expiry_date)
        if end > best_before_at:
            raise AppError(422, "PICKUP_AFTER_BEST_BEFORE", "Pickup must finish before the batch expires.")
        estimated_value = money(payload.quantity * batch.cost_price)
        ngo = ensure_ngo_available(db, payload.ngo_id, food_type)

        # Reserve stock only after every rule has passed.
        batch.quantity_remaining -= payload.quantity
        batch_id = batch.id
        source = "batch"
    else:
        if payload.batch_id is not None:
            raise AppError(422, "BATCH_NOT_ALLOWED", "Prepared food donations are not linked to a batch.")
        if not payload.food_name:
            raise AppError(422, "FOOD_NAME_REQUIRED", "Enter what food you are donating.")
        if payload.food_type is None:
            raise AppError(422, "FOOD_TYPE_REQUIRED", "Choose the type of food.")
        if payload.unit is None:
            raise AppError(422, "UNIT_REQUIRED", "Choose the quantity unit.")
        if payload.best_before_at is None:
            raise AppError(422, "BEST_BEFORE_REQUIRED", "Enter the best-before date and time for this food.")
        best_before_at = as_utc(payload.best_before_at)
        if best_before_at <= now:
            raise AppError(422, "BEST_BEFORE_PASSED", "The best-before time must be in the future.")
        if end > best_before_at:
            raise AppError(422, "PICKUP_AFTER_BEST_BEFORE", "Pickup must finish before the food's best-before time.")
        food_type = payload.food_type
        unit = payload.unit
        food_name = payload.food_name
        brand = payload.brand
        estimated_value = None
        batch_id = None
        source = "prepared"
        ngo = ensure_ngo_available(db, payload.ngo_id, food_type)

    donation = Donation(
        source=source,
        batch_id=batch_id,
        ngo_id=ngo.id,
        food_name=food_name,
        brand=brand,
        food_type=food_type,
        quantity=payload.quantity,
        unit=unit,
        best_before_at=best_before_at,
        pickup_window_start=start,
        pickup_window_end=end,
        pickup_address=payload.pickup_address,
        contact_name=contact_name,
        contact_phone=payload.contact_phone,
        notes=payload.notes,
        safety_confirmed=True,
        estimated_value=estimated_value,
        status="requested",
        created_by=user.id,
    )
    db.add(donation)
    db.flush()
    add_event(db, donation, "created", user, f"Donation request sent to {ngo.name}.")
    db.commit()
    if source == "batch":
        sync_alerts(db)
    saved = load_donation(db, donation.id)
    return serialize_donation(saved)


@router.patch("/{donation_id}")
def update_donation(donation_id: int, payload: DonationAction, user: ShopUser, db: DbSession) -> dict:
    donation = db.get(Donation, donation_id)
    if donation is None:
        raise AppError(404, "DONATION_NOT_FOUND", "That donation does not exist.")
    now = _utcnow()
    stock_changed = False

    if payload.action == "schedule":
        if donation.status != "requested":
            raise AppError(409, "INVALID_DONATION_STATE", "Only a requested donation can be scheduled.")
        if payload.pickup_at is None:
            raise AppError(422, "PICKUP_TIME_REQUIRED", "Choose a pickup date and time.")
        validate_pickup_time(donation, payload.pickup_at, now)
        donation.status = "scheduled"
        donation.pickup_at = as_utc(payload.pickup_at)
        donation.scheduled_at = now
        donation.scheduled_by = user.id
        add_event(db, donation, "scheduled", user, payload.note or "Pickup scheduled with the NGO.")

    elif payload.action == "complete":
        if donation.status not in ("requested", "scheduled"):
            raise AppError(409, "INVALID_DONATION_STATE", "This donation cannot be marked as completed.")
        if now > as_utc(donation.best_before_at):
            raise AppError(
                409,
                "DONATION_PAST_SAFE_TIME",
                "This donation is past its safe time. Cancel it instead of handing it over.",
            )
        donation.status = "completed"
        donation.completed_at = now
        donation.completed_by = user.id
        add_event(db, donation, "completed", user, payload.note or "Food handed over to the NGO.")

    elif payload.action == "cancel":
        if donation.status not in ("requested", "scheduled"):
            raise AppError(409, "INVALID_DONATION_STATE", "This donation cannot be cancelled.")
        donation.status = "cancelled"
        donation.cancelled_at = now
        donation.cancelled_by = user.id
        add_event(db, donation, "cancelled", user, payload.note or "Donation cancelled by the shop.")
        restore_batch_stock(db, donation)
        stock_changed = True

    else:  # reassign
        if donation.status not in ("requested", "scheduled", "declined"):
            raise AppError(409, "INVALID_DONATION_STATE", "This donation can no longer be reassigned.")
        if payload.ngo_id is None:
            raise AppError(422, "NGO_REQUIRED", "Choose another NGO.")
        if payload.ngo_id == donation.ngo_id:
            raise AppError(422, "SAME_NGO", "Choose a different NGO to reassign this donation.")
        ngo = ensure_ngo_available(db, payload.ngo_id, donation.food_type)
        if donation.status == "declined" and donation.source == "batch":
            # Declining released the stock reservation; reserve it again only if it is still safe and available.
            batch = lock_batch(db, donation.batch_id)
            if batch is None:  # pragma: no cover
                raise AppError(404, "BATCH_NOT_FOUND", "That batch no longer exists.")
            settings_row = get_settings_row(db)
            reason = batch_donation_block_reason(
                is_food=batch.product.is_food,
                quantity_remaining=batch.quantity_remaining,
                expiry_date=batch.expiry_date,
                yellow_days=settings_row.yellow_days,
                today=local_today(),
            )
            if reason is not None:
                raise AppError(409, reason, BLOCK_MESSAGES[reason])
            if batch.quantity_remaining < donation.quantity:
                raise AppError(409, "INSUFFICIENT_QUANTITY", "There is not enough stock left to reassign this donation.")
            batch.quantity_remaining -= donation.quantity
            stock_changed = True
        donation.ngo = ngo
        donation.status = "requested"
        donation.decline_reason = None
        donation.pickup_at = None
        donation.scheduled_at = None
        donation.scheduled_by = None
        donation.declined_at = None
        donation.declined_by = None
        add_event(db, donation, "reassigned", user, payload.note or f"Reassigned to {ngo.name}.")

    db.commit()
    if stock_changed:
        sync_alerts(db)
    return serialize_donation(load_donation(db, donation.id))
