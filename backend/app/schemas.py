from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator


def _clean_optional(value: str | None) -> str | None:
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=60)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        return value.strip().lower()


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=40, pattern=r"^[a-zA-Z0-9._@-]+$")
    full_name: str = Field(min_length=2, max_length=120)
    role: Literal["owner", "staff"]
    password: str = Field(min_length=8, max_length=128)

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        return value.strip().lower()

    @field_validator("full_name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        return value.strip()


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    role: Literal["owner", "staff"] | None = None
    is_active: bool | None = None
    new_password: str | None = Field(default=None, min_length=8, max_length=128)

    @field_validator("full_name")
    @classmethod
    def clean_name(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None


class SupplierCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    phone: str | None = Field(default=None, max_length=30)
    return_rule: Literal["AFTER_EXPIRY", "BEFORE_EXPIRY"]
    return_window_days: int = Field(ge=0, le=365)
    refund_percentage: float = Field(ge=0, le=100)
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        return value.strip()

    @field_validator("phone", "notes")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _clean_optional(value)


class SupplierUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = Field(default=None, max_length=30)
    return_rule: Literal["AFTER_EXPIRY", "BEFORE_EXPIRY"] | None = None
    return_window_days: int | None = Field(default=None, ge=0, le=365)
    refund_percentage: float | None = Field(default=None, ge=0, le=100)
    notes: str | None = Field(default=None, max_length=500)
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None

    @field_validator("phone", "notes")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _clean_optional(value)


class ProductInput(BaseModel):
    id: int | None = Field(default=None, ge=1)
    barcode: str | None = Field(default=None, max_length=40)
    name: str = Field(min_length=1, max_length=180)
    brand: str | None = Field(default=None, max_length=120)
    category: str | None = Field(default=None, max_length=120)
    image_url: str | None = Field(default=None, max_length=500)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        return value.strip()

    @field_validator("barcode", "brand", "category", "image_url")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _clean_optional(value)


class BatchCreate(BaseModel):
    product: ProductInput
    supplier_id: int = Field(ge=1)
    quantity: int = Field(ge=1, le=1_000_000)
    cost_price: float = Field(ge=0, le=10_000_000)
    expiry_date: date


class ReturnItemIn(BaseModel):
    batch_id: int = Field(ge=1)
    quantity: int = Field(ge=1, le=1_000_000)


class ReturnCreate(BaseModel):
    supplier_id: int = Field(ge=1)
    items: list[ReturnItemIn] = Field(min_length=1, max_length=200)
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        return _clean_optional(value)

    @model_validator(mode="after")
    def unique_batches(self) -> "ReturnCreate":
        ids = [item.batch_id for item in self.items]
        if len(ids) != len(set(ids)):
            raise ValueError("Each batch can appear only once in a return")
        return self


class ReturnAction(BaseModel):
    action: Literal["send", "refund", "cancel"]
    actual_refund_amount: float | None = Field(default=None, ge=0, le=10_000_000_000)
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        return _clean_optional(value)


class WasteCreate(BaseModel):
    batch_id: int = Field(ge=1)
    waste_type: Literal["expired", "damaged", "surplus"]
    quantity: int = Field(ge=1, le=1_000_000)
    note: str | None = Field(default=None, max_length=300)

    @field_validator("note")
    @classmethod
    def clean_note(cls, value: str | None) -> str | None:
        return _clean_optional(value)


class SettingsUpdate(BaseModel):
    red_days: int = Field(ge=0, le=59)
    yellow_days: int = Field(ge=1, le=60)

    @model_validator(mode="after")
    def ordered_thresholds(self) -> "SettingsUpdate":
        if self.yellow_days <= self.red_days:
            raise ValueError("Yellow threshold must be greater than red threshold")
        return self
