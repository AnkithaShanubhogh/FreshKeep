"""Pure business rules for expiry, returns, colour status and alert scheduling."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Iterable
from zoneinfo import ZoneInfo

from .config import get_settings

MONEY_QUANT = Decimal("0.01")
PCT_QUANT = Decimal("0.01")
STATUS_RANK = {"green": 0, "yellow": 1, "red": 2}
FOOD_TYPES = ("packaged", "cooked", "bakery", "produce", "dairy", "other")
DONATION_UNITS = ("units", "packs", "meals", "kg")
DONATION_STATUSES = ("requested", "scheduled", "completed", "declined", "cancelled")
EARTH_RADIUS_KM = 6371.0088


def to_decimal(value: Decimal | int | float | str) -> Decimal:
    if isinstance(value, Decimal):
        return value
    return Decimal(str(value))


def money(value: Decimal | int | float | str) -> Decimal:
    return to_decimal(value).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def percent(value: Decimal | int | float | str) -> Decimal:
    return to_decimal(value).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)


def local_zone() -> ZoneInfo:
    return ZoneInfo(get_settings().timezone)


def local_today() -> date:
    return datetime.now(local_zone()).date()


def local_now() -> datetime:
    return datetime.now(local_zone())


def compute_return_deadline(expiry_date: date, rule: str, window_days: int) -> date:
    if rule == "AFTER_EXPIRY":
        return expiry_date + timedelta(days=window_days)
    if rule == "BEFORE_EXPIRY":
        return expiry_date - timedelta(days=window_days)
    raise ValueError(f"Unknown return rule: {rule}")


def expected_refund(quantity: int, cost_price: Decimal | float, refund_percentage: Decimal | float) -> Decimal:
    raw = to_decimal(quantity) * to_decimal(cost_price) * to_decimal(refund_percentage) / Decimal("100")
    return money(raw)


def classify_days(days: int, red_days: int, yellow_days: int) -> str:
    """Inclusive bands. Zero days is red; negative (overdue) is red."""
    if days <= red_days:
        return "red"
    if days <= yellow_days:
        return "yellow"
    return "green"


def worst_status(statuses: Iterable[str]) -> str:
    worst = "green"
    for status in statuses:
        if STATUS_RANK[status] > STATUS_RANK[worst]:
            worst = status
    return worst


@dataclass(frozen=True)
class BatchState:
    days_to_expiry: int
    days_to_return: int
    expiry_state: str  # expired | red | yellow | green
    return_state: str  # open | closed
    return_urgency: str | None  # red | yellow | green | None
    status: str  # red | yellow | green | closed
    is_returnable: bool
    expected_refund_remaining: Decimal


def compute_batch_state(
    *,
    expiry_date: date,
    return_deadline: date,
    quantity_remaining: int,
    cost_price: Decimal | float,
    refund_percentage: Decimal | float,
    red_days: int,
    yellow_days: int,
    today: date,
) -> BatchState:
    days_to_expiry = (expiry_date - today).days
    days_to_return = (return_deadline - today).days
    expiry_urgency = classify_days(days_to_expiry, red_days, yellow_days)
    expiry_state = "expired" if days_to_expiry < 0 else expiry_urgency

    return_open = days_to_return >= 0
    return_urgency = classify_days(days_to_return, red_days, yellow_days) if return_open else None

    if quantity_remaining <= 0:
        status = "closed"
    else:
        statuses = [expiry_urgency]
        if return_urgency:
            statuses.append(return_urgency)
        status = worst_status(statuses)

    return BatchState(
        days_to_expiry=days_to_expiry,
        days_to_return=days_to_return,
        expiry_state=expiry_state,
        return_state="open" if return_open else "closed",
        return_urgency=return_urgency,
        status=status,
        is_returnable=quantity_remaining > 0 and return_open,
        expected_refund_remaining=expected_refund(quantity_remaining, cost_price, refund_percentage),
    )


def desired_alerts_for_batch(
    *,
    quantity_remaining: int,
    expiry_date: date,
    return_deadline: date,
    red_days: int,
    yellow_days: int,
    today: date,
) -> list[tuple[str, str, date]]:
    """Return (type, severity, due_date) alerts currently applicable to a batch."""
    if quantity_remaining <= 0:
        return []
    alerts: list[tuple[str, str, date]] = []

    days_to_expiry = (expiry_date - today).days
    if days_to_expiry <= yellow_days:
        severity = "red" if days_to_expiry <= red_days else "yellow"
        alerts.append(("expiry", severity, expiry_date))

    days_to_return = (return_deadline - today).days
    if 0 <= days_to_return <= yellow_days:
        severity = "red" if days_to_return <= red_days else "yellow"
        alerts.append(("return_deadline", severity, return_deadline))

    return alerts


def parse_month(month: str) -> tuple[date, date]:
    """Parse YYYY-MM and return the first day and first day of the next month."""
    try:
        year_s, month_s = month.split("-")
        year, month_num = int(year_s), int(month_s)
        start = date(year, month_num, 1)
    except (ValueError, AttributeError) as exc:
        raise ValueError("Month must be in YYYY-MM format") from exc
    if not 1 <= month_num <= 12:
        raise ValueError("Month must be in YYYY-MM format")
    if month_num == 12:
        end = date(year + 1, 1, 1)
    else:
        end = date(year, month_num + 1, 1)
    return start, end


def month_bounds_utc(month: str, tz_name: str | None = None) -> tuple[datetime, datetime, date, date]:
    """Convert a local calendar month into a [start, end) UTC timestamp range."""
    start_date, end_date = parse_month(month)
    tz = ZoneInfo(tz_name or get_settings().timezone)
    start_local = datetime.combine(start_date, time.min, tzinfo=tz)
    end_local = datetime.combine(end_date, time.min, tzinfo=tz)
    return start_local.astimezone(timezone.utc), end_local.astimezone(timezone.utc), start_date, end_date


def current_month_key(today: date | None = None) -> str:
    day = today or local_today()
    return f"{day.year:04d}-{day.month:02d}"


def end_of_day_utc(value: date) -> datetime:
    """Last safe moment of a local calendar day (used as best-before for batch donations)."""
    return datetime.combine(value, time(23, 59, 59), tzinfo=local_zone()).astimezone(timezone.utc)


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance between two WGS84 coordinates in kilometres."""
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return 2 * EARTH_RADIUS_KM * math.asin(min(1.0, math.sqrt(a)))


def batch_donation_block_reason(
    *,
    is_food: bool,
    quantity_remaining: int,
    expiry_date: date,
    yellow_days: int,
    today: date,
) -> str | None:
    """Return an error code when a batch cannot be donated, or None when it is eligible.

    Only safe, not-yet-expired food that expires within the shop's yellow window may be donated.
    """
    if not is_food:
        return "NOT_FOOD"
    if quantity_remaining <= 0:
        return "NO_STOCK"
    days_to_expiry = (expiry_date - today).days
    if days_to_expiry < 0:
        return "EXPIRED_BATCH"
    if days_to_expiry > yellow_days:
        return "NOT_EXPIRING_SOON"
    return None
