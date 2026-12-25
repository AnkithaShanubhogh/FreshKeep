from datetime import datetime, timezone

from sqlalchemy.orm import Session

from ..models import Setting


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def get_settings_row(db: Session) -> Setting:
    row = db.get(Setting, 1)
    if row is None:
        row = Setting(id=1, red_days=3, yellow_days=7)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row
