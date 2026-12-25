from datetime import datetime, timezone

from fastapi import APIRouter, Query
from sqlalchemy import func, select

from ..deps import CurrentUser, DbSession, OwnerUser
from ..domain import local_today
from ..errors import AppError
from ..models import Alert
from ..serializers import serialize_alert
from ..services.alerts import sync_alerts_for_all

router = APIRouter(prefix="/alerts", tags=["alerts"])


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _unread_count(db: DbSession, user_id: int) -> int:
    return int(
        db.scalar(select(func.count()).select_from(Alert).where(Alert.user_id == user_id, Alert.read_at.is_(None))) or 0
    )


def _priority(alert: Alert, today) -> tuple:
    due_days = (alert.due_date - today).days
    return (
        0 if alert.read_at is None else 1,
        0 if alert.severity == "red" else 1,
        due_days,
        alert.id,
    )


@router.get("")
def list_alerts(
    user: CurrentUser,
    db: DbSession,
    unread_only: bool = Query(default=False),
) -> dict:
    today = local_today()
    stmt = select(Alert).where(Alert.user_id == user.id)
    if unread_only:
        stmt = stmt.where(Alert.read_at.is_(None))
    alerts = list(db.scalars(stmt).all())
    alerts.sort(key=lambda alert: _priority(alert, today))
    return {
        "alerts": [serialize_alert(alert, today) for alert in alerts],
        "unread_count": _unread_count(db, user.id),
    }


@router.patch("/{alert_id}/read")
def mark_alert_read(alert_id: int, user: CurrentUser, db: DbSession) -> dict:
    alert = db.get(Alert, alert_id)
    if alert is None or alert.user_id != user.id:
        raise AppError(404, "ALERT_NOT_FOUND", "That alert no longer exists.")
    if alert.read_at is None:
        alert.read_at = _utcnow()
        db.commit()
    return {"ok": True, "unread_count": _unread_count(db, user.id)}


@router.post("/read-all")
def mark_all_alerts_read(user: CurrentUser, db: DbSession) -> dict:
    alerts = db.scalars(select(Alert).where(Alert.user_id == user.id, Alert.read_at.is_(None))).all()
    now = _utcnow()
    for alert in alerts:
        alert.read_at = now
    db.commit()
    return {"ok": True, "unread_count": 0}


@router.post("/run-check")
def run_alert_check(_: OwnerUser, db: DbSession) -> dict:
    result = sync_alerts_for_all(db)
    return {"ok": True, **result}
