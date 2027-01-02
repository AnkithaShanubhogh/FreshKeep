from datetime import date, datetime, timezone
from decimal import Decimal

import pytest

from app.domain import (
    batch_donation_block_reason,
    classify_days,
    compute_batch_state,
    compute_return_deadline,
    current_month_key,
    desired_alerts_for_batch,
    end_of_day_utc,
    expected_refund,
    haversine_km,
    month_bounds_utc,
    money,
    worst_status,
)

TODAY = date(2026, 12, 25)


def test_after_expiry_deadline_adds_window():
    assert compute_return_deadline(date(2027, 1, 10), "AFTER_EXPIRY", 15) == date(2027, 1, 25)
    assert compute_return_deadline(date(2027, 1, 10), "AFTER_EXPIRY", 0) == date(2027, 1, 10)


def test_before_expiry_deadline_subtracts_window_across_month():
    assert compute_return_deadline(date(2027, 1, 10), "BEFORE_EXPIRY", 15) == date(2026, 12, 26)
    assert compute_return_deadline(date(2027, 1, 10), "BEFORE_EXPIRY", 20) == date(2026, 12, 21)


def test_expected_refund_rounds_half_up_to_paise():
    assert expected_refund(3, Decimal("100"), Decimal("60")) == Decimal("180.00")
    assert expected_refund(1, Decimal("10.01"), Decimal("50")) == Decimal("5.01")
    assert expected_refund(3, Decimal("33.33"), Decimal("33.33")) == Decimal("33.33")
    assert expected_refund(7, Decimal("99.95"), Decimal("12.5")) == Decimal("87.46")
    assert money("2.005") == Decimal("2.01")


@pytest.mark.parametrize(
    ("days", "red", "yellow", "expected"),
    [
        (-5, 3, 7, "red"),
        (0, 3, 7, "red"),
        (3, 3, 7, "red"),
        (4, 3, 7, "yellow"),
        (7, 3, 7, "yellow"),
        (8, 3, 7, "green"),
        (2, 2, 5, "red"),
        (3, 2, 5, "yellow"),
        (5, 2, 5, "yellow"),
        (6, 2, 5, "green"),
    ],
)
def test_classify_days_inclusive_bands(days, red, yellow, expected):
    assert classify_days(days, red, yellow) == expected


def test_worst_status_order():
    assert worst_status(["green", "yellow"]) == "yellow"
    assert worst_status(["yellow", "red", "green"]) == "red"
    assert worst_status([]) == "green"


def test_batch_state_expiry_and_return_windows():
    # AFTER_EXPIRY supplier, 2 days to expiry, window 15 => return 17 days away; expiry governs (red).
    state = compute_batch_state(
        expiry_date=date(2026, 12, 27),
        return_deadline=date(2027, 1, 11),
        quantity_remaining=12,
        cost_price=Decimal("240"),
        refund_percentage=Decimal("50"),
        red_days=3,
        yellow_days=7,
        today=TODAY,
    )
    assert state.status == "red"
    assert state.expiry_state == "red"
    assert state.return_state == "open"
    assert state.return_urgency == "green"
    assert state.is_returnable is True
    assert state.expected_refund_remaining == Decimal("1440.00")


def test_batch_state_return_deadline_can_make_batch_red_while_expiry_is_green():
    # BEFORE_EXPIRY supplier, expiry 22 days away, window 20 => return deadline in 2 days.
    state = compute_batch_state(
        expiry_date=date(2027, 1, 16),
        return_deadline=date(2026, 12, 27),
        quantity_remaining=15,
        cost_price=Decimal("95"),
        refund_percentage=Decimal("60"),
        red_days=3,
        yellow_days=7,
        today=TODAY,
    )
    assert state.expiry_state == "green"
    assert state.return_urgency == "red"
    assert state.status == "red"
    assert state.is_returnable is True


def test_batch_state_closed_return_window_does_not_stay_red():
    state = compute_batch_state(
        expiry_date=date(2027, 2, 20),
        return_deadline=date(2026, 12, 20),
        quantity_remaining=10,
        cost_price=Decimal("100"),
        refund_percentage=Decimal("50"),
        red_days=3,
        yellow_days=7,
        today=TODAY,
    )
    assert state.return_state == "closed"
    assert state.return_urgency is None
    assert state.is_returnable is False
    assert state.status == "green"


def test_batch_state_expired_with_open_after_expiry_window_is_red_and_returnable():
    state = compute_batch_state(
        expiry_date=date(2026, 12, 24),
        return_deadline=date(2027, 1, 3),
        quantity_remaining=8,
        cost_price=Decimal("30"),
        refund_percentage=Decimal("50"),
        red_days=3,
        yellow_days=7,
        today=TODAY,
    )
    assert state.expiry_state == "expired"
    assert state.status == "red"
    assert state.is_returnable is True


def test_batch_state_closed_when_no_stock():
    state = compute_batch_state(
        expiry_date=date(2026, 12, 26),
        return_deadline=date(2027, 1, 5),
        quantity_remaining=0,
        cost_price=Decimal("30"),
        refund_percentage=Decimal("50"),
        red_days=3,
        yellow_days=7,
        today=TODAY,
    )
    assert state.status == "closed"
    assert state.is_returnable is False
    assert state.expected_refund_remaining == Decimal("0.00")


def test_threshold_changes_apply_to_same_batch():
    kwargs = dict(
        expiry_date=date(2027, 1, 1),  # 7 days away
        return_deadline=date(2027, 2, 1),
        quantity_remaining=5,
        cost_price=Decimal("10"),
        refund_percentage=Decimal("50"),
        today=TODAY,
    )
    assert compute_batch_state(**kwargs, red_days=3, yellow_days=7).status == "yellow"
    assert compute_batch_state(**kwargs, red_days=7, yellow_days=10).status == "red"
    assert compute_batch_state(**kwargs, red_days=1, yellow_days=5).status == "green"


def test_desired_alerts_thresholds_and_closed_windows():
    # Expiry in 5 days (yellow), return deadline in 2 days (red): one of each.
    alerts = desired_alerts_for_batch(
        quantity_remaining=5,
        expiry_date=date(2026, 12, 30),
        return_deadline=date(2026, 12, 27),
        red_days=3,
        yellow_days=7,
        today=TODAY,
    )
    assert ("expiry", "yellow", date(2026, 12, 30)) in alerts
    assert ("return_deadline", "red", date(2026, 12, 27)) in alerts
    assert len(alerts) == 2

    # Return window already closed: only expiry alert if within range.
    closed = desired_alerts_for_batch(
        quantity_remaining=5,
        expiry_date=date(2027, 1, 25),
        return_deadline=date(2026, 12, 20),
        red_days=3,
        yellow_days=7,
        today=TODAY,
    )
    assert closed == []

    # Expired stock remains a red expiry alert until resolved.
    expired = desired_alerts_for_batch(
        quantity_remaining=2,
        expiry_date=date(2026, 12, 20),
        return_deadline=date(2027, 1, 10),
        red_days=3,
        yellow_days=7,
        today=TODAY,
    )
    assert ("expiry", "red", date(2026, 12, 20)) in expired

    # No stock => no alerts.
    assert (
        desired_alerts_for_batch(
            quantity_remaining=0,
            expiry_date=TODAY,
            return_deadline=TODAY,
            red_days=3,
            yellow_days=7,
            today=TODAY,
        )
        == []
    )


def test_month_bounds_use_ist_midnight_in_utc():
    start, end, start_date, end_date = month_bounds_utc("2026-12", "Asia/Kolkata")
    assert start == datetime(2026, 11, 30, 18, 30, tzinfo=timezone.utc)
    assert end == datetime(2026, 12, 31, 18, 30, tzinfo=timezone.utc)
    assert start_date == date(2026, 12, 1)
    assert end_date == date(2027, 1, 1)

    # December -> next January (year rollover)
    start, end, _, _ = month_bounds_utc("2026-12", "Asia/Kolkata")
    assert end == datetime(2026, 12, 31, 18, 30, tzinfo=timezone.utc)


def test_invalid_month_and_current_month_key():
    with pytest.raises(ValueError):
        month_bounds_utc("2026-13")
    with pytest.raises(ValueError):
        month_bounds_utc("Dec-2026")
    assert current_month_key(date(2026, 2, 5)) == "2026-02"


def test_haversine_distance_between_dakshina_kannada_towns():
    assert haversine_km(13.3409, 74.7421, 13.3409, 74.7421) == 0.0
    udupi_manipal = haversine_km(13.3409, 74.7421, 13.3525, 74.7856)
    assert 4.0 < udupi_manipal < 5.5
    assert haversine_km(13.3525, 74.7856, 13.3409, 74.7421) == pytest.approx(udupi_manipal, abs=1e-9)
    udupi_mangaluru = haversine_km(13.3409, 74.7421, 12.9141, 74.8560)
    assert 45 < udupi_mangaluru < 65


def test_batch_donation_eligibility_rules():
    today = date(2027, 1, 10)
    eligible = dict(is_food=True, quantity_remaining=4, expiry_date=date(2027, 1, 14), yellow_days=7, today=today)
    assert batch_donation_block_reason(**eligible) is None
    # Exactly on the yellow boundary and expiring today are still safe to donate.
    assert batch_donation_block_reason(**{**eligible, "expiry_date": date(2027, 1, 17)}) is None
    assert batch_donation_block_reason(**{**eligible, "expiry_date": today}) is None
    assert batch_donation_block_reason(**{**eligible, "is_food": False}) == "NOT_FOOD"
    assert batch_donation_block_reason(**{**eligible, "quantity_remaining": 0}) == "NO_STOCK"
    assert batch_donation_block_reason(**{**eligible, "expiry_date": date(2027, 1, 9)}) == "EXPIRED_BATCH"
    assert batch_donation_block_reason(**{**eligible, "expiry_date": date(2027, 1, 18)}) == "NOT_EXPIRING_SOON"


def test_end_of_day_utc_uses_local_timezone():
    # 23:59:59 Asia/Kolkata is 18:29:59 UTC.
    assert end_of_day_utc(date(2027, 1, 10)) == datetime(2027, 1, 10, 18, 29, 59, tzinfo=timezone.utc)
