from decimal import Decimal

from fastapi import APIRouter, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

import httpx

from ..deps import DbSession, OwnerUser, ShopUser
from ..domain import FOOD_TYPES, haversine_km
from ..errors import AppError
from ..models import Donation, Ngo, User
from ..schemas import NgoAccountCreate, NgoCreate, NgoUpdate
from ..security import hash_password
from ..serializers import serialize_ngo
from ..services.donations import account_summary, ngo_accounts

router = APIRouter(prefix="/ngos", tags=["ngos"])


def _get_ngo(db: Session, ngo_id: int) -> Ngo:
    ngo = db.get(Ngo, ngo_id)
    if ngo is None:
        raise AppError(404, "NGO_NOT_FOUND", "That NGO does not exist.")
    return ngo


def _ensure_unique_name(db: Session, name: str, city: str, exclude_id: int | None = None) -> None:
    stmt = select(Ngo).where(func.lower(Ngo.name) == name.lower(), func.lower(Ngo.city) == city.lower())
    if exclude_id is not None:
        stmt = stmt.where(Ngo.id != exclude_id)
    if db.scalar(stmt) is not None:
        raise AppError(409, "NGO_NAME_EXISTS", "An NGO with this name already exists in that city.")


def _coord(value: float | None) -> Decimal | None:
    return None if value is None else Decimal(str(round(value, 6)))


def _text_matches(ngo: Ngo, query: str) -> bool:
    haystack = " ".join(
        filter(
            None,
            [
                ngo.name,
                ngo.contact_person,
                ngo.address_line,
                ngo.area,
                ngo.city,
                ngo.district,
                ngo.state,
                ngo.pincode,
            ],
        )
    ).lower()
    return query in haystack


@router.get("")
def list_ngos(
    user: ShopUser,
    db: DbSession,
    lat: float | None = Query(default=None, ge=-90, le=90),
    lng: float | None = Query(default=None, ge=-180, le=180),
    radius_km: float = Query(default=25, ge=1, le=200),
    q: str | None = Query(default=None, max_length=100),
    food_type: str | None = Query(default=None, max_length=20),
    accepting_only: bool = Query(default=False),
    include_inactive: bool = Query(default=False),
) -> list[dict]:
    if (lat is None) != (lng is None):
        raise AppError(422, "INVALID_COORDINATES", "Provide both latitude and longitude to search nearby.")
    if food_type is not None and food_type not in FOOD_TYPES:
        raise AppError(422, "INVALID_FOOD_TYPE", "That food type is not supported.")

    owner_view = include_inactive and user.role == "owner"
    stmt = select(Ngo)
    if not owner_view:
        stmt = stmt.where(Ngo.is_active.is_(True))
    if accepting_only:
        stmt = stmt.where(Ngo.accepting_donations.is_(True))
    ngos = list(db.scalars(stmt).all())

    query = (q or "").strip().lower()
    if query:
        ngos = [ngo for ngo in ngos if _text_matches(ngo, query)]
    if food_type is not None:
        ngos = [ngo for ngo in ngos if food_type in ngo.food_types_list]

    accounts = ngo_accounts(db, [ngo.id for ngo in ngos]) if owner_view else {}
    rows: list[tuple[Ngo, float | None]] = []
    if lat is not None and lng is not None:
        for ngo in ngos:
            if ngo.latitude is None or ngo.longitude is None:
                continue
            distance = haversine_km(lat, lng, float(ngo.latitude), float(ngo.longitude))
            if distance <= radius_km:
                rows.append((ngo, distance))
        rows.sort(key=lambda item: (item[1], item[0].name.lower()))
    else:
        rows = [(ngo, None) for ngo in ngos]
        rows.sort(key=lambda item: (item[0].city.lower(), item[0].name.lower()))

    return [
        serialize_ngo(
            ngo,
            distance_km=distance,
            account=account_summary(accounts[ngo.id]) if owner_view and ngo.id in accounts else None,
        )
        for ngo, distance in rows
    ]


@router.get("/geocode")
async def geocode(_: OwnerUser, q: str = Query(min_length=3, max_length=200)) -> dict:
    """Address -> coordinates lookup using OpenStreetMap Nominatim (no API key)."""
    empty = {"found": False, "latitude": None, "longitude": None, "display_name": None}
    try:
        async with httpx.AsyncClient(
            timeout=6.0,
            headers={"User-Agent": "FreshKeep/1.0 (college inventory project)"},
        ) as client:
            response = await client.get(
                "https://nominatim.openstreetmap.org/search",
                params={"q": q.strip(), "format": "jsonv2", "limit": 1, "countrycodes": "in"},
            )
        if response.status_code != 200:
            return empty
        results = response.json()
        if not isinstance(results, list) or not results:
            return empty
        first = results[0]
        return {
            "found": True,
            "latitude": float(first["lat"]),
            "longitude": float(first["lon"]),
            "display_name": first.get("display_name"),
        }
    except Exception:
        return empty


@router.get("/{ngo_id}")
def get_ngo(ngo_id: int, user: ShopUser, db: DbSession) -> dict:
    ngo = _get_ngo(db, ngo_id)
    account = None
    if user.role == "owner":
        accounts = ngo_accounts(db, [ngo.id])
        account = account_summary(accounts[ngo.id]) if ngo.id in accounts else None
    return serialize_ngo(ngo, account=account)


@router.post("", status_code=201)
def create_ngo(payload: NgoCreate, user: OwnerUser, db: DbSession) -> dict:
    _ensure_unique_name(db, payload.name, payload.city)
    ngo = Ngo(
        name=payload.name,
        contact_person=payload.contact_person,
        phone=payload.phone,
        email=payload.email,
        address_line=payload.address_line,
        area=payload.area,
        city=payload.city,
        district=payload.district,
        state=payload.state,
        pincode=payload.pincode,
        latitude=_coord(payload.latitude),
        longitude=_coord(payload.longitude),
        accepted_food_types=",".join(payload.accepted_food_types),
        pickup_hours=payload.pickup_hours,
        notes=payload.notes,
        is_active=True,
        accepting_donations=True,
        is_verified=False,
        created_by=user.id,
    )
    db.add(ngo)
    db.commit()
    db.refresh(ngo)
    return serialize_ngo(ngo, account=None)


@router.patch("/{ngo_id}")
def update_ngo(ngo_id: int, payload: NgoUpdate, _: OwnerUser, db: DbSession) -> dict:
    ngo = _get_ngo(db, ngo_id)
    changes = payload.model_dump(exclude_unset=True)
    new_name = changes.get("name", ngo.name) or ngo.name
    new_city = changes.get("city", ngo.city) or ngo.city
    if ("name" in changes and changes["name"] is not None) or ("city" in changes and changes["city"] is not None):
        _ensure_unique_name(db, new_name, new_city, exclude_id=ngo.id)
    for field in (
        "name",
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
        "is_active",
        "is_verified",
        "accepting_donations",
    ):
        if field in changes and (changes[field] is not None or field in ("email", "area", "district", "pincode", "pickup_hours", "notes")):
            setattr(ngo, field, changes[field])
    if "accepted_food_types" in changes and changes["accepted_food_types"] is not None:
        ngo.accepted_food_types = ",".join(changes["accepted_food_types"])
    if "latitude" in changes:
        ngo.latitude = _coord(changes["latitude"])
        ngo.longitude = _coord(changes["longitude"])
    db.commit()
    db.refresh(ngo)
    accounts = ngo_accounts(db, [ngo.id])
    account = account_summary(accounts[ngo.id]) if ngo.id in accounts else None
    return serialize_ngo(ngo, account=account)


@router.delete("/{ngo_id}")
def delete_ngo(ngo_id: int, _: OwnerUser, db: DbSession) -> dict:
    ngo = _get_ngo(db, ngo_id)
    has_donations = db.scalar(
        select(func.count()).select_from(Donation).where(Donation.ngo_id == ngo.id)
    )
    if has_donations:
        raise AppError(
            409,
            "NGO_HAS_DONATIONS",
            "This NGO has donation history. Mark it inactive instead of deleting it.",
        )
    # The NGO login account cannot exist without its NGO (role check constraint), so remove it too.
    account = db.scalar(select(User).where(User.ngo_id == ngo.id))
    if account is not None:
        db.delete(account)
        db.flush()
    db.delete(ngo)
    db.commit()
    return {"ok": True}


@router.post("/{ngo_id}/account", status_code=201)
def create_ngo_account(ngo_id: int, payload: NgoAccountCreate, _: OwnerUser, db: DbSession) -> dict:
    ngo = _get_ngo(db, ngo_id)
    ensure_ngo_available_for_account(ngo)
    existing = db.scalar(select(User).where(User.ngo_id == ngo.id))
    if existing is not None:
        raise AppError(409, "NGO_ACCOUNT_EXISTS", "This NGO already has a login account.")
    duplicate = db.scalar(select(User).where(func.lower(User.username) == payload.username.lower()))
    if duplicate is not None:
        raise AppError(409, "USERNAME_EXISTS", "That username is already in use.")
    user = User(
        username=payload.username,
        full_name=payload.full_name or ngo.contact_person,
        role="ngo",
        password_hash=hash_password(payload.password),
        is_active=True,
        ngo_id=ngo.id,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return serialize_ngo(ngo, account=account_summary(user))


def ensure_ngo_available_for_account(ngo: Ngo) -> None:
    if not ngo.is_active:
        raise AppError(409, "NGO_INACTIVE", "Activate this NGO before creating a login for it.")
