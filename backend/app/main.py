from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

from .config import get_settings
from .database import SessionLocal, get_db
from .errors import install_error_handlers
from .routers import (
    alerts,
    auth,
    batches,
    dashboard,
    donations,
    ngo_portal,
    ngos,
    products,
    reports,
    returns,
    settings as settings_router,
    suppliers,
    users,
    waste,
)
from .scheduler import create_scheduler
from .services.alerts import sync_alerts_for_all

logger = logging.getLogger("expiryguard")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings = get_settings()
    scheduler = None
    if settings.enable_scheduler:
        # Catch-up run: covers nights when the process was asleep or not running at the scheduled hour.
        try:
            with SessionLocal() as db:
                result = sync_alerts_for_all(db)
                logger.info("Startup alert catch-up finished: %s", result)
        except Exception:  # pragma: no cover - startup resilience when DB is briefly unavailable
            logger.exception("Startup alert catch-up failed")
        scheduler = create_scheduler()
        scheduler.start()
        logger.info(
            "Daily alert scheduler started: %02d:%02d %s",
            settings.scheduler_hour,
            settings.scheduler_minute,
            settings.timezone,
        )
    try:
        yield
    finally:
        if scheduler is not None:
            scheduler.shutdown(wait=False)


app = FastAPI(
    title="FreshKeep API",
    description="Expiry and supplier-return management for small shops and pharmacies.",
    version="1.0.0",
    lifespan=lifespan,
)

install_error_handlers(app)

settings = get_settings()
if settings.cors_origin_list:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

for router in (
    auth.router,
    users.router,
    suppliers.router,
    products.router,
    batches.router,
    returns.router,
    waste.router,
    ngos.router,
    donations.router,
    ngo_portal.router,
    alerts.router,
    reports.router,
    dashboard.router,
    settings_router.router,
):
    app.include_router(router)


@app.get("/health", tags=["health"])
def health(db: Session = Depends(get_db)) -> dict:
    db.execute(text("SELECT 1"))
    return {"status": "ok", "service": "freshkeep-api", "version": "1.0.0"}
