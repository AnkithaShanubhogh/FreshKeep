from fastapi import APIRouter

from ..deps import ShopUser, DbSession, OwnerUser
from ..schemas import SettingsUpdate
from ..serializers import serialize_settings
from ..services.alerts import sync_alerts
from ..services.settings_service import get_settings_row

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("")
def get_settings(_: ShopUser, db: DbSession) -> dict:
    return serialize_settings(get_settings_row(db))


@router.patch("")
def update_settings(payload: SettingsUpdate, user: OwnerUser, db: DbSession) -> dict:
    row = get_settings_row(db)
    row.red_days = payload.red_days
    row.yellow_days = payload.yellow_days
    if payload.business_name is not None:
        row.business_name = payload.business_name
    if payload.store_type is not None:
        row.store_type = payload.store_type
    if payload.city is not None:
        row.city = payload.city or None
    row.updated_by = user.id
    db.commit()
    db.refresh(row)
    sync_alerts(db)
    return serialize_settings(row)
