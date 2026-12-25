"""Daily alert scheduler.

Runs inside the FastAPI process by default (ENABLE_SCHEDULER=true). It can also be run as a
standalone process with `python -m app.scheduler` when the API is scaled to multiple workers.
"""

from __future__ import annotations

import logging
import time

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger

from .config import get_settings
from .database import SessionLocal
from .services.alerts import sync_alerts_for_all

logger = logging.getLogger("expiryguard.scheduler")


def run_daily_alert_check() -> dict[str, int]:
    with SessionLocal() as db:
        result = sync_alerts_for_all(db)
    logger.info("Daily alert check finished: %s", result)
    return result


def create_scheduler() -> BackgroundScheduler:
    settings = get_settings()
    scheduler = BackgroundScheduler(timezone=settings.timezone)
    trigger = CronTrigger(
        hour=settings.scheduler_hour,
        minute=settings.scheduler_minute,
        timezone=settings.timezone,
    )
    scheduler.add_job(
        run_daily_alert_check,
        trigger=trigger,
        id="daily-alert-check",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=3600,
    )
    return scheduler


if __name__ == "__main__":  # pragma: no cover - manual runner
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    sched = create_scheduler()
    sched.start()
    run_daily_alert_check()
    try:
        while True:
            time.sleep(3600)
    except (KeyboardInterrupt, SystemExit):
        sched.shutdown(wait=False)
