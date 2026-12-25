from typing import Annotated

import jwt
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .database import get_db
from .errors import AppError
from .models import User
from .security import decode_access_token

bearer_scheme = HTTPBearer(auto_error=False)
DbSession = Annotated[Session, Depends(get_db)]


def get_current_user(
    db: DbSession,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)] = None,
) -> User:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise AppError(401, "NOT_AUTHENTICATED", "Please log in to continue.")
    try:
        payload = decode_access_token(credentials.credentials)
    except jwt.ExpiredSignatureError as exc:
        raise AppError(401, "SESSION_EXPIRED", "Your session has expired. Please log in again.") from exc
    except jwt.PyJWTError as exc:
        raise AppError(401, "NOT_AUTHENTICATED", "Please log in to continue.") from exc

    try:
        user_id = int(payload.get("sub", ""))
    except (TypeError, ValueError) as exc:
        raise AppError(401, "NOT_AUTHENTICATED", "Please log in to continue.") from exc

    user = db.get(User, user_id)
    if user is None:
        raise AppError(401, "NOT_AUTHENTICATED", "Please log in to continue.")
    if not user.is_active:
        raise AppError(401, "ACCOUNT_DISABLED", "This account has been disabled. Contact the owner.")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def require_owner(user: CurrentUser) -> User:
    if user.role != "owner":
        raise AppError(403, "FORBIDDEN", "Only the owner can perform this action.")
    return user


OwnerUser = Annotated[User, Depends(require_owner)]
