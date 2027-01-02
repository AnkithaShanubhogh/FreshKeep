"""Idempotent database seed: settings, initial owner, and optional demo data.

Run with:  python -m app.seed
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .config import get_settings
from .database import SessionLocal
from .domain import compute_return_deadline, expected_refund, local_now, local_today, local_zone, money, percent
from .models import Batch, Ngo, Product, ReturnItem, Supplier, SupplierReturn, User, WasteLog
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
        is_food: bool = True,
    ) -> Batch:
        product = Product(barcode=barcode, name=name, brand=brand, category=category, is_food=is_food)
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
        supplier=sunrise, quantity=15, cost=95, expiry=today + timedelta(days=22), is_food=False,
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
        supplier=carewell, quantity=10, cost=160, expiry=today + timedelta(days=180), is_food=False,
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


# Sample NGOs around Udupi and Mangaluru districts. Contacts are fictional demo data.
DEMO_NGOS = [
    {
        "name": "Annapoorna Meal Trust",
        "contact_person": "Sneha Kamath",
        "phone": "9000000001",
        "email": "hello@annapoorna.example",
        "address_line": "Near Kadiyali Bus Stand, Kadiyali",
        "area": "Kadiyali",
        "city": "Udupi",
        "district": "Udupi",
        "pincode": "576101",
        "latitude": 13.3409,
        "longitude": 74.7421,
        "accepted_food_types": "packaged,cooked,bakery,produce,dairy",
        "pickup_hours": "8:00 AM - 8:00 PM",
        "notes": "Accepts surplus meals and near-expiry packaged food. Pickup van available on call.",
        "is_verified": True,
    },
    {
        "name": "Manipal Student Food Share",
        "contact_person": "Rohan Shetty",
        "phone": "9000000002",
        "email": "care@manipalfoodshare.example",
        "address_line": "Tiger Circle Road, Eshwar Nagar",
        "area": "Manipal",
        "city": "Udupi",
        "district": "Udupi",
        "pincode": "576104",
        "latitude": 13.3525,
        "longitude": 74.7856,
        "accepted_food_types": "packaged,cooked,bakery,produce",
        "pickup_hours": "9:00 AM - 9:00 PM",
        "notes": "Hostel and student kitchen surplus is collected every evening.",
        "is_verified": True,
    },
    {
        "name": "Kundapura Coastal Food Aid",
        "contact_person": "Divya Poojary",
        "phone": "9000000003",
        "email": "team@coastalfoodaid.example",
        "address_line": "Main Road, Near Gandhi Park",
        "area": "Kundapura",
        "city": "Kundapura",
        "district": "Udupi",
        "pincode": "576201",
        "latitude": 13.6267,
        "longitude": 74.6902,
        "accepted_food_types": "packaged,cooked,produce",
        "pickup_hours": "9:00 AM - 6:00 PM",
        "notes": "Serves coastal fishing families. Call before 4 PM for same-day pickup.",
        "is_verified": False,
    },
    {
        "name": "Karkala Grama Seva Trust",
        "contact_person": "Ganesh Hegde",
        "phone": "9000000004",
        "email": "gramaseva@karkala.example",
        "address_line": "Car Street, Near Clock Tower",
        "area": "Karkala",
        "city": "Karkala",
        "district": "Udupi",
        "pincode": "574104",
        "latitude": 13.2144,
        "longitude": 74.9923,
        "accepted_food_types": "packaged,produce,dairy",
        "pickup_hours": "8:30 AM - 5:30 PM",
        "notes": "Temple and ration distribution centre. Packaged and dairy items preferred.",
        "is_verified": False,
    },
    {
        "name": "Mangaluru Food Bank",
        "contact_person": "Farhan Ahmed",
        "phone": "9000000005",
        "email": "connect@mangalurufoodbank.example",
        "address_line": "Near City Bus Stand, Hampankatta",
        "area": "Hampankatta",
        "city": "Mangaluru",
        "district": "Dakshina Kannada",
        "pincode": "575001",
        "latitude": 12.9141,
        "longitude": 74.8560,
        "accepted_food_types": "packaged,cooked,bakery,produce,dairy,other",
        "pickup_hours": "7:00 AM - 10:00 PM",
        "notes": "Large volunteer network with refrigerated pickup for cooked food.",
        "is_verified": True,
    },
    {
        "name": "Surathkal Share-a-Meal",
        "contact_person": "Meera Nayak",
        "phone": "9000000006",
        "email": "shareameal@surathkal.example",
        "address_line": "NITK Main Gate Road, Idya",
        "area": "Surathkal",
        "city": "Mangaluru",
        "district": "Dakshina Kannada",
        "pincode": "575014",
        "latitude": 13.0068,
        "longitude": 74.7943,
        "accepted_food_types": "packaged,cooked,bakery",
        "pickup_hours": "10:00 AM - 9:00 PM",
        "notes": "Collects cooked meals and bakery surplus around Surathkal and Kulai.",
        "is_verified": True,
    },
    {
        "name": "Moodbidri Annadana Foundation",
        "contact_person": "Prakash Jain",
        "phone": "9000000007",
        "email": "annadana@moodbidri.example",
        "address_line": "Near Jain Math, Moodbidri Main Road",
        "area": "Moodbidri",
        "city": "Moodbidri",
        "district": "Dakshina Kannada",
        "pincode": "574227",
        "latitude": 13.0690,
        "longitude": 74.9950,
        "accepted_food_types": "packaged,cooked,dairy",
        "pickup_hours": "8:00 AM - 7:00 PM",
        "notes": "Runs a daily community kitchen. No raw produce.",
        "is_verified": False,
    },
    {
        "name": "Puttur Helping Hands",
        "contact_person": "Shruthi Rai",
        "phone": "9000000008",
        "email": "helpinghands@puttur.example",
        "address_line": "Main Road, Near Private Bus Stand",
        "area": "Puttur",
        "city": "Puttur",
        "district": "Dakshina Kannada",
        "pincode": "574201",
        "latitude": 12.7590,
        "longitude": 75.2010,
        "accepted_food_types": "packaged,produce,bakery",
        "pickup_hours": "9:00 AM - 6:00 PM",
        "notes": "Village outreach team. Packaged groceries and bakery items only.",
        "is_verified": False,
    },
]


def seed_demo_ngos(db: Session, *, owner_id: int) -> bool:
    if int(db.scalar(select(func.count()).select_from(Ngo)) or 0) > 0:
        return False
    for item in DEMO_NGOS:
        db.add(
            Ngo(
                name=item["name"],
                contact_person=item["contact_person"],
                phone=item["phone"],
                email=item["email"],
                address_line=item["address_line"],
                area=item["area"],
                city=item["city"],
                district=item["district"],
                state="Karnataka",
                pincode=item["pincode"],
                latitude=Decimal(str(item["latitude"])),
                longitude=Decimal(str(item["longitude"])),
                accepted_food_types=item["accepted_food_types"],
                pickup_hours=item["pickup_hours"],
                notes=item["notes"],
                is_active=True,
                accepting_donations=True,
                is_verified=item["is_verified"],
                created_by=owner_id,
            )
        )
    db.commit()
    return True


def ensure_ngo_user(db: Session, *, ngo: Ngo, username: str, full_name: str, password: str) -> User:
    normalized = username.strip().lower()
    existing = db.scalar(select(User).where(User.username == normalized))
    if existing is not None:
        return existing
    linked = db.scalar(select(User).where(User.ngo_id == ngo.id))
    if linked is not None:
        return linked
    user = User(
        username=normalized,
        full_name=full_name.strip(),
        role="ngo",
        password_hash=hash_password(password),
        is_active=True,
        ngo_id=ngo.id,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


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
            ngos_created = seed_demo_ngos(db, owner_id=owner.id)
            ngo = db.scalar(select(Ngo).order_by(Ngo.id))
            if ngo is not None:
                ensure_ngo_user(
                    db,
                    ngo=ngo,
                    username=settings.ngo_username,
                    full_name=settings.ngo_full_name,
                    password=settings.ngo_password,
                )
            print("Demo data seeded." if created else "Demo data already present; skipped.")
            print("Demo NGOs seeded." if ngos_created else "Demo NGOs already present; skipped.")
        sync_alerts_for_all(db)
        print(f"Seed complete. Owner account: {owner.username}")


if __name__ == "__main__":
    run_seed()
