"""JSON-safe response builders. All money values are converted to floats only here."""

from __future__ import annotations

from datetime import date, datetime

from .domain import compute_batch_state
from .models import (
    Alert,
    Batch,
    Donation,
    DonationEvent,
    Ngo,
    Product,
    ReturnItem,
    Setting,
    Supplier,
    SupplierReturn,
    User,
    WasteLog,
)


def iso(value: datetime | None) -> str | None:
    return value.isoformat() if value is not None else None


def serialize_user(user: User) -> dict:
    return {
        "id": user.id,
        "username": user.username,
        "full_name": user.full_name,
        "role": user.role,
        "is_active": user.is_active,
        "ngo_id": user.ngo_id,
        "ngo_name": user.ngo.name if user.ngo_id is not None and user.ngo is not None else None,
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
        "is_food": product.is_food,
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


def serialize_shop(row: Setting) -> dict:
    """Public shop/workspace profile used by registration, login and dashboards."""
    return {
        "name": row.business_name or "FreshKeep Store",
        "store_type": row.store_type or "grocery",
        "city": row.city,
    }


def serialize_settings(row: Setting) -> dict:
    return {
        "red_days": row.red_days,
        "yellow_days": row.yellow_days,
        "business_name": row.business_name or "FreshKeep Store",
        "store_type": row.store_type or "grocery",
        "city": row.city,
        "updated_at": iso(row.updated_at),
    }


def serialize_ngo(
    ngo: Ngo,
    *,
    distance_km: float | None = None,
    account: dict | None = None,
) -> dict:
    return {
        "id": ngo.id,
        "name": ngo.name,
        "contact_person": ngo.contact_person,
        "phone": ngo.phone,
        "email": ngo.email,
        "address_line": ngo.address_line,
        "area": ngo.area,
        "city": ngo.city,
        "district": ngo.district,
        "state": ngo.state,
        "pincode": ngo.pincode,
        "latitude": float(ngo.latitude) if ngo.latitude is not None else None,
        "longitude": float(ngo.longitude) if ngo.longitude is not None else None,
        "accepted_food_types": ngo.food_types_list,
        "pickup_hours": ngo.pickup_hours,
        "notes": ngo.notes,
        "is_active": ngo.is_active,
        "accepting_donations": ngo.accepting_donations,
        "is_verified": ngo.is_verified,
        "distance_km": round(distance_km, 2) if distance_km is not None else None,
        "account": account,
        "created_at": iso(ngo.created_at),
        "updated_at": iso(ngo.updated_at),
    }


def serialize_donation_event(event: DonationEvent) -> dict:
    return {
        "id": event.id,
        "action": event.action,
        "actor_name": event.actor_name,
        "note": event.note,
        "created_at": iso(event.created_at),
    }


def serialize_donation(donation: Donation) -> dict:
    ngo = donation.ngo
    return {
        "id": donation.id,
        "code": f"D-{donation.id:04d}",
        "source": donation.source,
        "status": donation.status,
        "batch_id": donation.batch_id,
        "batch_code": f"B-{donation.batch_id:04d}" if donation.batch_id is not None else None,
        "food_name": donation.food_name,
        "brand": donation.brand,
        "food_type": donation.food_type,
        "quantity": donation.quantity,
        "unit": donation.unit,
        "best_before_at": iso(donation.best_before_at),
        "pickup_window_start": iso(donation.pickup_window_start),
        "pickup_window_end": iso(donation.pickup_window_end),
        "pickup_address": donation.pickup_address,
        "contact_name": donation.contact_name,
        "contact_phone": donation.contact_phone,
        "notes": donation.notes,
        "safety_confirmed": donation.safety_confirmed,
        "estimated_value": float(donation.estimated_value) if donation.estimated_value is not None else None,
        "decline_reason": donation.decline_reason,
        "ngo": {
            "id": ngo.id,
            "name": ngo.name,
            "contact_person": ngo.contact_person,
            "phone": ngo.phone,
            "email": ngo.email,
            "address_line": ngo.address_line,
            "area": ngo.area,
            "city": ngo.city,
            "pincode": ngo.pincode,
            "latitude": float(ngo.latitude) if ngo.latitude is not None else None,
            "longitude": float(ngo.longitude) if ngo.longitude is not None else None,
            "is_active": ngo.is_active,
            "is_verified": ngo.is_verified,
        },
        "pickup_at": iso(donation.pickup_at),
        "scheduled_at": iso(donation.scheduled_at),
        "scheduled_by_name": donation.scheduled_by_user.full_name if donation.scheduled_by_user else None,
        "completed_at": iso(donation.completed_at),
        "completed_by_name": donation.completed_by_user.full_name if donation.completed_by_user else None,
        "declined_at": iso(donation.declined_at),
        "declined_by_name": donation.declined_by_user.full_name if donation.declined_by_user else None,
        "cancelled_at": iso(donation.cancelled_at),
        "cancelled_by_name": donation.cancelled_by_user.full_name if donation.cancelled_by_user else None,
        "created_by_name": donation.creator.full_name if donation.creator else None,
        "created_at": iso(donation.created_at),
        "updated_at": iso(donation.updated_at),
        "events": [serialize_donation_event(event) for event in donation.events],
    }
