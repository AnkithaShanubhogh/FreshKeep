from fastapi import APIRouter
from sqlalchemy import func, select

from ..config import get_settings
from ..deps import CurrentUser, DbSession
from ..errors import AppError
from ..models import Ngo, User
from ..schemas import ALL_FOOD_TYPES, ChangePasswordRequest, LoginRequest, RegisterRequest
from ..security import create_access_token, hash_password, verify_password
from ..serializers import serialize_shop, serialize_user
from ..services.alerts import sync_alerts
from ..services.settings_service import get_settings_row

router = APIRouter(prefix="/auth", tags=["auth"])


def _auth_payload(db: DbSession, user: User) -> dict:
    token, expires_at = create_access_token(user.id, user.role)
    return {
        "access_token": token,
        "token_type": "bearer",
        "expires_at": expires_at.isoformat(),
        "user": serialize_user(user),
        "shop": serialize_shop(get_settings_row(db)),
    }


@router.post("/login")
def login(payload: LoginRequest, db: DbSession) -> dict:
    user = db.scalar(select(User).where(User.username == payload.username))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise AppError(401, "INVALID_CREDENTIALS", "Incorrect username or password.")
    if not user.is_active:
        raise AppError(403, "ACCOUNT_DISABLED", "This account has been disabled. Contact the owner.")
    if user.role != "ngo":
        sync_alerts(db, user_ids=[user.id])
    return _auth_payload(db, user)


@router.post("/register", status_code=201)
def register(payload: RegisterRequest, db: DbSession) -> dict:
    if not get_settings().allow_registration:
        raise AppError(403, "REGISTRATION_DISABLED", "New account registration is disabled.")

    existing = db.scalar(select(User).where(func.lower(User.username) == payload.username))
    if existing is not None:
        raise AppError(409, "USERNAME_EXISTS", "That username is already in use.")

    shop = get_settings_row(db)
    ngo: Ngo | None = None

    if payload.role == "owner":
        # The owner sets up the business profile for this workspace.
        shop.business_name = payload.business_name or shop.business_name or "FreshKeep Store"
        shop.store_type = payload.store_type or shop.store_type or "grocery"
        if payload.city:
            shop.city = payload.city
    elif payload.role == "ngo":
        duplicate = db.scalar(
            select(Ngo).where(
                func.lower(Ngo.name) == (payload.ngo_name or "").lower(),
                func.lower(Ngo.city) == (payload.city or "").lower(),
            )
        )
        if duplicate is not None:
            raise AppError(409, "NGO_NAME_EXISTS", "An NGO with this name already exists in that city.")
        ngo = Ngo(
            name=payload.ngo_name,
            contact_person=payload.full_name,
            phone=payload.phone,
            email=payload.email,
            address_line=payload.address_line,
            area=payload.area,
            city=payload.city,
            district=payload.district,
            state=payload.state or "Karnataka",
            pincode=payload.pincode,
            latitude=payload.latitude,
            longitude=payload.longitude,
            accepted_food_types=",".join(payload.accepted_food_types or ALL_FOOD_TYPES),
            pickup_hours=payload.pickup_hours,
            notes=payload.notes,
            is_active=True,
            accepting_donations=True,
            is_verified=False,
            created_by=None,
        )
        db.add(ngo)
        db.flush()

    user = User(
        username=payload.username,
        full_name=payload.full_name,
        role=payload.role,
        password_hash=hash_password(payload.password),
        is_active=True,
        ngo_id=ngo.id if ngo is not None else None,
    )
    db.add(user)
    db.flush()
    if payload.role == "owner":
        shop.updated_by = user.id
    db.commit()
    db.refresh(user)
    if user.role != "ngo":
        sync_alerts(db, user_ids=[user.id])
    return _auth_payload(db, user)


@router.get("/me")
def me(user: CurrentUser, db: DbSession) -> dict:
    return {"user": serialize_user(user), "shop": serialize_shop(get_settings_row(db))}


@router.post("/change-password")
def change_password(payload: ChangePasswordRequest, user: CurrentUser, db: DbSession) -> dict:
    if not verify_password(payload.current_password, user.password_hash):
        raise AppError(400, "WRONG_PASSWORD", "Your current password is incorrect.")
    if payload.current_password == payload.new_password:
        raise AppError(400, "SAME_PASSWORD", "Choose a password different from your current one.")
    user.password_hash = hash_password(payload.new_password)
    db.commit()
    return {"ok": True}
