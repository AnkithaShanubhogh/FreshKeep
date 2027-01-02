from fastapi import APIRouter
from sqlalchemy import func, select

from ..deps import DbSession, OwnerUser
from ..errors import AppError
from ..models import User
from ..schemas import UserCreate, UserUpdate
from ..security import hash_password
from ..serializers import serialize_user
from ..services.alerts import sync_alerts

router = APIRouter(prefix="/users", tags=["users"])


def _active_owner_count(db: DbSession, exclude_id: int | None = None) -> int:
    stmt = select(func.count()).select_from(User).where(User.role == "owner", User.is_active.is_(True))
    if exclude_id is not None:
        stmt = stmt.where(User.id != exclude_id)
    return int(db.scalar(stmt) or 0)


@router.get("")
def list_users(_: OwnerUser, db: DbSession) -> list[dict]:
    users = db.scalars(select(User).order_by(User.id)).all()
    return [serialize_user(user) for user in users]


@router.post("", status_code=201)
def create_user(payload: UserCreate, _: OwnerUser, db: DbSession) -> dict:
    existing = db.scalar(select(User).where(func.lower(User.username) == payload.username.lower()))
    if existing is not None:
        raise AppError(409, "USERNAME_EXISTS", "That username is already in use.")
    user = User(
        username=payload.username,
        full_name=payload.full_name,
        role=payload.role,
        password_hash=hash_password(payload.password),
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    sync_alerts(db, user_ids=[user.id])
    return serialize_user(user)


@router.patch("/{user_id}")
def update_user(user_id: int, payload: UserUpdate, _: OwnerUser, db: DbSession) -> dict:
    user = db.get(User, user_id)
    if user is None:
        raise AppError(404, "USER_NOT_FOUND", "That account does not exist.")
    changes = payload.model_dump(exclude_unset=True)

    if user.role == "ngo":
        # NGO accounts are linked to an NGO record: only active status and password can change here.
        if (changes.get("role") not in (None, "ngo")) or (changes.get("full_name") not in (None, user.full_name)):
            raise AppError(
                409,
                "NGO_ACCOUNT_MANAGED",
                "Manage this NGO account from the NGO directory instead of changing its role or name.",
            )
        if "is_active" in changes and changes["is_active"] is not None:
            user.is_active = changes["is_active"]
        if changes.get("new_password"):
            user.password_hash = hash_password(changes["new_password"])
        db.commit()
        db.refresh(user)
        return serialize_user(user)

    new_role = changes.get("role", user.role)
    new_active = changes.get("is_active", user.is_active)
    if user.role == "owner" and user.is_active and (new_role != "owner" or not new_active):
        if _active_owner_count(db, exclude_id=user.id) == 0:
            raise AppError(409, "LAST_OWNER", "At least one active owner account is required.")

    if "full_name" in changes and changes["full_name"] is not None:
        user.full_name = changes["full_name"]
    if "role" in changes and changes["role"] is not None:
        user.role = changes["role"]
    if "is_active" in changes and changes["is_active"] is not None:
        user.is_active = changes["is_active"]
    if changes.get("new_password"):
        user.password_hash = hash_password(changes["new_password"])
    db.commit()
    db.refresh(user)
    # Keep alert rows in sync with active state; disabled accounts should not keep stale alerts.
    sync_alerts(db, user_ids=[user.id])
    return serialize_user(user)
