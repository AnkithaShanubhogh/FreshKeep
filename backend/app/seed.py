"""Idempotent database seed: settings, initial owner, and optional demo data.

Run with:  python -m app.seed
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .config import get_settings
from .database import SessionLocal
from .domain import compute_return_deadline, expected_refund, local_now, local_today, local_zone, money, percent
from .models import Batch, Product, ReturnItem, Supplier, SupplierReturn, User, WasteLog
from .security import hash_password
from .services.alerts import sync_alerts_for_all
from .services.settings_service import get_settings_row


def ensure_user(db: Session, *, username: str, full_name: str, role: str, password: str) -> User:
    normalized = username.strip().lower()
    existing = db.scalar(select(User).where(User.username == normalized))
    if existing is not None:
        return existing
    user = User(
        username=normalized,
        full_name=full_name.strip(),
        role=role,
        password_hash=hash_password(password),
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _within_current_month_utc(now_local: datetime) -> datetime:
    """Timestamp guaranteed to fall inside the current local calendar month."""
    tz = local_zone()
    month_start = datetime(now_local.year, now_local.month, 1, tzinfo=tz)
    if now_local <= month_start:
        return now_local.astimezone(timezone.utc)
    midpoint = month_start + (now_local - month_start) / 2
    return midpoint.astimezone(timezone.utc)


def seed_demo_data(db: Session, *, owner_id: int, staff_id: int) -> bool:
    if int(db.scalar(select(func.count()).select_from(Supplier)) or 0) > 0:
        return False

    today = local_today()
    now_local = local_now()
    ts = _within_current_month_utc(now_local)
    now_utc = datetime.now(timezone.utc)

    def add_supplier(name: str, phone: str, rule: str, window: int, refund: float, notes: str) -> Supplier:
        supplier = Supplier(
            name=name,
            phone=phone,
            return_rule=rule,
            return_window_days=window,
            refund_percentage=percent(refund),
            notes=notes,
            is_active=True,
        )
        db.add(supplier)
        db.flush()
        return supplier

    def add_batch(
        *,
        name: str,
        brand: str,
        category: str,
        barcode: str,
        supplier: Supplier,
        quantity: int,
        cost: float,
        expiry: date,
    ) -> Batch:
        product = Product(barcode=barcode, name=name, brand=brand, category=category)
        db.add(product)
        db.flush()
        batch = Batch(
            product=product,
            supplier=supplier,
            quantity_received=quantity,
            quantity_remaining=quantity,
            cost_price=money(cost),
            expiry_date=expiry,
            return_rule=supplier.return_rule,
            return_window_days=supplier.return_window_days,
            refund_percentage=supplier.refund_percentage,
            return_deadline=compute_return_deadline(expiry, supplier.return_rule, supplier.return_window_days),
            created_by=owner_id,
            created_at=now_utc,
        )
        db.add(batch)
        db.flush()
        return batch

    lakshmi = add_supplier(
        "Sri Lakshmi Distributors", "9876543210", "AFTER_EXPIRY", 15, 50, "Weekly pickup on Fridays"
    )
    sunrise = add_supplier("Sunrise Foods", "9845012345", "BEFORE_EXPIRY", 20, 60, "Returns collected before expiry")
    carewell = add_supplier("CareWell Distributors", "9900123456", "AFTER_EXPIRY", 10, 50, "Call one day before pickup")

    butter = add_batch(
        name="Amul Butter 500g", brand="Amul", category="Dairy", barcode="8901262010016",
        supplier=lakshmi, quantity=12, cost=240, expiry=today + timedelta(days=2),
    )
    tea = add_batch(
        name="Tata Tea Gold 500g", brand="Tata", category="Beverages", barcode="8901030512345",
        supplier=lakshmi, quantity=20, cost=220, expiry=today + timedelta(days=6),
    )
    oil = add_batch(
        name="Fortune Sunflower Oil 1L", brand="Fortune", category="Cooking Oil", barcode="8906004860011",
        supplier=sunrise, quantity=30, cost=140, expiry=today + timedelta(days=45),
    )
    toothpaste = add_batch(
        name="Colgate Strong Teeth 200g", brand="Colgate", category="Oral Care", barcode="8901314010010",
        supplier=sunrise, quantity=15, cost=95, expiry=today + timedelta(days=22),
    )
    parle = add_batch(
        name="Parle-G 800g", brand="Parle", category="Biscuits", barcode="8901719100015",
        supplier=lakshmi, quantity=25, cost=50, expiry=today + timedelta(days=60),
    )
    biscuits = add_batch(
        name="Britannia Good Day 200g", brand="Britannia", category="Biscuits", barcode="8901063010012",
        supplier=carewell, quantity=8, cost=30, expiry=today - timedelta(days=1),
    )
    handwash = add_batch(
        name="Dettol Handwash 200ml", brand="Dettol", category="Personal Care", barcode="8901396310018",
        supplier=carewell, quantity=10, cost=160, expiry=today + timedelta(days=180),
    )

    # One return already sent and awaiting refund (reserved stock removed from the batch).
    sent_expected = expected_refund(5, oil.cost_price, oil.refund_percentage)
    oil.quantity_remaining -= 5
    sent_return = SupplierReturn(
        supplier_id=sunrise.id,
        status="sent",
        expected_refund=sent_expected,
        notes="Handed over to the Sunrise route agent.",
        created_by=staff_id,
        created_at=ts,
        sent_at=ts,
        sent_by=staff_id,
    )
    db.add(sent_return)
    db.flush()
    db.add(
        ReturnItem(
            return_id=sent_return.id,
            batch_id=oil.id,
            quantity=5,
            unit_cost=oil.cost_price,
            refund_percentage=oil.refund_percentage,
            expected_refund=sent_expected,
        )
    )

    # One completed return in the current month, with a small deduction by the supplier.
    refund_expected = expected_refund(3, handwash.cost_price, handwash.refund_percentage)
    handwash.quantity_remaining -= 3
    refunded_return = SupplierReturn(
        supplier_id=carewell.id,
        status="refunded",
        expected_refund=refund_expected,
        actual_refund_amount=money(220),
        notes="Supplier deducted 20 for opened stock.",
        created_by=owner_id,
        created_at=ts,
        sent_at=ts,
        sent_by=owner_id,
        refunded_at=ts,
        refunded_by=owner_id,
    )
    db.add(refunded_return)
    db.flush()
    db.add(
        ReturnItem(
            return_id=refunded_return.id,
            batch_id=handwash.id,
            quantity=3,
            unit_cost=handwash.cost_price,
            refund_percentage=handwash.refund_percentage,
            expected_refund=refund_expected,
        )
    )

    # Waste entries in the current month.
    tea.quantity_remaining -= 2
    db.add(
        WasteLog(
            batch_id=tea.id,
            waste_type="damaged",
            quantity=2,
            unit_cost=tea.cost_price,
            loss_amount=money(2 * tea.cost_price),
            note="Packets torn while unloading.",
            logged_by=staff_id,
            created_at=ts,
        )
    )
    parle.quantity_remaining -= 1
    db.add(
        WasteLog(
            batch_id=parle.id,
            waste_type="surplus",
            quantity=1,
            unit_cost=parle.cost_price,
            loss_amount=money(parle.cost_price),
            note="Opened display pack.",
            logged_by=staff_id,
            created_at=ts,
        )
    )

    db.commit()
    return True


def run_seed() -> None:
    settings = get_settings()
    with SessionLocal() as db:
        get_settings_row(db)
        owner = ensure_user(
            db,
            username=settings.owner_username,
            full_name=settings.owner_full_name,
            role="owner",
            password=settings.owner_password,
        )
        if settings.seed_demo:
            staff = ensure_user(
                db,
                username=settings.staff_username,
                full_name=settings.staff_full_name,
                role="staff",
                password=settings.staff_password,
            )
            created = seed_demo_data(db, owner_id=owner.id, staff_id=staff.id)
            print("Demo data seeded." if created else "Demo data already present; skipped.")
        sync_alerts_for_all(db)
        print(f"Seed complete. Owner account: {owner.username}")


if __name__ == "__main__":
    run_seed()
