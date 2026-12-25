from fastapi import APIRouter

from ..deps import CurrentUser, DbSession, OwnerUser
from ..schemas import SettingsUpdate
from ..serializers import serialize_settings
from ..services.alerts import sync_alerts
from ..services.settings_service import get_settings_row

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("")
def get_settings(_: CurrentUser, db: DbSession) -> dict:
    return serialize_settings(get_settings_row(db))


@router.patch("")
def update_settings(payload: SettingsUpdate, user: OwnerUser, db: DbSession) -> dict:
    row = get_settings_row(db)
    row.red_days = payload.red_days
    row.yellow_days = payload.yellow_days
    row.updated_by = user.id
    db.commit()
    db.refresh(row)
    sync_alerts(db)
    return serialize_settings(row)
