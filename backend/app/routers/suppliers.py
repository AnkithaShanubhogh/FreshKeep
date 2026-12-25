from fastapi import APIRouter, Query
from sqlalchemy import func, select

from ..deps import CurrentUser, DbSession, OwnerUser
from ..domain import percent
from ..errors import AppError
from ..models import Supplier
from ..schemas import SupplierCreate, SupplierUpdate
from ..serializers import serialize_supplier

router = APIRouter(prefix="/suppliers", tags=["suppliers"])


def _get_supplier(db: DbSession, supplier_id: int) -> Supplier:
    supplier = db.get(Supplier, supplier_id)
    if supplier is None:
        raise AppError(404, "SUPPLIER_NOT_FOUND", "That supplier does not exist.")
    return supplier


def _ensure_unique_name(db: DbSession, name: str, exclude_id: int | None = None) -> None:
    stmt = select(Supplier).where(func.lower(Supplier.name) == name.lower())
    if exclude_id is not None:
        stmt = stmt.where(Supplier.id != exclude_id)
    if db.scalar(stmt) is not None:
        raise AppError(409, "SUPPLIER_NAME_EXISTS", "A supplier with this name already exists.")


@router.get("")
def list_suppliers(
    user: CurrentUser,
    db: DbSession,
    include_inactive: bool = Query(default=False),
) -> list[dict]:
    stmt = select(Supplier)
    if not (include_inactive and user.role == "owner"):
        stmt = stmt.where(Supplier.is_active.is_(True))
    suppliers = db.scalars(stmt).all()
    suppliers = sorted(suppliers, key=lambda s: s.name.lower())
    return [serialize_supplier(s) for s in suppliers]


@router.get("/{supplier_id}")
def get_supplier(supplier_id: int, _: CurrentUser, db: DbSession) -> dict:
    return serialize_supplier(_get_supplier(db, supplier_id))


@router.post("", status_code=201)
def create_supplier(payload: SupplierCreate, _: OwnerUser, db: DbSession) -> dict:
    _ensure_unique_name(db, payload.name)
    supplier = Supplier(
        name=payload.name,
        phone=payload.phone,
        return_rule=payload.return_rule,
        return_window_days=payload.return_window_days,
        refund_percentage=percent(payload.refund_percentage),
        notes=payload.notes,
        is_active=True,
    )
    db.add(supplier)
    db.commit()
    db.refresh(supplier)
    return serialize_supplier(supplier)


@router.patch("/{supplier_id}")
def update_supplier(supplier_id: int, payload: SupplierUpdate, _: OwnerUser, db: DbSession) -> dict:
    supplier = _get_supplier(db, supplier_id)
    changes = payload.model_dump(exclude_unset=True)
    if "name" in changes and changes["name"] is not None:
        _ensure_unique_name(db, changes["name"], exclude_id=supplier.id)
        supplier.name = changes["name"]
    if "phone" in changes:
        supplier.phone = changes["phone"]
    if "return_rule" in changes and changes["return_rule"] is not None:
        supplier.return_rule = changes["return_rule"]
    if "return_window_days" in changes and changes["return_window_days"] is not None:
        supplier.return_window_days = changes["return_window_days"]
    if "refund_percentage" in changes and changes["refund_percentage"] is not None:
        supplier.refund_percentage = percent(changes["refund_percentage"])
    if "notes" in changes:
        supplier.notes = changes["notes"]
    if "is_active" in changes and changes["is_active"] is not None:
        supplier.is_active = changes["is_active"]
    db.commit()
    db.refresh(supplier)
    return serialize_supplier(supplier)
