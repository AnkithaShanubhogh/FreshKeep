"""Alert synchronisation shared by the scheduler, routes and startup catch-up."""

from __future__ import annotations

from datetime import date, datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..domain import desired_alerts_for_batch, local_today
from ..models import Alert, Batch, User
from .settings_service import get_settings_row


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _desired_alert_map(
    db: Session, red_days: int, yellow_days: int, today: date
) -> dict[tuple[int, str], tuple[int, str, str, date]]:
    batches = db.scalars(select(Batch).where(Batch.quantity_remaining > 0)).all()
    desired: dict[tuple[int, str], tuple[int, str, str, date]] = {}
    for batch in batches:
        for alert_type, severity, due_date in desired_alerts_for_batch(
            quantity_remaining=batch.quantity_remaining,
            expiry_date=batch.expiry_date,
            return_deadline=batch.return_deadline,
            red_days=red_days,
            yellow_days=yellow_days,
            today=today,
        ):
            dedupe_key = f"{alert_type}:{batch.id}:{due_date.isoformat()}"
            desired[(batch.id, dedupe_key)] = (batch.id, alert_type, severity, due_date)
    return desired


def sync_alerts(db: Session, *, user_ids: list[int] | None = None, today: date | None = None) -> dict[str, int]:
    """Make alert rows reflect current stock, deadlines and thresholds.

    - One alert per user, batch, alert type and due date.
    - Severity escalation (yellow -> red) resets read state so it is noticed again.
    - Alerts that no longer apply (resolved stock, closed return window, green again) are removed.
    - Commits the session.
    """
    settings_row = get_settings_row(db)
    day = today or local_today()
    now = _utcnow()

    users_query = select(User).where(User.is_active.is_(True), User.role.in_(("owner", "staff")))
    if user_ids is not None:
        if not user_ids:
            return {"created": 0, "updated": 0, "removed": 0, "total": 0}
        users_query = users_query.where(User.id.in_(user_ids))
    users = db.scalars(users_query).all()
    user_ids_active = [u.id for u in users]

    desired = _desired_alert_map(db, settings_row.red_days, settings_row.yellow_days, day)

    existing_query = select(Alert)
    if user_ids is not None:
        existing_query = existing_query.where(Alert.user_id.in_(user_ids_active))
    existing = db.scalars(existing_query).all() if user_ids_active else []
    existing_by_key = {(alert.user_id, alert.dedupe_key): alert for alert in existing}

    wanted_keys = {(uid, dedupe_key) for uid in user_ids_active for (_, dedupe_key) in desired.keys()}
    created = updated = removed = 0

    for alert in existing:
        if (alert.user_id, alert.dedupe_key) not in wanted_keys:
            db.delete(alert)
            removed += 1

    for uid in user_ids_active:
        for (batch_id, dedupe_key), (_bid, alert_type, severity, due_date) in desired.items():
            current = existing_by_key.get((uid, dedupe_key))
            if current is None:
                db.add(
                    Alert(
                        user_id=uid,
                        batch_id=batch_id,
                        type=alert_type,
                        severity=severity,
                        due_date=due_date,
                        dedupe_key=dedupe_key,
                    )
                )
                created += 1
            elif current.severity != severity:
                current.severity = severity
                current.read_at = None
                current.updated_at = now
                updated += 1

    db.commit()
    total = len(wanted_keys)
    return {"created": created, "updated": updated, "removed": removed, "total": total}


def sync_alerts_for_all(db: Session, today: date | None = None) -> dict[str, int]:
    return sync_alerts(db, today=today)
