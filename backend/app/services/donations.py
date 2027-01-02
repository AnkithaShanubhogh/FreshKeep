"""Helpers shared by the NGO and donation routers."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session, lazyload

from ..errors import AppError
from ..models import Batch, Donation, DonationEvent, Ngo, User


def as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def validate_pickup_time(donation: Donation, pickup_at: datetime, now: datetime) -> None:
    pickup_utc = as_utc(pickup_at)
    if pickup_utc < now:
        raise AppError(422, "PICKUP_TIME_IN_PAST", "Choose a pickup time in the future.")
    if pickup_utc < as_utc(donation.pickup_window_start) or pickup_utc > as_utc(donation.pickup_window_end):
        raise AppError(422, "PICKUP_OUTSIDE_WINDOW", "Choose a pickup time inside the pickup window.")
    if pickup_utc > as_utc(donation.best_before_at):
        raise AppError(422, "PICKUP_AFTER_BEST_BEFORE", "Pickup must finish before the food's best-before time.")


def add_event(
    db: Session,
    donation: Donation,
    action: str,
    actor: User | None = None,
    note: str | None = None,
) -> None:
    db.add(
        DonationEvent(
            donation_id=donation.id,
            action=action,
            actor_id=actor.id if actor is not None else None,
            actor_name=actor.full_name if actor is not None else None,
            note=note,
        )
    )


def load_donation(db: Session, donation_id: int) -> Donation | None:
    """Reload a donation and its eager relationships, refreshing any stale in-session state."""
    return db.scalar(
        select(Donation)
        .where(Donation.id == donation_id)
        .execution_options(populate_existing=True)
    )


def lock_batch(db: Session, batch_id: int) -> Batch | None:
    """Lock a batch row without eager outer joins so ``FOR UPDATE`` is valid in PostgreSQL."""
    return db.scalar(
        select(Batch)
        .options(lazyload(Batch.product), lazyload(Batch.supplier), lazyload(Batch.creator))
        .where(Batch.id == batch_id)
        .with_for_update()
    )


def ngo_accounts(db: Session, ngo_ids: list[int] | None = None) -> dict[int, User]:
    stmt = select(User).where(User.ngo_id.is_not(None))
    if ngo_ids is not None:
        if not ngo_ids:
            return {}
        stmt = stmt.where(User.ngo_id.in_(ngo_ids))
    return {user.ngo_id: user for user in db.scalars(stmt).all() if user.ngo_id is not None}


def account_summary(user: User) -> dict:
    return {"user_id": user.id, "username": user.username, "is_active": user.is_active}


def ensure_ngo_available(db: Session, ngo_id: int, food_type: str) -> Ngo:
    ngo = db.get(Ngo, ngo_id)
    if ngo is None:
        raise AppError(404, "NGO_NOT_FOUND", "That NGO does not exist.")
    if not ngo.is_active:
        raise AppError(409, "NGO_INACTIVE", "That NGO is not active right now. Choose another NGO.")
    if not ngo.accepting_donations:
        raise AppError(409, "NGO_NOT_ACCEPTING", "That NGO is not accepting donations right now. Choose another NGO.")
    if food_type not in ngo.food_types_list:
        raise AppError(
            409,
            "NGO_FOOD_TYPE_NOT_ACCEPTED",
            "That NGO does not accept this type of food. Choose another NGO.",
        )
    return ngo


def restore_batch_stock(db: Session, donation: Donation) -> Batch | None:
    """Give reserved stock back to the batch (used when a donation is declined or cancelled)."""
    if donation.source != "batch" or donation.batch_id is None:
        return None
    batch = lock_batch(db, donation.batch_id)
    if batch is None:  # pragma: no cover - batch rows are never deleted
        return None
    batch.quantity_remaining = min(batch.quantity_received, batch.quantity_remaining + donation.quantity)
    return batch
