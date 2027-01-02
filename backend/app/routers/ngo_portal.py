from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Query
from sqlalchemy import select

from ..deps import DbSession, NgoUser
from ..domain import DONATION_STATUSES
from ..errors import AppError
from ..models import Donation
from ..schemas import NgoDonationAction, NgoProfileUpdate
from ..serializers import serialize_donation, serialize_ngo
from ..services.alerts import sync_alerts
from ..services.donations import (
    add_event,
    as_utc,
    load_donation,
    restore_batch_stock,
    validate_pickup_time,
)

router = APIRouter(prefix="/ngo", tags=["ngo-portal"])


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _coord(value: float | None) -> Decimal | None:
    return None if value is None else Decimal(str(round(value, 6)))


@router.get("/me")
def get_my_ngo(user: NgoUser) -> dict:
    return serialize_ngo(user.ngo)


@router.patch("/me")
def update_my_ngo(payload: NgoProfileUpdate, user: NgoUser, db: DbSession) -> dict:
    ngo = user.ngo
    changes = payload.model_dump(exclude_unset=True)
    for field in (
        "contact_person",
        "phone",
        "email",
        "address_line",
        "area",
        "city",
        "district",
        "state",
        "pincode",
        "pickup_hours",
        "notes",
        "accepting_donations",
    ):
        if field in changes and (
            changes[field] is not None
            or field in ("email", "area", "district", "pincode", "pickup_hours", "notes")
        ):
            setattr(ngo, field, changes[field])
    if "accepted_food_types" in changes and changes["accepted_food_types"] is not None:
        ngo.accepted_food_types = ",".join(changes["accepted_food_types"])
    if "latitude" in changes:
        ngo.latitude = _coord(changes["latitude"])
        ngo.longitude = _coord(changes["longitude"])
    db.commit()
    db.refresh(ngo)
    return serialize_ngo(ngo)


@router.get("/donations")
def list_my_donations(
    user: NgoUser,
    db: DbSession,
    status: str | None = Query(default=None),
) -> list[dict]:
    if status is not None and status not in DONATION_STATUSES:
        raise AppError(422, "INVALID_STATUS", "That donation status is not supported.")
    stmt = select(Donation).where(Donation.ngo_id == user.ngo_id)
    if status is not None:
        stmt = stmt.where(Donation.status == status)
    donations = db.scalars(stmt.order_by(Donation.created_at.desc(), Donation.id.desc()).limit(500)).all()
    return [serialize_donation(donation) for donation in donations]


@router.patch("/donations/{donation_id}")
def update_my_donation(
    donation_id: int,
    payload: NgoDonationAction,
    user: NgoUser,
    db: DbSession,
) -> dict:
    donation = db.get(Donation, donation_id)
    if donation is None or donation.ngo_id != user.ngo_id:
        raise AppError(404, "DONATION_NOT_FOUND", "That donation does not exist.")
    ngo = user.ngo
    if not ngo.is_active:
        raise AppError(409, "NGO_INACTIVE", "Your NGO is marked inactive. Contact the shop owner.")
    now = _utcnow()
    stock_changed = False

    if payload.action == "accept":
        if donation.status != "requested":
            raise AppError(409, "INVALID_DONATION_STATE", "Only a new request can be accepted.")
        if payload.pickup_at is None:
            raise AppError(422, "PICKUP_TIME_REQUIRED", "Choose a pickup date and time.")
        validate_pickup_time(donation, payload.pickup_at, now)
        donation.status = "scheduled"
        donation.pickup_at = as_utc(payload.pickup_at)
        donation.scheduled_at = now
        donation.scheduled_by = user.id
        add_event(db, donation, "scheduled", user, payload.note or "Pickup accepted by the NGO.")
    elif payload.action == "decline":
        if donation.status != "requested":
            raise AppError(409, "INVALID_DONATION_STATE", "Only a new request can be declined.")
        donation.status = "declined"
        donation.decline_reason = payload.note or "Declined by the NGO."
        donation.declined_at = now
        donation.declined_by = user.id
        add_event(db, donation, "declined", user, donation.decline_reason)
        restore_batch_stock(db, donation)
        stock_changed = True
    else:  # complete
        if donation.status not in ("requested", "scheduled"):
            raise AppError(409, "INVALID_DONATION_STATE", "This donation cannot be marked as picked up.")
        if now > as_utc(donation.best_before_at):
            raise AppError(
                409,
                "DONATION_PAST_SAFE_TIME",
                "This donation is past its safe time and cannot be handed over.",
            )
        donation.status = "completed"
        donation.completed_at = now
        donation.completed_by = user.id
        add_event(db, donation, "completed", user, payload.note or "Food collected by the NGO.")

    db.commit()
    if stock_changed:
        sync_alerts(db)
    return serialize_donation(load_donation(db, donation.id))
