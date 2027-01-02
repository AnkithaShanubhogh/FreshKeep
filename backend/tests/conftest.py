import os
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text

BACKEND_DIR = Path(__file__).resolve().parents[1]
TEST_DB_URL = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+pg8000://postgres@127.0.0.1:55432/expiryguard_test"
)

# Configure the app before importing any app modules.
os.environ["DATABASE_URL"] = TEST_DB_URL
os.environ["ENABLE_SCHEDULER"] = "false"
os.environ["SEED_DEMO"] = "false"
os.environ["JWT_SECRET"] = "test-secret-expiryguard-0123456789abcdef"
os.environ["TIMEZONE"] = "Asia/Kolkata"

from app.config import get_settings  # noqa: E402
from app.database import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Setting  # noqa: E402
from app.security import hash_password  # noqa: E402
from app.models import User  # noqa: E402

get_settings.cache_clear()

ALL_TABLES = (
    "users, suppliers, products, batches, returns, return_items, alerts, waste_logs, settings, "
    "ngos, donations, donation_events"
)


@pytest.fixture(scope="session", autouse=True)
def migrated_database():
    assert "expiryguard_test" in TEST_DB_URL
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    # Start from a clean schema so tests exercise the real migration.
    try:
        command.downgrade(cfg, "base")
    except Exception:
        pass
    command.upgrade(cfg, "head")
    yield


@pytest.fixture(autouse=True)
def clean_database():
    with engine.begin() as conn:
        conn.execute(text(f"TRUNCATE TABLE {ALL_TABLES} RESTART IDENTITY CASCADE"))
    with SessionLocal() as db:
        db.add(Setting(id=1, red_days=3, yellow_days=7))
        db.add(
            User(
                username="owner",
                full_name="Shop Owner",
                role="owner",
                password_hash=hash_password("Owner@1234"),
                is_active=True,
            )
        )
        db.add(
            User(
                username="staff",
                full_name="Counter Staff",
                role="staff",
                password_hash=hash_password("Staff@1234"),
                is_active=True,
            )
        )
        db.commit()
    yield


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


def login(client: TestClient, username: str = "owner", password: str = "Owner@1234") -> dict:
    response = client.post("/auth/login", json={"username": username, "password": password})
    assert response.status_code == 200, response.text
    return response.json()


def auth_headers(client: TestClient, username: str = "owner") -> dict[str, str]:
    password = "Owner@1234" if username == "owner" else "Staff@1234"
    token = login(client, username, password)["access_token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def owner_headers(client):
    return auth_headers(client, "owner")


@pytest.fixture
def staff_headers(client):
    return auth_headers(client, "staff")
