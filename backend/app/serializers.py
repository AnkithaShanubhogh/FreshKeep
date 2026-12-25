"""JSON-safe response builders. All money values are converted to floats only here."""

from __future__ import annotations

from datetime import date, datetime

from .domain import compute_batch_state
from .models import Alert, Batch, Product, ReturnItem, Setting, Supplier, SupplierReturn, User, WasteLog


def iso(value: datetime | None) -> str | None:
    return value.isoformat() if value is not None else None


def serialize_user(user: User) -> dict:
    return {
        "id": user.id,
        "username": user.username,
        "full_name": user.full_name,
        "role": user.role,
        "is_active": user.is_active,
    }


def serialize_supplier(supplier: Supplier) -> dict:
    return {
        "id": supplier.id,
        "name": supplier.name,
        "phone": supplier.phone,
        "return_rule": supplier.return_rule,
        "return_window_days": supplier.return_window_days,
        "refund_percentage": float(supplier.refund_percentage),
        "is_active": supplier.is_active,
        "notes": supplier.notes,
        "created_at": iso(supplier.created_at),
        "updated_at": iso(supplier.updated_at),
    }


def serialize_product(product: Product) -> dict:
    return {
        "id": product.id,
        "name": product.name,
        "brand": product.brand,
        "category": product.category,
        "barcode": product.barcode,
        "image_url": product.image_url,
    }


def serialize_batch(batch: Batch, red_days: int, yellow_days: int, today: date) -> dict:
    state = compute_batch_state(
        expiry_date=batch.expiry_date,
        return_deadline=batch.return_deadline,
        quantity_remaining=batch.quantity_remaining,
        cost_price=batch.cost_price,
        refund_percentage=batch.refund_percentage,
        red_days=red_days,
        yellow_days=yellow_days,
        today=today,
    )
    return {
        "id": batch.id,
        "code": f"B-{batch.id:04d}",
        "product": serialize_product(batch.product),
        "supplier": {
            "id": batch.supplier.id,
            "name": batch.supplier.name,
            "is_active": batch.supplier.is_active,
        },
        "quantity_received": batch.quantity_received,
        "quantity_remaining": batch.quantity_remaining,
        "cost_price": float(batch.cost_price),
        "expiry_date": batch.expiry_date.isoformat(),
        "return_deadline": batch.return_deadline.isoformat(),
        "return_rule": batch.return_rule,
        "return_window_days": batch.return_window_days,
        "refund_percentage": float(batch.refund_percentage),
        "expected_refund_remaining": float(state.expected_refund_remaining),
        "days_to_expiry": state.days_to_expiry,
        "days_to_return": state.days_to_return,
        "expiry_state": state.expiry_state,
        "return_state": state.return_state,
        "return_urgency": state.return_urgency,
        "status": state.status,
        "is_returnable": state.is_returnable,
        "created_at": iso(batch.created_at),
    }


def serialize_return_item(item: ReturnItem) -> dict:
    return {
        "id": item.id,
        "batch_id": item.batch_id,
        "batch_code": f"B-{item.batch_id:04d}",
        "product_name": item.batch.product.name,
        "brand": item.batch.product.brand,
        "quantity": item.quantity,
        "unit_cost": float(item.unit_cost),
        "refund_percentage": float(item.refund_percentage),
        "expected_refund": float(item.expected_refund),
    }


def serialize_return(ret: SupplierReturn) -> dict:
    return {
        "id": ret.id,
        "code": f"R-{ret.id:04d}",
        "supplier": {"id": ret.supplier.id, "name": ret.supplier.name},
        "status": ret.status,
        "expected_refund": float(ret.expected_refund),
        "actual_refund_amount": float(ret.actual_refund_amount) if ret.actual_refund_amount is not None else None,
        "notes": ret.notes,
        "items": [serialize_return_item(item) for item in ret.items],
        "total_units": sum(item.quantity for item in ret.items),
        "created_at": iso(ret.created_at),
        "created_by_name": ret.creator.full_name if ret.creator else None,
        "sent_at": iso(ret.sent_at),
        "sent_by_name": ret.sent_by_user.full_name if ret.sent_by_user else None,
        "refunded_at": iso(ret.refunded_at),
        "refunded_by_name": ret.refunded_by_user.full_name if ret.refunded_by_user else None,
        "cancelled_at": iso(ret.cancelled_at),
    }


def serialize_alert(alert: Alert, today: date) -> dict:
    batch = alert.batch
    return {
        "id": alert.id,
        "type": alert.type,
        "severity": alert.severity,
        "due_date": alert.due_date.isoformat(),
        "days_left": (alert.due_date - today).days,
        "batch_id": alert.batch_id,
        "batch_code": f"B-{batch.id:04d}",
        "product_name": batch.product.name,
        "brand": batch.product.brand,
        "supplier_name": batch.supplier.name,
        "quantity_remaining": batch.quantity_remaining,
        "read_at": iso(alert.read_at),
        "is_read": alert.read_at is not None,
        "created_at": iso(alert.created_at),
    }


def serialize_waste(log: WasteLog) -> dict:
    return {
        "id": log.id,
        "batch_id": log.batch_id,
        "batch_code": f"B-{log.batch_id:04d}",
        "product_name": log.batch.product.name,
        "brand": log.batch.product.brand,
        "waste_type": log.waste_type,
        "quantity": log.quantity,
        "unit_cost": float(log.unit_cost),
        "loss_amount": float(log.loss_amount),
        "note": log.note,
        "created_at": iso(log.created_at),
        "logged_by_name": log.user.full_name if log.user else None,
    }


def serialize_settings(row: Setting) -> dict:
    return {
        "red_days": row.red_days,
        "yellow_days": row.yellow_days,
        "updated_at": iso(row.updated_at),
    }
