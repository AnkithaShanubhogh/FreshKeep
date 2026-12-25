from datetime import timedelta
from decimal import Decimal

from app.domain import current_month_key, local_today
from app.routers import products as products_router
from tests.conftest import auth_headers, login

TODAY = local_today()
MONTH = current_month_key(TODAY)


def iso(offset_days: int) -> str:
    return (TODAY + timedelta(days=offset_days)).isoformat()


def make_supplier(client, headers, **overrides) -> dict:
    payload = {
        "name": "Test Supplier",
        "phone": "9876543210",
        "return_rule": "AFTER_EXPIRY",
        "return_window_days": 10,
        "refund_percentage": 50.0,
    }
    payload.update(overrides)
    response = client.post("/suppliers", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def make_batch(
    client,
    headers,
    supplier_id: int,
    *,
    name: str = "Test Product",
    brand: str | None = "TestBrand",
    barcode: str | None = None,
    quantity: int = 10,
    cost_price: float = 100.0,
    expiry_offset: int = 10,
    product_id: int | None = None,
) -> dict:
    payload = {
        "product": {
            "id": product_id,
            "barcode": barcode,
            "name": name,
            "brand": brand,
            "category": "Test",
            "image_url": None,
        },
        "supplier_id": supplier_id,
        "quantity": quantity,
        "cost_price": cost_price,
        "expiry_date": iso(expiry_offset),
    }
    response = client.post("/batches", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def test_auth_roles_and_account_guards(client):
    assert client.get("/batches").status_code == 401
    assert client.post("/auth/login", json={"username": "owner", "password": "wrong"}).status_code == 401
    bad = client.post("/auth/login", json={"username": "owner", "password": "wrong"}).json()
    assert bad["code"] == "INVALID_CREDENTIALS"

    owner = login(client, "owner", "Owner@1234")
    staff = login(client, "staff", "Staff@1234")
    assert owner["user"]["role"] == "owner"
    assert staff["user"]["role"] == "staff"
    owner_h = {"Authorization": f"Bearer {owner['access_token']}"}
    staff_h = {"Authorization": f"Bearer {staff['access_token']}"}

    assert client.get("/auth/me", headers=staff_h).json()["user"]["username"] == "staff"
    assert client.get("/suppliers", headers=staff_h).status_code == 200

    # Staff cannot manage suppliers, users, settings, alert checks or view reports.
    forbidden_calls = [
        client.post(
            "/suppliers",
            json={"name": "Nope", "return_rule": "AFTER_EXPIRY", "return_window_days": 5, "refund_percentage": 50},
            headers=staff_h,
        ),
        client.get("/users", headers=staff_h),
        client.get("/reports/monthly", headers=staff_h),
        client.post("/alerts/run-check", headers=staff_h),
        client.patch("/settings", json={"red_days": 2, "yellow_days": 6}, headers=staff_h),
    ]
    for response in forbidden_calls:
        assert response.status_code == 403, response.text
        assert response.json()["code"] == "FORBIDDEN"

    assert client.get("/reports/monthly", headers=owner_h).status_code == 200

    # The last active owner cannot be deactivated or demoted.
    owner_id = owner["user"]["id"]
    last_owner = client.patch(f"/users/{owner_id}", json={"is_active": False}, headers=owner_h)
    assert last_owner.status_code == 409 and last_owner.json()["code"] == "LAST_OWNER"
    demote = client.patch(f"/users/{owner_id}", json={"role": "staff"}, headers=owner_h)
    assert demote.status_code == 409 and demote.json()["code"] == "LAST_OWNER"

    # Owner can create an account, reset its password, and disabling it invalidates existing tokens.
    created = client.post(
        "/users",
        json={"username": "Cashier.One", "full_name": "Cashier One", "role": "staff", "password": "FirstPass@1"},
        headers=owner_h,
    )
    assert created.status_code == 201, created.text
    new_user = created.json()
    assert new_user["username"] == "cashier.one"
    duplicate = client.post(
        "/users",
        json={"username": "cashier.one", "full_name": "Duplicate", "role": "staff", "password": "FirstPass@1"},
        headers=owner_h,
    )
    assert duplicate.status_code == 409 and duplicate.json()["code"] == "USERNAME_EXISTS"

    cashier_token = login(client, "cashier.one", "FirstPass@1")["access_token"]
    cashier_h = {"Authorization": f"Bearer {cashier_token}"}
    reset = client.patch(f"/users/{new_user['id']}", json={"new_password": "SecondPass@2"}, headers=owner_h)
    assert reset.status_code == 200
    assert client.post("/auth/login", json={"username": "cashier.one", "password": "FirstPass@1"}).status_code == 401
    assert client.post("/auth/login", json={"username": "cashier.one", "password": "SecondPass@2"}).status_code == 200

    deactivated = client.patch(f"/users/{new_user['id']}", json={"is_active": False}, headers=owner_h)
    assert deactivated.status_code == 200
    assert client.get("/auth/me", headers=cashier_h).status_code == 401
    disabled_login = client.post("/auth/login", json={"username": "cashier.one", "password": "SecondPass@2"})
    assert disabled_login.status_code == 403 and disabled_login.json()["code"] == "ACCOUNT_DISABLED"

    # Change own password.
    wrong = client.post(
        "/auth/change-password",
        json={"current_password": "nope", "new_password": "StaffNew@123"},
        headers=staff_h,
    )
    assert wrong.status_code == 400 and wrong.json()["code"] == "WRONG_PASSWORD"
    changed = client.post(
        "/auth/change-password",
        json={"current_password": "Staff@1234", "new_password": "StaffNew@123"},
        headers=staff_h,
    )
    assert changed.status_code == 200
    assert client.post("/auth/login", json={"username": "staff", "password": "Staff@1234"}).status_code == 401
    assert client.post("/auth/login", json={"username": "staff", "password": "StaffNew@123"}).status_code == 200


def test_suppliers_batches_snapshots_and_fefo(client, owner_headers, staff_headers):
    supplier = make_supplier(client, owner_headers, name="Alpha Distributors", return_window_days=10, refund_percentage=50)
    duplicate = client.post(
        "/suppliers",
        json={"name": "alpha distributors", "return_rule": "AFTER_EXPIRY", "return_window_days": 5, "refund_percentage": 40},
        headers=owner_headers,
    )
    assert duplicate.status_code == 409 and duplicate.json()["code"] == "SUPPLIER_NAME_EXISTS"

    batch_a = make_batch(
        client, owner_headers, supplier["id"], name="Product A", barcode="1111111111111",
        quantity=10, cost_price=100.25, expiry_offset=5,
    )
    batch_b = make_batch(
        client, owner_headers, supplier["id"], name="Product B", barcode="2222222222222",
        quantity=4, cost_price=50, expiry_offset=2,
    )
    batch_c = make_batch(
        client, staff_headers, supplier["id"], name="Product C", brand=None,
        quantity=7, cost_price=80, expiry_offset=30,
    )

    # Snapshot deadline, refund percentage and expected refund.
    assert batch_a["return_rule"] == "AFTER_EXPIRY"
    assert batch_a["return_deadline"] == iso(15)
    assert batch_a["refund_percentage"] == 50.0
    assert batch_a["cost_price"] == 100.25
    assert batch_a["expected_refund_remaining"] == 501.25
    assert batch_a["days_to_expiry"] == 5
    assert batch_a["status"] == "yellow"
    assert batch_b["status"] == "red"
    assert batch_c["status"] == "green"
    assert batch_c["code"] == "B-0003"

    # FEFO default ordering and filters.
    listed = client.get("/batches", headers=staff_headers).json()
    assert [b["id"] for b in listed] == [batch_b["id"], batch_a["id"], batch_c["id"]]
    red = client.get("/batches?status=red", headers=owner_headers).json()
    assert [b["id"] for b in red] == [batch_b["id"]]
    searched = client.get("/batches?q=product+a", headers=owner_headers).json()
    assert [b["id"] for b in searched] == [batch_a["id"]]
    by_supplier = client.get(f"/batches?supplier_id={supplier['id']}", headers=owner_headers).json()
    assert len(by_supplier) == 3

    # Changing the supplier affects only future batches.
    updated = client.patch(
        f"/suppliers/{supplier['id']}",
        json={"return_window_days": 20, "refund_percentage": 60},
        headers=owner_headers,
    )
    assert updated.status_code == 200
    old_batch = client.get(f"/batches/{batch_a['id']}", headers=owner_headers).json()
    assert old_batch["return_deadline"] == iso(15)
    assert old_batch["refund_percentage"] == 50.0

    new_batch = make_batch(
        client, owner_headers, supplier["id"], name="Product D", barcode="4444444444444",
        quantity=2, cost_price=99.99, expiry_offset=5,
    )
    assert new_batch["return_deadline"] == iso(25)
    assert new_batch["refund_percentage"] == 60.0
    assert new_batch["expected_refund_remaining"] == round(2 * 99.99 * 0.6, 2)

    # Same barcode reuses/updates the product instead of creating duplicates.
    reuse = make_batch(
        client, owner_headers, supplier["id"], name="Product A Renamed", barcode="1111111111111",
        quantity=3, cost_price=10, expiry_offset=12,
    )
    assert reuse["product"]["id"] == batch_a["product"]["id"]
    assert reuse["product"]["name"] == "Product A Renamed"

    # Inactive suppliers cannot receive new batches and are hidden from staff.
    client.patch(f"/suppliers/{supplier['id']}", json={"is_active": False}, headers=owner_headers)
    inactive_attempt = client.post(
        "/batches",
        json={
            "product": {"name": "Nope", "brand": None, "category": None, "image_url": None, "barcode": None},
            "supplier_id": supplier["id"],
            "quantity": 1,
            "cost_price": 10,
            "expiry_date": iso(10),
        },
        headers=owner_headers,
    )
    assert inactive_attempt.status_code == 409 and inactive_attempt.json()["code"] == "SUPPLIER_INACTIVE"
    assert client.get("/suppliers", headers=staff_headers).json() == []
    assert len(client.get("/suppliers?include_inactive=true", headers=owner_headers).json()) == 1
    assert client.get("/suppliers?include_inactive=true", headers=staff_headers).json() == []


def test_return_lifecycle_reservations_refunds_and_monthly_report(client, owner_headers, staff_headers):
    supplier = make_supplier(
        client, owner_headers, name="Before Expiry Co", return_rule="BEFORE_EXPIRY",
        return_window_days=20, refund_percentage=60,
    )
    batch = make_batch(
        client, owner_headers, supplier["id"], name="Toothpaste", barcode="3333333333333",
        quantity=10, cost_price=100, expiry_offset=22,
    )
    # Expiry is 22 days away, but the return deadline is only 2 days away.
    assert batch["expiry_state"] == "green"
    assert batch["return_deadline"] == iso(2)
    assert batch["days_to_return"] == 2
    assert batch["status"] == "red"
    assert batch["is_returnable"] is True
    assert batch["expected_refund_remaining"] == 600.0
    bid = batch["id"]

    # Draft reserves stock immediately.
    first = client.post(
        "/returns", json={"supplier_id": supplier["id"], "items": [{"batch_id": bid, "quantity": 4}]},
        headers=staff_headers,
    )
    assert first.status_code == 201, first.text
    first_ret = first.json()
    assert first_ret["status"] == "draft"
    assert first_ret["expected_refund"] == 240.0
    assert first_ret["total_units"] == 4
    assert first_ret["items"][0]["unit_cost"] == 100.0
    assert first_ret["items"][0]["expected_refund"] == 240.0
    after_reserve = client.get(f"/batches/{bid}", headers=owner_headers).json()
    assert after_reserve["quantity_remaining"] == 6
    assert after_reserve["expected_refund_remaining"] == 360.0

    too_many = client.post(
        "/returns", json={"supplier_id": supplier["id"], "items": [{"batch_id": bid, "quantity": 7}]},
        headers=staff_headers,
    )
    assert too_many.status_code == 409 and too_many.json()["code"] == "INSUFFICIENT_QUANTITY"
    duplicate_line = client.post(
        "/returns",
        json={"supplier_id": supplier["id"], "items": [{"batch_id": bid, "quantity": 1}, {"batch_id": bid, "quantity": 1}]},
        headers=staff_headers,
    )
    assert duplicate_line.status_code == 422

    cancelled = client.patch(f"/returns/{first_ret['id']}", json={"action": "cancel"}, headers=staff_headers)
    assert cancelled.status_code == 200 and cancelled.json()["status"] == "cancelled"
    assert client.get(f"/batches/{bid}", headers=owner_headers).json()["quantity_remaining"] == 10
    cancel_again = client.patch(f"/returns/{first_ret['id']}", json={"action": "cancel"}, headers=staff_headers)
    assert cancel_again.status_code == 409 and cancel_again.json()["code"] == "INVALID_RETURN_STATE"

    second = client.post(
        "/returns", json={"supplier_id": supplier["id"], "items": [{"batch_id": bid, "quantity": 5}], "notes": "Pickup lot"},
        headers=staff_headers,
    ).json()
    assert second["expected_refund"] == 300.0
    sent = client.patch(f"/returns/{second['id']}", json={"action": "send"}, headers=staff_headers)
    assert sent.status_code == 200 and sent.json()["status"] == "sent"
    assert sent.json()["sent_by_name"] == "Counter Staff"
    send_again = client.patch(f"/returns/{second['id']}", json={"action": "send"}, headers=staff_headers)
    assert send_again.status_code == 409 and send_again.json()["code"] == "INVALID_RETURN_STATE"

    # Staff cannot record refunds; owner must enter the actual amount.
    staff_refund = client.patch(
        f"/returns/{second['id']}", json={"action": "refund", "actual_refund_amount": 300}, headers=staff_headers
    )
    assert staff_refund.status_code == 403 and staff_refund.json()["code"] == "FORBIDDEN"
    no_amount = client.patch(f"/returns/{second['id']}", json={"action": "refund"}, headers=owner_headers)
    assert no_amount.status_code == 422 and no_amount.json()["code"] == "ACTUAL_AMOUNT_REQUIRED"
    refunded = client.patch(
        f"/returns/{second['id']}", json={"action": "refund", "actual_refund_amount": 290.555, "notes": "Short paid"},
        headers=owner_headers,
    )
    assert refunded.status_code == 200, refunded.text
    refunded_ret = refunded.json()
    assert refunded_ret["status"] == "refunded"
    assert refunded_ret["actual_refund_amount"] == 290.56
    assert refunded_ret["refunded_by_name"] == "Shop Owner"
    refund_again = client.patch(
        f"/returns/{second['id']}", json={"action": "refund", "actual_refund_amount": 300}, headers=owner_headers
    )
    assert refund_again.status_code == 409 and refund_again.json()["code"] == "INVALID_RETURN_STATE"

    # Report before waste.
    report = client.get(f"/reports/monthly?month={MONTH}", headers=owner_headers).json()
    assert report["recovered"] == 290.56
    assert report["expected_refunded"] == 300.0
    assert report["variance"] == -9.44
    assert report["lost"] == 0.0
    assert report["net"] == 290.56
    assert report["refunded_count"] == 1
    assert len(report["refunded_returns"]) == 1

    # Waste on the same batch, then the report includes the loss.
    waste = client.post(
        "/waste", json={"batch_id": bid, "waste_type": "damaged", "quantity": 2, "note": "Crushed tubes"},
        headers=staff_headers,
    )
    assert waste.status_code == 201, waste.text
    assert waste.json()["loss_amount"] == 200.0
    assert client.get(f"/batches/{bid}", headers=owner_headers).json()["quantity_remaining"] == 3

    report = client.get(f"/reports/monthly?month={MONTH}", headers=owner_headers).json()
    assert report["recovered"] == 290.56
    assert report["lost"] == 200.0
    assert report["net"] == 90.56
    assert report["waste_by_type"] == {"expired": 0.0, "damaged": 200.0, "surplus": 0.0}
    assert report["waste_logs"][0]["product_name"] == "Toothpaste"
    assert client.get("/reports/monthly?month=2020-01", headers=owner_headers).json()["recovered"] == 0.0
    assert client.get("/reports/monthly?month=bad", headers=owner_headers).status_code == 422

    # A batch whose return deadline already passed cannot be returned.
    stale_supplier = make_supplier(
        client, owner_headers, name="Stale Supplier", return_rule="BEFORE_EXPIRY", return_window_days=5,
    )
    stale_batch = make_batch(client, owner_headers, stale_supplier["id"], name="Stale Item", expiry_offset=3)
    assert stale_batch["return_state"] == "closed"
    assert stale_batch["is_returnable"] is False
    stale_return = client.post(
        "/returns", json={"supplier_id": stale_supplier["id"], "items": [{"batch_id": stale_batch["id"], "quantity": 1}]},
        headers=owner_headers,
    )
    assert stale_return.status_code == 409 and stale_return.json()["code"] == "BATCH_NOT_RETURNABLE"

    # A return cannot mix batches from different suppliers.
    other_supplier = make_supplier(client, owner_headers, name="Other Supplier")
    other_batch = make_batch(client, owner_headers, other_supplier["id"], name="Other Item", expiry_offset=8)
    mismatch = client.post(
        "/returns",
        json={"supplier_id": other_supplier["id"], "items": [{"batch_id": bid, "quantity": 1}]},
        headers=owner_headers,
    )
    assert mismatch.status_code == 409 and mismatch.json()["code"] == "BATCH_SUPPLIER_MISMATCH"
    mixed = client.post(
        "/returns",
        json={
            "supplier_id": other_supplier["id"],
            "items": [{"batch_id": other_batch["id"], "quantity": 1}, {"batch_id": bid, "quantity": 1}],
        },
        headers=owner_headers,
    )
    assert mixed.status_code == 409 and mixed.json()["code"] == "BATCH_SUPPLIER_MISMATCH"

    # Returnable list groups batches by supplier and excludes the closed-deadline batch.
    groups = client.get("/returns/returnable", headers=owner_headers).json()
    returnable_ids = {b["id"] for group in groups for b in group["batches"]}
    assert bid in returnable_ids
    assert other_batch["id"] in returnable_ids
    assert stale_batch["id"] not in returnable_ids
    for group in groups:
        assert group["expected_refund_total"] == sum(b["expected_refund_remaining"] for b in group["batches"])


def test_alerts_escalation_read_state_settings_and_resolution(client, owner_headers, staff_headers):
    supplier = make_supplier(client, owner_headers, name="Alert Supplier", return_window_days=10)
    batch = make_batch(
        client, owner_headers, supplier["id"], name="Alert Product", barcode="5555555555555",
        quantity=3, cost_price=50, expiry_offset=5,
    )
    bid = batch["id"]

    owner_alerts = client.get("/alerts", headers=owner_headers).json()
    assert owner_alerts["unread_count"] == 1
    expiry_alert = owner_alerts["alerts"][0]
    assert expiry_alert["type"] == "expiry"
    assert expiry_alert["severity"] == "yellow"
    assert expiry_alert["days_left"] == 5
    assert expiry_alert["batch_id"] == bid
    assert expiry_alert["product_name"] == "Alert Product"
    # Staff receive their own copy of the alert.
    assert client.get("/alerts", headers=staff_headers).json()["unread_count"] == 1

    marked = client.patch(f"/alerts/{expiry_alert['id']}/read", headers=owner_headers)
    assert marked.status_code == 200 and marked.json()["unread_count"] == 0
    # Staff cannot mark someone else's alert.
    assert client.patch(f"/alerts/{expiry_alert['id']}/read", headers=staff_headers).status_code == 404

    # Running the check again does not duplicate alerts or clear the read state.
    check = client.post("/alerts/run-check", headers=owner_headers)
    assert check.status_code == 200
    assert check.json()["created"] == 0 and check.json()["updated"] == 0 and check.json()["removed"] == 0
    assert client.get("/alerts", headers=owner_headers).json()["unread_count"] == 0

    # Tightening thresholds escalates the alert to red and resets its read state.
    invalid_settings = client.patch("/settings", json={"red_days": 7, "yellow_days": 7}, headers=owner_headers)
    assert invalid_settings.status_code == 422
    updated_settings = client.patch("/settings", json={"red_days": 5, "yellow_days": 10}, headers=owner_headers)
    assert updated_settings.status_code == 200
    assert updated_settings.json()["red_days"] == 5
    owner_alerts = client.get("/alerts", headers=owner_headers).json()
    assert owner_alerts["unread_count"] == 1
    escalated = owner_alerts["alerts"][0]
    assert escalated["severity"] == "red"
    assert escalated["is_read"] is False
    # Staff still have an unread red alert (their old yellow alert was upgraded in place).
    staff_alerts = client.get("/alerts", headers=staff_headers).json()
    assert staff_alerts["unread_count"] == 1
    assert staff_alerts["alerts"][0]["severity"] == "red"
    assert staff_alerts["alerts"][0]["id"] != escalated["id"]

    # Threshold changes can also remove an alert that is no longer inside the alert window.
    relaxed = client.patch("/settings", json={"red_days": 1, "yellow_days": 3}, headers=owner_headers)
    assert relaxed.status_code == 200
    assert client.get("/alerts", headers=owner_headers).json()["alerts"] == []
    assert client.get("/alerts", headers=staff_headers).json()["alerts"] == []
    client.patch("/settings", json={"red_days": 3, "yellow_days": 7}, headers=owner_headers)
    assert client.get("/alerts", headers=owner_headers).json()["unread_count"] == 1

    # Logging waste reduces stock and preserves the alert while stock remains.
    partial = client.post(
        "/waste", json={"batch_id": bid, "waste_type": "expired", "quantity": 1}, headers=staff_headers
    )
    assert partial.status_code == 201 and partial.json()["loss_amount"] == 50.0
    assert len(client.get("/alerts", headers=owner_headers).json()["alerts"]) == 1

    # Clearing the remaining stock removes the alert for every user and closes the batch.
    rest = client.post(
        "/waste", json={"batch_id": bid, "waste_type": "expired", "quantity": 2}, headers=owner_headers
    )
    assert rest.status_code == 201 and rest.json()["loss_amount"] == 100.0
    assert client.get("/alerts", headers=owner_headers).json()["alerts"] == []
    assert client.get("/alerts", headers=staff_headers).json()["alerts"] == []
    over = client.post("/waste", json={"batch_id": bid, "waste_type": "expired", "quantity": 1}, headers=staff_headers)
    assert over.status_code == 409 and over.json()["code"] == "INSUFFICIENT_QUANTITY"
    assert client.get("/batches", headers=owner_headers).json() == []
    closed = client.get("/batches?status=closed&include_closed=true", headers=owner_headers).json()
    assert len(closed) == 1 and closed[0]["status"] == "closed"

    # Return-deadline alerts exist separately from expiry alerts.
    before = make_supplier(
        client, owner_headers, name="Return Alert Supplier", return_rule="BEFORE_EXPIRY", return_window_days=20,
    )
    urgent = make_batch(
        client, owner_headers, before["id"], name="Return Alert Product", barcode="6666666666666",
        quantity=2, cost_price=40, expiry_offset=22,
    )
    alerts = client.get("/alerts", headers=owner_headers).json()["alerts"]
    assert len(alerts) == 1
    assert alerts[0]["type"] == "return_deadline"
    assert alerts[0]["severity"] == "red"
    assert alerts[0]["due_date"] == iso(2)
    # Depleting the batch through a prepared and sent return resolves the alert.
    draft = client.post(
        "/returns",
        json={"supplier_id": before["id"], "items": [{"batch_id": urgent["id"], "quantity": 2}]},
        headers=staff_headers,
    ).json()
    assert client.get("/alerts", headers=owner_headers).json()["alerts"] == []
    client.patch(f"/returns/{draft['id']}", json={"action": "cancel"}, headers=staff_headers)
    assert len(client.get("/alerts", headers=owner_headers).json()["alerts"]) == 1

    # Read-all works for the current user only.
    read_all = client.post("/alerts/read-all", headers=owner_headers)
    assert read_all.status_code == 200 and read_all.json()["unread_count"] == 0
    assert client.get("/alerts", headers=staff_headers).json()["unread_count"] == 1
    assert len(client.get("/alerts?unread_only=true", headers=staff_headers).json()["alerts"]) == 1
    # Waste history contains the two entries made above, newest first.
    logs = client.get(f"/waste?month={MONTH}", headers=staff_headers).json()
    assert len(logs) == 2
    assert all(log["product_name"] == "Alert Product" for log in logs)
    assert sum(log["loss_amount"] for log in logs) == 150.0


def test_barcode_lookup_uses_local_cache_and_falls_back_gracefully(client, owner_headers, staff_headers, monkeypatch):
    assert client.get("/products/lookup/ab", headers=staff_headers).status_code == 422
    supplier = make_supplier(client, owner_headers, name="Barcode Supplier")
    batch = make_batch(
        client, owner_headers, supplier["id"], name="Local Biscuit", barcode="1234567890123", expiry_offset=30,
    )
    local = client.get("/products/lookup/1234567890123", headers=staff_headers)
    assert local.status_code == 200
    assert local.json()["found"] is True and local.json()["source"] == "local"
    assert local.json()["product"]["id"] == batch["product"]["id"]

    calls = []

    class FakeResponse:
        def __init__(self, payload, status_code=200):
            self._payload = payload
            self.status_code = status_code

        def json(self):
            return self._payload

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, url):
            calls.append(url)
            return FakeResponse(
                {
                    "status": 1,
                    "product": {
                        "product_name": "Parle Hide & Seek",
                        "brands": "Parle, Britannia",
                        "categories": "Snacks, Biscuits",
                        "image_front_small_url": "https://images.example.test/seek.jpg",
                    },
                }
            )

    monkeypatch.setattr(products_router.httpx, "AsyncClient", FakeAsyncClient)
    found = client.get("/products/lookup/9999999999999", headers=staff_headers)
    assert found.status_code == 200
    body = found.json()
    assert body["found"] is True and body["source"] == "openfoodfacts"
    assert body["product"]["name"] == "Parle Hide & Seek"
    assert body["product"]["brand"] == "Parle"
    assert body["product"]["category"] == "Snacks"
    assert body["product"]["id"] is None
    assert "9999999999999" in calls[0]

    # Unknown product on Open Food Facts returns a soft "not found" so the form falls back to typing.
    class NotFoundClient(FakeAsyncClient):
        async def get(self, url):
            return FakeResponse({"status": 0})

    monkeypatch.setattr(products_router.httpx, "AsyncClient", NotFoundClient)
    missing = client.get("/products/lookup/8888888888888", headers=staff_headers)
    assert missing.status_code == 200 and missing.json()["found"] is False

    # Network error or timeout also returns a soft "not found", never a 500.
    class FailingClient(FakeAsyncClient):
        async def get(self, url):
            raise products_router.httpx.TimeoutException("timed out")

    monkeypatch.setattr(products_router.httpx, "AsyncClient", FailingClient)
    failed = client.get("/products/lookup/7777777777777", headers=staff_headers)
    assert failed.status_code == 200 and failed.json()["found"] is False
