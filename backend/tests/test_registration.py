from tests.conftest import login

OWNER_PAYLOAD = {
    "role": "owner",
    "username": "new.owner",
    "full_name": "Kiran Prabhu",
    "password": "OwnerPass@1",
    "business_name": "Prabhu Fresh Mart",
    "store_type": "produce",
    "city": "Udupi",
}

STAFF_PAYLOAD = {
    "role": "staff",
    "username": "new.staff",
    "full_name": "Meera Shetty",
    "password": "StaffPass@1",
}

NGO_PAYLOAD = {
    "role": "ngo",
    "username": "new.ngo",
    "full_name": "Suresh Rao",
    "password": "NgoPass@123",
    "ngo_name": "Udupi Annadaan Foundation",
    "phone": "9000012345",
    "email": "hello@annadaan.example",
    "address_line": "Near City Bus Stand",
    "city": "Udupi",
    "district": "Udupi",
    "pincode": "576101",
    "latitude": 13.3409,
    "longitude": 74.7421,
}


def bearer(payload: dict) -> dict[str, str]:
    return {"Authorization": f"Bearer {payload['access_token']}"}


def test_owner_signup_sets_shop_profile_and_gets_owner_permissions(client):
    response = client.post("/auth/register", json=OWNER_PAYLOAD)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["user"]["role"] == "owner"
    assert body["user"]["username"] == "new.owner"
    assert body["shop"] == {"name": "Prabhu Fresh Mart", "store_type": "produce", "city": "Udupi"}
    headers = bearer(body)

    me = client.get("/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["shop"]["store_type"] == "produce"

    settings = client.get("/settings", headers=headers)
    assert settings.status_code == 200
    data = settings.json()
    assert data["business_name"] == "Prabhu Fresh Mart"
    assert data["store_type"] == "produce"

    # Owner can manage the workspace profile and access owner-only routes.
    updated = client.patch(
        "/settings",
        json={
            "red_days": 3,
            "yellow_days": 7,
            "business_name": "Prabhu Fresh & Grocery",
            "store_type": "grocery",
            "city": "Manipal",
        },
        headers=headers,
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["business_name"] == "Prabhu Fresh & Grocery"
    assert updated.json()["store_type"] == "grocery"
    assert updated.json()["city"] == "Manipal"
    assert client.get("/users", headers=headers).status_code == 200

    # The public registration form also populates the login response with the shop profile.
    logged_in = login(client, "new.owner", "OwnerPass@1")
    assert logged_in["shop"]["name"] == "Prabhu Fresh & Grocery"

    # Duplicate usernames are rejected case-insensitively.
    duplicate = client.post("/auth/register", json={**OWNER_PAYLOAD, "username": "NEW.OWNER"})
    assert duplicate.status_code == 409
    assert duplicate.json()["code"] == "USERNAME_EXISTS"

    # Store type and business name are validated for owners.
    missing_store = client.post(
        "/auth/register",
        json={**OWNER_PAYLOAD, "username": "other.owner", "store_type": None},
    )
    assert missing_store.status_code == 422
    bad_store = client.post(
        "/auth/register",
        json={**OWNER_PAYLOAD, "username": "other.owner", "store_type": "pharmacy"},
    )
    assert bad_store.status_code == 422


def test_staff_signup_gets_staff_permissions_only(client):
    response = client.post("/auth/register", json=STAFF_PAYLOAD)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["user"]["role"] == "staff"
    assert body["shop"]["store_type"] == "grocery"
    headers = bearer(body)

    assert client.get("/batches", headers=headers).status_code == 200
    assert client.get("/auth/me", headers=headers).status_code == 200
    for method, path in (
        ("get", "/users"),
        ("get", "/reports/monthly"),
        ("patch", "/settings"),
        ("post", "/suppliers"),
    ):
        kwargs = {"headers": headers}
        if path == "/settings":
            kwargs["json"] = {"red_days": 2, "yellow_days": 6}
        if path == "/suppliers":
            kwargs["json"] = {
                "name": "Nope Supplier",
                "return_rule": "AFTER_EXPIRY",
                "return_window_days": 5,
                "refund_percentage": 50,
            }
        denied = getattr(client, method)(path, **kwargs)
        assert denied.status_code == 403, (path, denied.text)

    # NGO username is validated too.
    short_password = client.post(
        "/auth/register", json={**STAFF_PAYLOAD, "username": "another.staff", "password": "short"}
    )
    assert short_password.status_code == 422


def test_ngo_signup_creates_directory_record_and_portal_access(client):
    response = client.post("/auth/register", json=NGO_PAYLOAD)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["user"]["role"] == "ngo"
    assert body["user"]["ngo_id"] is not None
    assert body["user"]["ngo_name"] == "Udupi Annadaan Foundation"
    headers = bearer(body)

    profile = client.get("/ngo/me", headers=headers)
    assert profile.status_code == 200
    ngo = profile.json()
    assert ngo["city"] == "Udupi"
    assert ngo["is_verified"] is False
    assert ngo["accepting_donations"] is True
    assert ngo["accepted_food_types"] == ["packaged", "cooked", "bakery", "produce", "dairy", "other"]
    assert client.get("/ngo/donations", headers=headers).status_code == 200

    # NGO accounts are blocked from the shop workspace and owner directory.
    for path in ("/batches", "/settings", "/ngos", "/donations"):
        assert client.get(path, headers=headers).status_code == 403, path

    # NGOs appear to shop users; the owner can see the self-registered NGO and its account.
    owner = login(client)
    owner_headers = bearer(owner)
    listed = client.get("/ngos?q=Annadaan&include_inactive=true", headers=owner_headers)
    assert listed.status_code == 200
    matches = listed.json()
    assert len(matches) == 1
    assert matches[0]["account"]["username"] == "new.ngo"

    # A second signup with the same NGO name in the same city is rejected.
    duplicate = client.post(
        "/auth/register", json={**NGO_PAYLOAD, "username": "another.ngo", "ngo_name": "udupi annadaan foundation"}
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["code"] == "NGO_NAME_EXISTS"

    # Required NGO details are validated.
    missing_phone = client.post(
        "/auth/register",
        json={**NGO_PAYLOAD, "username": "third.ngo", "ngo_name": "Another Trust", "phone": None},
    )
    assert missing_phone.status_code == 422
