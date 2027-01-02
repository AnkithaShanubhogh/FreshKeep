from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select

from app.database import SessionLocal
from app.domain import local_today
from app.models import Alert, Batch, Donation, User
from app.routers import ngos as ngos_router
from tests.conftest import login
from tests.test_api import make_supplier


def utc_iso(delta: timedelta) -> str:
    return (datetime.now(timezone.utc) + delta).isoformat()


def make_ngo(client, headers, **overrides) -> dict:
    payload = {
        "name": "Udupi Annapoorna",
        "contact_person": "Sneha Kamath",
        "phone": "9000000001",
        "email": "hello@annapoorna.example",
        "address_line": "Near Kadiyali Bus Stand, Kadiyali",
        "area": "Kadiyali",
        "city": "Udupi",
        "district": "Udupi",
        "state": "Karnataka",
        "pincode": "576101",
        "latitude": 13.3409,
        "longitude": 74.7421,
        "accepted_food_types": ["packaged", "cooked", "bakery", "produce", "dairy"],
        "pickup_hours": "8:00 AM - 8:00 PM",
        "notes": "Demo NGO",
    }
    payload.update(overrides)
    response = client.post("/ngos", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def make_ngo_login(client, owner_headers, ngo_id: int, username="ngo.desk", password="NgoPass@123") -> dict:
    created = client.post(
        f"/ngos/{ngo_id}/account",
        json={"username": username, "full_name": "NGO Desk", "password": password},
        headers=owner_headers,
    )
    assert created.status_code == 201, created.text
    token = login(client, username, password)["access_token"]
    return {"Authorization": f"Bearer {token}"}


def make_batch(
    client,
    headers,
    supplier_id: int,
    *,
    name: str = "Test Product",
    brand: str = "TestBrand",
    quantity: int = 10,
    cost_price: float = 100.0,
    expiry_offset: int = 4,
    is_food: bool = True,
    barcode: str | None = None,
) -> dict:
    payload = {
        "product": {
            "id": None,
            "barcode": barcode,
            "name": name,
            "brand": brand,
            "category": "Test",
            "image_url": None,
            "is_food": is_food,
        },
        "supplier_id": supplier_id,
        "quantity": quantity,
        "cost_price": cost_price,
        "expiry_date": (local_today() + timedelta(days=expiry_offset)).isoformat(),
    }
    response = client.post("/batches", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def batch_payload(ngo_id: int, batch_id: int, quantity: int = 2, **overrides) -> dict:
    payload = {
        "source": "batch",
        "batch_id": batch_id,
        "ngo_id": ngo_id,
        "quantity": quantity,
        "food_type": "packaged",
        "pickup_window_start": utc_iso(timedelta(minutes=30)),
        "pickup_window_end": utc_iso(timedelta(hours=3)),
        "pickup_address": "12 Market Road, Udupi",
        "contact_phone": "9876543210",
        "safety_confirmed": True,
    }
    payload.update(overrides)
    return payload


def prepared_payload(ngo_id: int, **overrides) -> dict:
    payload = {
        "source": "prepared",
        "ngo_id": ngo_id,
        "food_name": "Veg Pulao",
        "brand": None,
        "food_type": "cooked",
        "quantity": 20,
        "unit": "meals",
        "best_before_at": utc_iso(timedelta(hours=8)),
        "pickup_window_start": utc_iso(timedelta(minutes=30)),
        "pickup_window_end": utc_iso(timedelta(hours=3)),
        "pickup_address": "Hotel Sunrise, MG Road",
        "contact_phone": "9876543210",
        "notes": "Freshly cooked lunch surplus",
        "safety_confirmed": True,
    }
    payload.update(overrides)
    return payload


def test_ngo_directory_search_accounts_and_permissions(client, owner_headers, staff_headers, monkeypatch):
    udupi = make_ngo(client, owner_headers, name="Udupi Annapoorna", latitude=13.3409, longitude=74.7421)
    manipal = make_ngo(
        client,
        owner_headers,
        name="Manipal Food Share",
        address_line="Tiger Circle Road, Eshwar Nagar",
        area="Eshwar Nagar",
        city="Udupi",
        pincode="576104",
        latitude=13.3525,
        longitude=74.7856,
        accepted_food_types=["packaged", "produce"],
    )
    mangaluru = make_ngo(
        client,
        owner_headers,
        name="Mangaluru Food Bank",
        address_line="Near City Bus Stand, Hampankatta",
        area="Hampankatta",
        city="Mangaluru",
        district="Dakshina Kannada",
        pincode="575001",
        latitude=12.9141,
        longitude=74.8560,
        accepted_food_types=["cooked"],
    )
    assert udupi["account"] is None and udupi["distance_km"] is None
    assert mangaluru["account"] is None

    # Owner-only management.
    def create_duplicate(headers):
        return client.post(
            "/ngos",
            json={
                "name": "UDUPI ANNAPOORNA",
                "contact_person": "Someone",
                "phone": "9000000099",
                "address_line": "Somewhere",
                "city": "Udupi",
                "accepted_food_types": ["packaged"],
                "latitude": 13.34,
                "longitude": 74.74,
            },
            headers=headers,
        )

    clash = create_duplicate(owner_headers)
    assert clash.status_code == 409 and clash.json()["code"] == "NGO_NAME_EXISTS"
    assert create_duplicate(staff_headers).status_code == 403

    staff_create = client.post(
        "/ngos",
        json={
            "name": "Staff Created",
            "contact_person": "Staff",
            "phone": "9000000098",
            "address_line": "Somewhere",
            "city": "Udupi",
            "accepted_food_types": ["packaged"],
        },
        headers=staff_headers,
    )
    assert staff_create.status_code == 403 and staff_create.json()["code"] == "FORBIDDEN"
    assert client.patch(f"/ngos/{udupi['id']}", json={"phone": "9000000009"}, headers=staff_headers).status_code == 403
    assert client.delete(f"/ngos/{udupi['id']}", headers=staff_headers).status_code == 403
    assert client.post(
        f"/ngos/{udupi['id']}/account",
        json={"username": "nope", "password": "NgoPass@123"},
        headers=staff_headers,
    ).status_code == 403
    assert client.get("/ngos/geocode?q=Udupi", headers=staff_headers).status_code == 403

    # Validation on create.
    missing_pair = client.post(
        "/ngos",
        json={
            "name": "Half Coord",
            "contact_person": "Person",
            "phone": "9000000097",
            "address_line": "Somewhere",
            "city": "Udupi",
            "accepted_food_types": ["packaged"],
            "latitude": 13.34,
        },
        headers=owner_headers,
    )
    assert missing_pair.status_code == 422
    empty_types = client.post(
        "/ngos",
        json={
            "name": "No Types",
            "contact_person": "Person",
            "phone": "9000000096",
            "address_line": "Somewhere",
            "city": "Udupi",
            "accepted_food_types": [],
        },
        headers=owner_headers,
    )
    assert empty_types.status_code == 422

    # Listing without coordinates: active NGOs sorted by city then name, no account info for staff.
    all_staff = client.get("/ngos", headers=staff_headers).json()
    assert [n["name"] for n in all_staff] == ["Mangaluru Food Bank", "Manipal Food Share", "Udupi Annapoorna"]
    assert all(n["distance_km"] is None and n["account"] is None for n in all_staff)
    assert all_staff[0]["phone"] and all_staff[0]["address_line"]

    # Real-time nearby search from Udupi Kadiyali coordinates.
    near = client.get("/ngos?lat=13.3409&lng=74.7421&radius_km=10", headers=staff_headers)
    assert near.status_code == 200
    rows = near.json()
    assert [n["name"] for n in rows] == ["Udupi Annapoorna", "Manipal Food Share"]
    assert rows[0]["distance_km"] == 0.0
    assert 4.0 < rows[1]["distance_km"] < 5.5

    wide = client.get("/ngos?lat=13.3409&lng=74.7421&radius_km=75", headers=staff_headers).json()
    assert [n["name"] for n in wide] == ["Udupi Annapoorna", "Manipal Food Share", "Mangaluru Food Bank"]
    assert wide[2]["distance_km"] > wide[1]["distance_km"] > 0
    assert 45 < wide[2]["distance_km"] < 65

    # Text search across name/area/pincode and food-type filtering.
    assert [n["name"] for n in client.get("/ngos?q=eshwar", headers=staff_headers).json()] == ["Manipal Food Share"]
    assert [n["name"] for n in client.get("/ngos?q=575001", headers=staff_headers).json()] == ["Mangaluru Food Bank"]
    assert [n["name"] for n in client.get("/ngos?q=kadiyali", headers=staff_headers).json()] == ["Udupi Annapoorna"]
    cooked = client.get("/ngos?food_type=cooked&lat=13.3409&lng=74.7421&radius_km=75", headers=staff_headers).json()
    assert [n["name"] for n in cooked] == ["Udupi Annapoorna", "Mangaluru Food Bank"]
    produce = client.get("/ngos?food_type=produce&lat=13.3409&lng=74.7421&radius_km=75", headers=staff_headers).json()
    assert [n["name"] for n in produce] == ["Udupi Annapoorna", "Manipal Food Share"]

    # Missing coordinate partner or unknown food type are explicit AppErrors.
    bad_coords = client.get("/ngos?lat=13.34", headers=staff_headers)
    assert bad_coords.status_code == 422 and bad_coords.json()["code"] == "INVALID_COORDINATES"
    bad_type = client.get("/ngos?food_type=plastic", headers=staff_headers)
    assert bad_type.status_code == 422 and bad_type.json()["code"] == "INVALID_FOOD_TYPE"

    # accepting_only, accepting toggle and inactive visibility.
    patched = client.patch(f"/ngos/{mangaluru['id']}", json={"accepting_donations": False}, headers=owner_headers)
    assert patched.status_code == 200 and patched.json()["accepting_donations"] is False
    accepting = client.get("/ngos?accepting_only=true&lat=13.3409&lng=74.7421&radius_km=75", headers=staff_headers).json()
    assert [n["name"] for n in accepting] == ["Udupi Annapoorna", "Manipal Food Share"]
    assert client.patch(f"/ngos/{mangaluru['id']}", json={"accepting_donations": True}, headers=owner_headers).status_code == 200

    assert client.patch(f"/ngos/{manipal['id']}", json={"is_active": False}, headers=owner_headers).status_code == 200
    assert [n["name"] for n in client.get("/ngos", headers=staff_headers).json()] == ["Mangaluru Food Bank", "Udupi Annapoorna"]
    owner_hidden = client.get("/ngos", headers=owner_headers).json()
    assert "Manipal Food Share" not in [n["name"] for n in owner_hidden]
    owner_all = client.get("/ngos?include_inactive=true", headers=owner_headers)
    assert owner_all.status_code == 200
    owner_names = [n["name"] for n in owner_all.json()]
    assert "Manipal Food Share" in owner_names
    assert [n["name"] for n in client.get("/ngos?include_inactive=true", headers=staff_headers).json()] == [
        "Mangaluru Food Bank",
        "Udupi Annapoorna",
    ]
    assert client.patch(f"/ngos/{manipal['id']}", json={"is_active": True}, headers=owner_headers).status_code == 200

    # Updating fields, accepted food types and coordinates.
    moved = client.patch(
        f"/ngos/{udupi['id']}",
        json={
            "phone": "9000011111",
            "notes": "Updated note",
            "accepted_food_types": ["packaged", "cooked", "bakery"],
            "latitude": 13.3410,
            "longitude": 74.7422,
        },
        headers=owner_headers,
    )
    assert moved.status_code == 200
    body = moved.json()
    assert body["phone"] == "9000011111" and body["notes"] == "Updated note"
    assert body["accepted_food_types"] == ["packaged", "cooked", "bakery"]
    assert body["latitude"] == 13.341 and body["longitude"] == 74.7422
    bad_patch = client.patch(f"/ngos/{udupi['id']}", json={"latitude": 13.0}, headers=owner_headers)
    assert bad_patch.status_code == 422
    rename_clash = client.patch(
        f"/ngos/{udupi['id']}",
        json={"name": "Mangaluru Food Bank", "city": "Mangaluru"},
        headers=owner_headers,
    )
    assert rename_clash.status_code == 409 and rename_clash.json()["code"] == "NGO_NAME_EXISTS"

    # Inactive NGOs cannot get a login account.
    deactivated = make_ngo(client, owner_headers, name="Dormant Trust", city="Kundapura", latitude=13.6267, longitude=74.6902)
    client.patch(f"/ngos/{deactivated['id']}", json={"is_active": False}, headers=owner_headers)
    dormant_account = client.post(
        f"/ngos/{deactivated['id']}/account",
        json={"username": "dormant", "password": "NgoPass@123"},
        headers=owner_headers,
    )
    assert dormant_account.status_code == 409 and dormant_account.json()["code"] == "NGO_INACTIVE"

    # Owner creates a login for an NGO.
    account = client.post(
        f"/ngos/{udupi['id']}/account",
        json={"username": "Annapoorna.NGO", "full_name": "Sneha Desk", "password": "NgoPass@123"},
        headers=owner_headers,
    )
    assert account.status_code == 201, account.text
    assert account.json()["account"]["username"] == "annapoorna.ngo"
    second = client.post(
        f"/ngos/{udupi['id']}/account",
        json={"username": "another", "password": "NgoPass@123"},
        headers=owner_headers,
    )
    assert second.status_code == 409 and second.json()["code"] == "NGO_ACCOUNT_EXISTS"
    duplicate_user = client.post(
        f"/ngos/{mangaluru['id']}/account",
        json={"username": "owner", "password": "NgoPass@123"},
        headers=owner_headers,
    )
    assert duplicate_user.status_code == 409 and duplicate_user.json()["code"] == "USERNAME_EXISTS"

    ngo_login = login(client, "annapoorna.ngo", "NgoPass@123")
    assert ngo_login["user"]["role"] == "ngo"
    assert ngo_login["user"]["ngo_id"] == udupi["id"]
    assert ngo_login["user"]["ngo_name"] == "Udupi Annapoorna"
    ngo_headers = {"Authorization": f"Bearer {ngo_login['access_token']}"}

    # NGO users never receive shop stock alerts.
    with SessionLocal() as db:
        ngo_user_id = db.scalar(select(User.id).where(User.username == "annapoorna.ngo"))
        assert db.scalar(select(func.count()).select_from(Alert).where(Alert.user_id == ngo_user_id)) == 0

    # NGO accounts are blocked from every shop endpoint.
    for path in (
        "/batches",
        "/suppliers",
        "/products/lookup/1234567890123",
        "/returns",
        "/waste",
        "/alerts",
        "/reports/monthly",
        "/dashboard",
        "/settings",
        "/users",
        "/ngos",
        "/donations",
        "/donations/eligible-batches",
    ):
        blocked = client.get(path, headers=ngo_headers)
        assert blocked.status_code == 403, (path, blocked.text)
        assert blocked.json()["code"] == "FORBIDDEN"

    # Shop users cannot access the NGO portal.
    for path in ("/ngo/me", "/ngo/donations"):
        blocked = client.get(path, headers=owner_headers)
        assert blocked.status_code == 403 and blocked.json()["code"] == "FORBIDDEN"

    # NGO portal profile is scoped to the logged-in NGO and can toggle accepting.
    me = client.get("/ngo/me", headers=ngo_headers)
    assert me.status_code == 200 and me.json()["id"] == udupi["id"]
    updated_me = client.patch(
        "/ngo/me",
        json={"accepting_donations": False, "phone": "9000022222", "pickup_hours": "9 AM - 6 PM"},
        headers=ngo_headers,
    )
    assert updated_me.status_code == 200
    assert updated_me.json()["accepting_donations"] is False
    assert updated_me.json()["phone"] == "9000022222"
    hidden_from_search = client.get("/ngos?accepting_only=true&lat=13.3409&lng=74.7421&radius_km=10", headers=staff_headers).json()
    assert "Udupi Annapoorna" not in [n["name"] for n in hidden_from_search]
    assert client.get("/ngo/donations", headers=ngo_headers).json() == []

    # Owner user management protects NGO role/name but can deactivate and reset password.
    users = client.get("/users", headers=owner_headers).json()
    ngo_row = next(u for u in users if u["username"] == "annapoorna.ngo")
    assert ngo_row["ngo_id"] == udupi["id"] and ngo_row["ngo_name"] == "Udupi Annapoorna"
    role_change = client.patch(f"/users/{ngo_row['id']}", json={"role": "staff"}, headers=owner_headers)
    assert role_change.status_code == 409 and role_change.json()["code"] == "NGO_ACCOUNT_MANAGED"
    name_change = client.patch(f"/users/{ngo_row['id']}", json={"full_name": "Renamed"}, headers=owner_headers)
    assert name_change.status_code == 409 and name_change.json()["code"] == "NGO_ACCOUNT_MANAGED"
    deactivated_user = client.patch(f"/users/{ngo_row['id']}", json={"is_active": False}, headers=owner_headers)
    assert deactivated_user.status_code == 200 and deactivated_user.json()["is_active"] is False
    assert client.get("/ngo/me", headers=ngo_headers).status_code == 401
    assert client.post("/auth/login", json={"username": "annapoorna.ngo", "password": "NgoPass@123"}).status_code == 403
    reactivated = client.patch(
        f"/users/{ngo_row['id']}",
        json={"is_active": True, "new_password": "NgoPass@456"},
        headers=owner_headers,
    )
    assert reactivated.status_code == 200
    assert client.post("/auth/login", json={"username": "annapoorna.ngo", "password": "NgoPass@123"}).status_code == 401
    assert client.post("/auth/login", json={"username": "annapoorna.ngo", "password": "NgoPass@456"}).status_code == 200
    # New shop accounts cannot be created with the ngo role.
    ngo_create = client.post(
        "/users",
        json={"username": "bad", "full_name": "Bad Role", "role": "ngo", "password": "SomePass@123"},
        headers=owner_headers,
    )
    assert ngo_create.status_code == 422

    # Geocoding helper calls Nominatim and degrades softly on misses or network failures.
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

        async def get(self, url, **kwargs):
            return FakeResponse([{"lat": "13.3409", "lon": "74.7421", "display_name": "Udupi, Karnataka"}])

    monkeypatch.setattr(ngos_router.httpx, "AsyncClient", FakeAsyncClient)
    geo = client.get("/ngos/geocode?q=Kadiyali+Udupi", headers=owner_headers)
    assert geo.status_code == 200
    assert geo.json() == {
        "found": True,
        "latitude": 13.3409,
        "longitude": 74.7421,
        "display_name": "Udupi, Karnataka",
    }

    class EmptyClient(FakeAsyncClient):
        async def get(self, url, **kwargs):
            return FakeResponse([])

    monkeypatch.setattr(ngos_router.httpx, "AsyncClient", EmptyClient)
    geo_missing = client.get("/ngos/geocode?q=Nowhere", headers=owner_headers)
    assert geo_missing.status_code == 200 and geo_missing.json()["found"] is False

    class FailingClient(FakeAsyncClient):
        async def get(self, url, **kwargs):
            raise ngos_router.httpx.TimeoutException("timed out")

    monkeypatch.setattr(ngos_router.httpx, "AsyncClient", FailingClient)
    geo_failed = client.get("/ngos/geocode?q=Nowhere", headers=owner_headers)
    assert geo_failed.status_code == 200 and geo_failed.json()["found"] is False

    # Deleting an NGO without donation history also removes its login account.
    dispos = make_ngo(client, owner_headers, name="Temporary NGO", city="Puttur")
    make_ngo_login(client, owner_headers, dispos["id"], username="temp.ngo", password="NgoPass@123")
    removed = client.delete(f"/ngos/{dispos['id']}", headers=owner_headers)
    assert removed.status_code == 200 and removed.json() == {"ok": True}
    assert client.get(f"/ngos/{dispos['id']}", headers=owner_headers).status_code == 404
    assert client.post("/auth/login", json={"username": "temp.ngo", "password": "NgoPass@123"}).status_code == 401


def test_batch_donation_eligibility_reservation_and_lifecycle(client, owner_headers, staff_headers):
    supplier = make_supplier(client, owner_headers, name="Fresh Foods Distributors")
    ngo_one = make_ngo(client, owner_headers, name="Udupi Annapoorna")
    ngo_two = make_ngo(
        client,
        owner_headers,
        name="Manipal Food Share",
        city="Udupi",
        latitude=13.3525,
        longitude=74.7856,
    )
    ngo_produce_only = make_ngo(
        client,
        owner_headers,
        name="Produce Only Trust",
        city="Karkala",
        latitude=13.2144,
        longitude=74.9923,
        accepted_food_types=["produce"],
    )
    ngo_one_headers = make_ngo_login(client, owner_headers, ngo_one["id"], username="ngo.one", password="NgoPass@123")

    soon = make_batch(
        client, owner_headers, supplier["id"], name="Biscuits", brand="Britannia",
        quantity=10, cost_price=25.5, expiry_offset=4, barcode="1111111111111",
    )
    non_food = make_batch(
        client, owner_headers, supplier["id"], name="Handwash", brand="Dettol",
        quantity=6, cost_price=90, expiry_offset=2, is_food=False, barcode="2222222222222",
    )
    expired = make_batch(
        client, owner_headers, supplier["id"], name="Old Bread", brand="Bakery",
        quantity=5, cost_price=30, expiry_offset=-1, barcode="3333333333333",
    )
    green = make_batch(
        client, owner_headers, supplier["id"], name="Too Early", brand="Test",
        quantity=8, cost_price=40, expiry_offset=20, barcode="4444444444444",
    )
    today_batch = make_batch(
        client, owner_headers, supplier["id"], name="Expires Today", brand="Test",
        quantity=4, cost_price=10, expiry_offset=0, barcode="5555555555555",
    )

    assert soon["product"]["is_food"] is True
    assert non_food["product"]["is_food"] is False

    eligible = client.get("/donations/eligible-batches", headers=staff_headers)
    assert eligible.status_code == 200
    eligible_ids = {row["id"] for row in eligible.json()}
    assert soon["id"] in eligible_ids and today_batch["id"] in eligible_ids
    assert non_food["id"] not in eligible_ids
    assert expired["id"] not in eligible_ids
    assert green["id"] not in eligible_ids

    # ---- Validation failures never consume stock ----
    missing_confirm = client.post(
        "/donations",
        json=batch_payload(ngo_one["id"], soon["id"], safety_confirmed=False),
        headers=staff_headers,
    )
    assert missing_confirm.status_code == 422 and missing_confirm.json()["code"] == "SAFETY_CONFIRMATION_REQUIRED"

    def attempt(payload, headers=staff_headers):
        return client.post("/donations", json=payload, headers=headers)

    cases = [
        (batch_payload(ngo_one["id"], non_food["id"]), 409, "NOT_FOOD"),
        (batch_payload(ngo_one["id"], expired["id"]), 409, "EXPIRED_BATCH"),
        (batch_payload(ngo_one["id"], green["id"]), 409, "NOT_EXPIRING_SOON"),
        (batch_payload(ngo_one["id"], soon["id"], quantity=11), 409, "INSUFFICIENT_QUANTITY"),
        (batch_payload(ngo_one["id"], None), 422, "BATCH_REQUIRED"),
        (batch_payload(999999, soon["id"]), 404, "NGO_NOT_FOUND"),
        (
            batch_payload(
                ngo_one["id"], soon["id"],
                pickup_window_start=utc_iso(timedelta(hours=2)),
                pickup_window_end=utc_iso(timedelta(hours=1)),
            ),
            422, "INVALID_PICKUP_WINDOW",
        ),
        (
            batch_payload(
                ngo_one["id"], soon["id"],
                pickup_window_start=utc_iso(timedelta(hours=-2)),
                pickup_window_end=utc_iso(timedelta(hours=-1)),
            ),
            422, "PICKUP_WINDOW_PASSED",
        ),
        (
            batch_payload(
                ngo_one["id"], today_batch["id"],
                pickup_window_start=utc_iso(timedelta(days=1)),
                pickup_window_end=utc_iso(timedelta(days=2)),
            ),
            422, "PICKUP_AFTER_BEST_BEFORE",
        ),
        (batch_payload(ngo_produce_only["id"], soon["id"], food_type="packaged"), 409, "NGO_FOOD_TYPE_NOT_ACCEPTED"),
    ]
    for payload, status, code in cases:
        response = attempt(payload)
        assert response.status_code == status, (code, response.status_code, response.text)
        assert response.json()["code"] == code, (code, response.text)

    # Inactive and paused NGOs cannot receive new donations.
    client.patch(f"/ngos/{ngo_two['id']}", json={"accepting_donations": False}, headers=owner_headers)
    paused = attempt(batch_payload(ngo_two["id"], soon["id"]))
    assert paused.status_code == 409 and paused.json()["code"] == "NGO_NOT_ACCEPTING"
    client.patch(f"/ngos/{ngo_two['id']}", json={"accepting_donations": True, "is_active": False}, headers=owner_headers)
    inactive = attempt(batch_payload(ngo_two["id"], soon["id"]))
    assert inactive.status_code == 409 and inactive.json()["code"] == "NGO_INACTIVE"
    client.patch(f"/ngos/{ngo_two['id']}", json={"is_active": True}, headers=owner_headers)

    # Batch remaining never changed through all the failures above.
    assert client.get(f"/batches/{soon['id']}", headers=staff_headers).json()["quantity_remaining"] == 10

    # ---- Donation A: create, NGO accepts, NGO completes ----
    created = attempt(batch_payload(ngo_one["id"], soon["id"], quantity=3))
    assert created.status_code == 201, created.text
    donation_a = created.json()
    assert donation_a["code"] == f"D-{donation_a['id']:04d}"
    assert donation_a["source"] == "batch" and donation_a["status"] == "requested"
    assert donation_a["food_name"] == "Biscuits" and donation_a["brand"] == "Britannia"
    assert donation_a["quantity"] == 3 and donation_a["unit"] == "units"
    assert donation_a["estimated_value"] == 76.5
    assert donation_a["batch_code"] == soon["code"]
    assert donation_a["safety_confirmed"] is True
    assert donation_a["ngo"]["phone"] == "9000000001"
    assert donation_a["ngo"]["address_line"]
    assert [e["action"] for e in donation_a["events"]] == ["created"]
    assert donation_a["events"][0]["actor_name"] == "Counter Staff"
    assert client.get(f"/batches/{soon['id']}", headers=staff_headers).json()["quantity_remaining"] == 7

    def soon_alert():
        alerts = client.get("/alerts", headers=owner_headers).json()["alerts"]
        matches = [a for a in alerts if a["batch_id"] == soon["id"] and a["type"] == "expiry"]
        assert len(matches) == 1
        return matches[0]

    assert soon_alert()["quantity_remaining"] == 7

    # History is visible to shop staff.
    history = client.get("/donations", headers=staff_headers)
    assert history.status_code == 200 and [d["id"] for d in history.json()] == [donation_a["id"]]
    by_status = client.get("/donations?status=requested", headers=staff_headers).json()
    assert len(by_status) == 1
    assert client.get("/donations?status=bogus", headers=staff_headers).json()["code"] == "INVALID_STATUS"
    assert client.get(f"/donations/{donation_a['id']}", headers=staff_headers).status_code == 200

    ngo_one_view = client.get("/ngo/donations", headers=ngo_one_headers).json()
    assert [d["id"] for d in ngo_one_view] == [donation_a["id"]]

    # NGO accept validation and scheduling.
    invalid_accept = client.patch(
        f"/ngo/donations/{donation_a['id']}",
        json={"action": "accept", "pickup_at": utc_iso(timedelta(hours=5))},
        headers=ngo_one_headers,
    )
    assert invalid_accept.status_code == 422 and invalid_accept.json()["code"] == "PICKUP_OUTSIDE_WINDOW"
    past_accept = client.patch(
        f"/ngo/donations/{donation_a['id']}",
        json={"action": "accept", "pickup_at": utc_iso(timedelta(hours=-1))},
        headers=ngo_one_headers,
    )
    assert past_accept.status_code == 422 and past_accept.json()["code"] == "PICKUP_TIME_IN_PAST"
    no_time = client.patch(
        f"/ngo/donations/{donation_a['id']}",
        json={"action": "accept"},
        headers=ngo_one_headers,
    )
    assert no_time.status_code == 422 and no_time.json()["code"] == "PICKUP_TIME_REQUIRED"

    pickup_time = utc_iso(timedelta(hours=1))
    accepted = client.patch(
        f"/ngo/donations/{donation_a['id']}",
        json={"action": "accept", "pickup_at": pickup_time, "note": "Van will collect at 6 PM"},
        headers=ngo_one_headers,
    )
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["status"] == "scheduled"
    assert accepted.json()["pickup_at"] is not None
    assert [e["action"] for e in accepted.json()["events"]] == ["created", "scheduled"]
    assert accepted.json()["events"][1]["actor_name"] == "NGO Desk"
    # Cannot accept twice.
    twice = client.patch(
        f"/ngo/donations/{donation_a['id']}",
        json={"action": "accept", "pickup_at": pickup_time},
        headers=ngo_one_headers,
    )
    assert twice.status_code == 409 and twice.json()["code"] == "INVALID_DONATION_STATE"

    completed = client.patch(
        f"/ngo/donations/{donation_a['id']}",
        json={"action": "complete", "note": "Collected"},
        headers=ngo_one_headers,
    )
    assert completed.status_code == 200, completed.text
    assert completed.json()["status"] == "completed"
    assert completed.json()["completed_at"] is not None
    assert completed.json()["completed_by_name"] == "NGO Desk"
    assert [e["action"] for e in completed.json()["events"]] == ["created", "scheduled", "completed"]

    # ---- Donation B: declined by NGO, reassigned, accepted, then cancelled by shop ----
    donation_b = attempt(batch_payload(ngo_one["id"], soon["id"], quantity=2)).json()
    assert client.get(f"/batches/{soon['id']}", headers=staff_headers).json()["quantity_remaining"] == 5
    declined = client.patch(
        f"/ngo/donations/{donation_b['id']}",
        json={"action": "decline", "note": "No vehicle today"},
        headers=ngo_one_headers,
    )
    assert declined.status_code == 200
    assert declined.json()["status"] == "declined"
    assert declined.json()["decline_reason"] == "No vehicle today"
    assert declined.json()["declined_at"] is not None
    assert [e["action"] for e in declined.json()["events"]] == ["created", "declined"]
    assert client.get(f"/batches/{soon['id']}", headers=staff_headers).json()["quantity_remaining"] == 7
    assert soon_alert()["quantity_remaining"] == 7
    # Declined donations are terminal for the NGO.
    assert client.patch(
        f"/ngo/donations/{donation_b['id']}",
        json={"action": "decline"},
        headers=ngo_one_headers,
    ).status_code == 409
    assert client.patch(
        f"/ngo/donations/{donation_b['id']}",
        json={"action": "complete"},
        headers=ngo_one_headers,
    ).status_code == 409
    assert client.patch(
        f"/donations/{donation_b['id']}",
        json={"action": "cancel"},
        headers=owner_headers,
    ).status_code == 409

    same_ngo = client.patch(
        f"/donations/{donation_b['id']}",
        json={"action": "reassign", "ngo_id": ngo_one["id"]},
        headers=staff_headers,
    )
    assert same_ngo.status_code == 422 and same_ngo.json()["code"] == "SAME_NGO"
    missing_ngo = client.patch(
        f"/donations/{donation_b['id']}",
        json={"action": "reassign"},
        headers=staff_headers,
    )
    assert missing_ngo.status_code == 422 and missing_ngo.json()["code"] == "NGO_REQUIRED"
    wrong_type = client.patch(
        f"/donations/{donation_b['id']}",
        json={"action": "reassign", "ngo_id": ngo_produce_only["id"]},
        headers=staff_headers,
    )
    assert wrong_type.status_code == 409 and wrong_type.json()["code"] == "NGO_FOOD_TYPE_NOT_ACCEPTED"
    reassigned = client.patch(
        f"/donations/{donation_b['id']}",
        json={"action": "reassign", "ngo_id": ngo_two["id"], "note": "Try Manipal team"},
        headers=staff_headers,
    )
    assert reassigned.status_code == 200, reassigned.text
    assert reassigned.json()["status"] == "requested"
    assert reassigned.json()["ngo"]["id"] == ngo_two["id"]
    assert reassigned.json()["decline_reason"] is None and reassigned.json()["pickup_at"] is None
    assert [e["action"] for e in reassigned.json()["events"]] == ["created", "declined", "reassigned"]
    # Stock was reserved again for the reassigned donation.
    assert client.get(f"/batches/{soon['id']}", headers=staff_headers).json()["quantity_remaining"] == 5

    # Generate a second NGO login for ngo_two so it can accept its own request.
    ngo_two_headers = make_ngo_login(client, owner_headers, ngo_two["id"], username="ngo.two", password="NgoPass@123")
    # ngo_two does not see ngo_one's first donation.
    assert [d["id"] for d in client.get("/ngo/donations", headers=ngo_two_headers).json()] == [donation_b["id"]]
    assert client.patch(
        f"/ngo/donations/{donation_a['id']}",
        json={"action": "complete"},
        headers=ngo_two_headers,
    ).status_code == 404

    accepted_b = client.patch(
        f"/ngo/donations/{donation_b['id']}",
        json={"action": "accept", "pickup_at": utc_iso(timedelta(minutes=90))},
        headers=ngo_two_headers,
    )
    assert accepted_b.status_code == 200 and accepted_b.json()["status"] == "scheduled"
    cancelled = client.patch(
        f"/donations/{donation_b['id']}",
        json={"action": "cancel", "note": "Shop closed early"},
        headers=owner_headers,
    )
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"
    assert cancelled.json()["cancelled_at"] is not None
    assert [e["action"] for e in cancelled.json()["events"]] == [
        "created", "declined", "reassigned", "scheduled", "cancelled",
    ]
    assert client.get(f"/batches/{soon['id']}", headers=staff_headers).json()["quantity_remaining"] == 7
    assert soon_alert()["quantity_remaining"] == 7
    # Cancelled and completed donations cannot change state again.
    for bad_action in ("complete", "cancel", "schedule"):
        blocked = client.patch(
            f"/donations/{donation_b['id']}",
            json={"action": bad_action, "pickup_at": utc_iso(timedelta(hours=1))},
            headers=owner_headers,
        )
        assert blocked.status_code == 409 and blocked.json()["code"] == "INVALID_DONATION_STATE"
    assert client.patch(
        f"/donations/{donation_a['id']}",
        json={"action": "cancel"},
        headers=owner_headers,
    ).status_code == 409

    # ---- Donation C: decline restores stock; reassigning an expired batch is blocked ----
    donation_c = attempt(batch_payload(ngo_one["id"], soon["id"], quantity=2)).json()
    assert client.get(f"/batches/{soon['id']}", headers=staff_headers).json()["quantity_remaining"] == 5
    declined_c = client.patch(
        f"/ngo/donations/{donation_c['id']}",
        json={"action": "decline"},
        headers=ngo_one_headers,
    )
    assert declined_c.status_code == 200 and declined_c.json()["status"] == "declined"
    assert declined_c.json()["decline_reason"] == "Declined by the NGO."
    assert client.get(f"/batches/{soon['id']}", headers=staff_headers).json()["quantity_remaining"] == 7

    with SessionLocal() as db:
        batch_row = db.get(Batch, soon["id"])
        batch_row.expiry_date = local_today() - timedelta(days=1)
        db.commit()
    expired_reassign = client.patch(
        f"/donations/{donation_c['id']}",
        json={"action": "reassign", "ngo_id": ngo_two["id"]},
        headers=owner_headers,
    )
    assert expired_reassign.status_code == 409 and expired_reassign.json()["code"] == "EXPIRED_BATCH"
    assert client.get(f"/batches/{soon['id']}", headers=owner_headers).json()["quantity_remaining"] == 7
    persisted_c = client.get(f"/donations/{donation_c['id']}", headers=owner_headers).json()
    assert persisted_c["status"] == "declined" and persisted_c["ngo"]["id"] == ngo_one["id"]

    # ---- Reports and dashboard include completed donations separately from returns and waste ----
    report = client.get("/reports/monthly", headers=owner_headers)
    assert report.status_code == 200
    body = report.json()
    assert body["donated_count"] == 1
    assert body["donated_units"] == 3
    assert body["donated_value"] == 76.5
    assert [d["id"] for d in body["donations"]] == [donation_a["id"]]
    assert body["lost"] == 0 and body["recovered"] == 0 and body["net"] == 0
    assert body["waste_count"] == 0 and body["refunded_count"] == 0
    assert body["waste_by_type"] == {"expired": 0.0, "damaged": 0.0, "surplus": 0.0}
    assert client.get("/waste", headers=owner_headers).json() == []
    assert client.get("/returns", headers=owner_headers).json() == []

    dashboard_owner = client.get("/dashboard", headers=owner_headers).json()
    assert dashboard_owner["month_donated_count"] == 1
    assert dashboard_owner["month_donated_units"] == 3
    assert dashboard_owner["month_donated_value"] == 76.5
    assert dashboard_owner["month_recovered"] == 0 and dashboard_owner["month_lost"] == 0
    dashboard_staff = client.get("/dashboard", headers=staff_headers).json()
    assert "month_donated_count" not in dashboard_staff

    # NGOs with donation history cannot be deleted, only deactivated.
    delete_used = client.delete(f"/ngos/{ngo_one['id']}", headers=owner_headers)
    assert delete_used.status_code == 409 and delete_used.json()["code"] == "NGO_HAS_DONATIONS"
    assert client.delete(f"/ngos/{ngo_produce_only['id']}", headers=owner_headers).status_code == 200

    # Prepared donations are not in the eligible batch list and do not create stock alerts.
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(Donation)) == 3


def test_prepared_donation_rules_and_portal_guards(client, owner_headers, staff_headers):
    ngo_one = make_ngo(client, owner_headers, name="Udupi Annapoorna")
    ngo_two = make_ngo(
        client,
        owner_headers,
        name="Mangaluru Food Bank",
        city="Mangaluru",
        district="Dakshina Kannada",
        pincode="575001",
        latitude=12.9141,
        longitude=74.8560,
        accepted_food_types=["cooked", "packaged"],
    )
    ngo_one_headers = make_ngo_login(client, owner_headers, ngo_one["id"], username="ngo.one", password="NgoPass@123")
    ngo_two_headers = make_ngo_login(client, owner_headers, ngo_two["id"], username="ngo.two", password="NgoPass@123")

    def attempt(payload, headers=staff_headers):
        return client.post("/donations", json=payload, headers=headers)

    # ---- Prepared donation validation ----
    cases = [
        (prepared_payload(ngo_one["id"], safety_confirmed=False), 422, "SAFETY_CONFIRMATION_REQUIRED"),
        (prepared_payload(ngo_one["id"], food_name=None), 422, "FOOD_NAME_REQUIRED"),
        (prepared_payload(ngo_one["id"], food_type=None), 422, "FOOD_TYPE_REQUIRED"),
        (prepared_payload(ngo_one["id"], unit=None), 422, "UNIT_REQUIRED"),
        (prepared_payload(ngo_one["id"], best_before_at=None), 422, "BEST_BEFORE_REQUIRED"),
        (prepared_payload(ngo_one["id"], best_before_at=utc_iso(timedelta(hours=-1))), 422, "BEST_BEFORE_PASSED"),
        (
            prepared_payload(
                ngo_one["id"],
                best_before_at=utc_iso(timedelta(hours=2)),
                pickup_window_start=utc_iso(timedelta(hours=1)),
                pickup_window_end=utc_iso(timedelta(hours=4)),
            ),
            422, "PICKUP_AFTER_BEST_BEFORE",
        ),
        (prepared_payload(ngo_one["id"], batch_id=1), 422, "BATCH_NOT_ALLOWED"),
        (prepared_payload(ngo_two["id"], food_type="produce"), 409, "NGO_FOOD_TYPE_NOT_ACCEPTED"),
        (prepared_payload(ngo_one["id"], quantity=0), 422, "VALIDATION_ERROR"),
        (prepared_payload(ngo_one["id"], food_type="raw-meat"), 422, "VALIDATION_ERROR"),
        (prepared_payload(ngo_one["id"], contact_phone="abc"), 422, "VALIDATION_ERROR"),
        (prepared_payload(ngo_one["id"], unit="litres"), 422, "VALIDATION_ERROR"),
    ]
    for payload, status, code in cases:
        response = attempt(payload)
        assert response.status_code == status, (code, response.status_code, response.text)
        assert response.json()["code"] == code, (code, response.text)

    # ---- Valid prepared donation ----
    created = attempt(prepared_payload(ngo_one["id"], contact_name=None, contact_phone="9876543210"))
    assert created.status_code == 201, created.text
    donation = created.json()
    assert donation["source"] == "prepared"
    assert donation["status"] == "requested"
    assert donation["batch_id"] is None and donation["batch_code"] is None
    assert donation["food_type"] == "cooked" and donation["unit"] == "meals"
    assert donation["estimated_value"] is None
    assert donation["contact_name"] == "Counter Staff"
    assert [e["action"] for e in donation["events"]] == ["created"]
    assert client.get("/donations/eligible-batches", headers=staff_headers).status_code == 200

    # NGO isolation: each NGO only sees and manages its own requests.
    assert client.get("/ngo/donations", headers=ngo_one_headers).json()[0]["id"] == donation["id"]
    assert client.get("/ngo/donations", headers=ngo_two_headers).json() == []
    foreign = client.patch(
        f"/ngo/donations/{donation['id']}",
        json={"action": "accept", "pickup_at": utc_iso(timedelta(hours=1))},
        headers=ngo_two_headers,
    )
    assert foreign.status_code == 404 and foreign.json()["code"] == "DONATION_NOT_FOUND"
    assert client.get(f"/ngo/donations?status=bogus", headers=ngo_one_headers).json()["code"] == "INVALID_STATUS"

    # Shop cannot call NGO portal; NGO cannot call shop donation endpoints.
    assert client.patch(f"/ngo/donations/{donation['id']}", json={"action": "decline"}, headers=owner_headers).status_code == 403
    assert client.patch(f"/donations/{donation['id']}", json={"action": "cancel"}, headers=ngo_one_headers).status_code == 403
    assert client.get(f"/donations/{donation['id']}", headers=ngo_one_headers).status_code == 403
    assert client.get("/ngo/donations/999999", headers=ngo_one_headers).status_code in (404, 405)

    # ---- Best-before prevents acceptance/completion once the safe time has passed ----
    with SessionLocal() as db:
        row = db.get(Donation, donation["id"])
        row.best_before_at = datetime.now(timezone.utc) - timedelta(minutes=5)
        db.commit()
    late_accept = client.patch(
        f"/ngo/donations/{donation['id']}",
        json={"action": "accept", "pickup_at": utc_iso(timedelta(hours=1))},
        headers=ngo_one_headers,
    )
    assert late_accept.status_code == 422 and late_accept.json()["code"] == "PICKUP_AFTER_BEST_BEFORE"
    late_complete = client.patch(
        f"/ngo/donations/{donation['id']}",
        json={"action": "complete"},
        headers=ngo_one_headers,
    )
    assert late_complete.status_code == 409 and late_complete.json()["code"] == "DONATION_PAST_SAFE_TIME"
    late_shop_complete = client.patch(
        f"/donations/{donation['id']}",
        json={"action": "complete"},
        headers=owner_headers,
    )
    assert late_shop_complete.status_code == 409 and late_shop_complete.json()["code"] == "DONATION_PAST_SAFE_TIME"

    # Restore a future best-before for lifecycle checks.
    with SessionLocal() as db:
        row = db.get(Donation, donation["id"])
        row.best_before_at = datetime.now(timezone.utc) + timedelta(hours=8)
        db.commit()

    # Decline then reassign (no stock involved), NGO completes directly from requested.
    declined = client.patch(
        f"/ngo/donations/{donation['id']}",
        json={"action": "decline", "note": "Kitchen full"},
        headers=ngo_one_headers,
    )
    assert declined.status_code == 200 and declined.json()["status"] == "declined"
    reassigned = client.patch(
        f"/donations/{donation['id']}",
        json={"action": "reassign", "ngo_id": ngo_two["id"]},
        headers=owner_headers,
    )
    assert reassigned.status_code == 200 and reassigned.json()["status"] == "requested"
    assert reassigned.json()["ngo"]["id"] == ngo_two["id"]
    completed_two = client.patch(
        f"/ngo/donations/{donation['id']}",
        json={"action": "complete", "note": "Picked up from hotel"},
        headers=ngo_two_headers,
    )
    assert completed_two.status_code == 200
    assert completed_two.json()["status"] == "completed"
    assert completed_two.json()["completed_by_name"] == "NGO Desk"
    assert [e["action"] for e in completed_two.json()["events"]] == [
        "created", "declined", "reassigned", "completed",
    ]
    # A completed donation is terminal even through the shop endpoint.
    assert client.patch(
        f"/donations/{donation['id']}",
        json={"action": "complete"},
        headers=owner_headers,
    ).status_code == 409
    assert client.patch(
        f"/donations/{donation['id']}",
        json={"action": "reassign", "ngo_id": ngo_one["id"]},
        headers=owner_headers,
    ).status_code == 409

    # ---- Shop can schedule and complete a prepared donation ----
    second = attempt(prepared_payload(ngo_one["id"], food_name="Paneer Wrap", quantity=12), headers=owner_headers).json()
    no_pickup = client.patch(f"/donations/{second['id']}", json={"action": "schedule"}, headers=owner_headers)
    assert no_pickup.status_code == 422 and no_pickup.json()["code"] == "PICKUP_TIME_REQUIRED"
    outside = client.patch(
        f"/donations/{second['id']}",
        json={"action": "schedule", "pickup_at": utc_iso(timedelta(hours=6))},
        headers=owner_headers,
    )
    assert outside.status_code == 422 and outside.json()["code"] == "PICKUP_OUTSIDE_WINDOW"
    scheduled = client.patch(
        f"/donations/{second['id']}",
        json={"action": "schedule", "pickup_at": utc_iso(timedelta(hours=1)), "note": "Scheduled by shop"},
        headers=owner_headers,
    )
    assert scheduled.status_code == 200 and scheduled.json()["status"] == "scheduled"
    assert scheduled.json()["scheduled_by_name"] == "Shop Owner"
    completed_shop = client.patch(
        f"/donations/{second['id']}",
        json={"action": "complete"},
        headers=staff_headers,
    )
    assert completed_shop.status_code == 200
    assert completed_shop.json()["status"] == "completed"
    assert completed_shop.json()["completed_by_name"] == "Counter Staff"
    assert [e["action"] for e in completed_shop.json()["events"]] == ["created", "scheduled", "completed"]

    # ---- Prepared donations count in reports once completed ----
    report = client.get("/reports/monthly", headers=owner_headers).json()
    assert report["donated_count"] == 2
    assert report["donated_units"] == 32
    assert report["donated_value"] == 0.0
    assert {d["id"] for d in report["donations"]} == {donation["id"], second["id"]}
    assert all(d["source"] == "prepared" for d in report["donations"])
    dashboard = client.get("/dashboard", headers=owner_headers).json()
    assert dashboard["month_donated_count"] == 2
    assert dashboard["month_donated_units"] == 32
    assert dashboard["month_donated_value"] == 0.0

    # NGO profile update does not allow changing identity fields like verification/name.
    profile_attempt = client.patch("/ngo/me", json={"name": "Hacked"}, headers=ngo_one_headers)
    assert profile_attempt.status_code == 200  # unknown fields are ignored, name stays unchanged
    assert client.get("/ngo/me", headers=ngo_one_headers).json()["name"] == "Udupi Annapoorna"
    assert client.get("/ngo/me", headers=ngo_one_headers).json()["is_verified"] is False
