from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration loaded from environment variables or backend/.env."""

    database_url: str = "postgresql+pg8000://postgres@127.0.0.1:55432/expiryguard"
    jwt_secret: str = "dev-only-secret-change-this-in-production-please"
    access_token_minutes: int = 12 * 60
    timezone: str = "Asia/Kolkata"
    cors_origins: str = ""
    enable_scheduler: bool = True
    scheduler_hour: int = 8
    scheduler_minute: int = 0
    seed_demo: bool = False
    owner_username: str = "owner"
    owner_password: str = "Owner@1234"
    owner_full_name: str = "Ananya Rao"
    staff_username: str = "staff"
    staff_password: str = "Staff@1234"
    staff_full_name: str = "Ravi Kumar"
    ngo_username: str = "ngo"
    ngo_password: str = "Ngo@1234"
    ngo_full_name: str = "Annapoorna Meal Trust"
    allow_registration: bool = True
    off_timeout_seconds: float = 6.0

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
