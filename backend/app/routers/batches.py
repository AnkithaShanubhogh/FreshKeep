from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..deps import ShopUser, DbSession
from ..domain import (
    compute_batch_state,
    compute_return_deadline,
    local_today,
    money,
    percent,
)
from ..errors import AppError
from ..models import Batch, Product, Supplier
from ..schemas import BatchCreate, ProductInput
from ..serializers import serialize_batch
from ..services.alerts import sync_alerts
from ..services.settings_service import get_settings_row

router = APIRouter(prefix="/batches", tags=["batches"])


def _resolve_product(db: Session, data: ProductInput) -> Product:
    product: Product | None = None
    if data.id is not None:
        product = db.get(Product, data.id)
        if product is None:
            raise AppError(404, "PRODUCT_NOT_FOUND", "The selected product no longer exists.")
    elif data.barcode:
        product = db.scalar(select(Product).where(Product.barcode == data.barcode))
    else:
        product = db.scalar(
            select(Product).where(func.lower(Product.name) == data.name.lower(), Product.barcode.is_(None))
        )

    if product is not None:
        if data.barcode and data.barcode != product.barcode:
            clash = db.scalar(select(Product).where(Product.barcode == data.barcode, Product.id != product.id))
            if clash is not None:
                raise AppError(409, "BARCODE_IN_USE", "That barcode is already linked to another product.")
            product.barcode = data.barcode
        product.name = data.name
        product.brand = data.brand
        product.category = data.category
        product.image_url = data.image_url
        product.is_food = data.is_food
        return product

    product = Product(
        barcode=data.barcode,
        name=data.name,
        brand=data.brand,
        category=data.category,
        image_url=data.image_url,
        is_food=data.is_food,
    )
    db.add(product)
    db.flush()
    return product


@router.post("", status_code=201)
def create_batch(payload: BatchCreate, user: ShopUser, db: DbSession) -> dict:
    supplier = db.get(Supplier, payload.supplier_id)
    if supplier is None:
        raise AppError(404, "SUPPLIER_NOT_FOUND", "That supplier does not exist.")
    if not supplier.is_active:
        raise AppError(409, "SUPPLIER_INACTIVE", "This supplier is inactive. Choose an active supplier.")

    product = _resolve_product(db, payload.product)
    return_deadline = compute_return_deadline(payload.expiry_date, supplier.return_rule, supplier.return_window_days)
    batch = Batch(
        product=product,
        supplier=supplier,
        quantity_received=payload.quantity,
        quantity_remaining=payload.quantity,
        cost_price=money(payload.cost_price),
        expiry_date=payload.expiry_date,
        return_rule=supplier.return_rule,
        return_window_days=supplier.return_window_days,
        refund_percentage=percent(supplier.refund_percentage),
        return_deadline=return_deadline,
        created_by=user.id,
    )
    db.add(batch)
    db.commit()
    sync_alerts(db)

    settings_row = get_settings_row(db)
    return serialize_batch(batch, settings_row.red_days, settings_row.yellow_days, local_today())


@router.get("")
def list_batches(
    _: ShopUser,
    db: DbSession,
    status: Literal["red", "yellow", "green", "closed"] | None = Query(default=None),
    supplier_id: int | None = Query(default=None, ge=1),
    q: str | None = Query(default=None, max_length=100),
    include_closed: bool = Query(default=False),
) -> list[dict]:
    settings_row = get_settings_row(db)
    today = local_today()

    stmt = select(Batch)
    if supplier_id is not None:
        stmt = stmt.where(Batch.supplier_id == supplier_id)
    if status == "closed":
        stmt = stmt.where(Batch.quantity_remaining <= 0)
    elif not include_closed:
        stmt = stmt.where(Batch.quantity_remaining > 0)
    stmt = stmt.order_by(Batch.expiry_date.asc(), Batch.id.asc())

    rows = db.scalars(stmt).all()
    query = (q or "").strip().lower()
    serialized: list[dict] = []
    for batch in rows:
        item = serialize_batch(batch, settings_row.red_days, settings_row.yellow_days, today)
        if status is not None and item["status"] != status:
            continue
        if query:
            haystack = " ".join(
                filter(
                    None,
                    [
                        item["product"]["name"],
                        item["product"]["brand"],
                        item["product"]["barcode"],
                        item["supplier"]["name"],
                        item["code"],
                    ],
                )
            ).lower()
            if query not in haystack:
                continue
        serialized.append(item)
    return serialized


@router.get("/{batch_id}")
def get_batch(batch_id: int, _: ShopUser, db: DbSession) -> dict:
    batch = db.get(Batch, batch_id)
    if batch is None:
        raise AppError(404, "BATCH_NOT_FOUND", "That batch does not exist.")
    settings_row = get_settings_row(db)
    return serialize_batch(batch, settings_row.red_days, settings_row.yellow_days, local_today())
