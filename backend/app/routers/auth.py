from fastapi import APIRouter
from sqlalchemy import select

from ..deps import CurrentUser, DbSession
from ..errors import AppError
from ..models import User
from ..schemas import ChangePasswordRequest, LoginRequest
from ..security import create_access_token, hash_password, verify_password
from ..serializers import serialize_user
from ..services.alerts import sync_alerts

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login")
def login(payload: LoginRequest, db: DbSession) -> dict:
    user = db.scalar(select(User).where(User.username == payload.username))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise AppError(401, "INVALID_CREDENTIALS", "Incorrect username or password.")
    if not user.is_active:
        raise AppError(403, "ACCOUNT_DISABLED", "This account has been disabled. Contact the owner.")
    token, expires_at = create_access_token(user.id, user.role)
    sync_alerts(db, user_ids=[user.id])
    return {
        "access_token": token,
        "token_type": "bearer",
        "expires_at": expires_at.isoformat(),
        "user": serialize_user(user),
    }


@router.get("/me")
def me(user: CurrentUser) -> dict:
    return {"user": serialize_user(user)}


@router.post("/change-password")
def change_password(payload: ChangePasswordRequest, user: CurrentUser, db: DbSession) -> dict:
    if not verify_password(payload.current_password, user.password_hash):
        raise AppError(400, "WRONG_PASSWORD", "Your current password is incorrect.")
    if payload.current_password == payload.new_password:
        raise AppError(400, "SAME_PASSWORD", "Choose a password different from your current one.")
    user.password_hash = hash_password(payload.new_password)
    db.commit()
    return {"ok": True}
