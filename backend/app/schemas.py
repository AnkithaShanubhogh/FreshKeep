import re
from datetime import date, datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

FoodType = Literal["packaged", "cooked", "bakery", "produce", "dairy", "other"]
DonationUnit = Literal["units", "packs", "meals", "kg"]
StoreType = Literal["produce", "grocery", "restaurant"]
ALL_FOOD_TYPES: list[str] = ["packaged", "cooked", "bakery", "produce", "dairy", "other"]
PHONE_RE = re.compile(r"^\+?[0-9][0-9\s\-()]{6,24}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _clean_optional(value: str | None) -> str | None:
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


def _clean_required(value: str) -> str:
    return value.strip()


def _validate_phone(value: str) -> str:
    cleaned = value.strip()
    digits = re.sub(r"\D", "", cleaned)
    if not PHONE_RE.fullmatch(cleaned) or not 7 <= len(digits) <= 15:
        raise ValueError("Enter a valid phone number (7 to 15 digits).")
    return cleaned


def _aware_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None or value.tzinfo.utcoffset(value) is None:
        raise ValueError("Date and time must include a timezone offset.")
    return value.astimezone(timezone.utc)


def _unique_food_types(value: list[str]) -> list[str]:
    seen: list[str] = []
    for item in value:
        if item not in seen:
            seen.append(item)
    if not seen:
        raise ValueError("Choose at least one accepted food type.")
    return seen


def _check_coordinate_pair(model: BaseModel) -> None:
    fields = model.model_fields_set
    lat_set = "latitude" in fields
    lng_set = "longitude" in fields
    if lat_set != lng_set:
        raise ValueError("Provide both latitude and longitude together.")
    if lat_set and ((model.latitude is None) != (model.longitude is None)):
        raise ValueError("Provide both latitude and longitude together.")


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


class RegisterRequest(BaseModel):
    """Self-service registration for a shop/restaurant owner, staff member or NGO."""

    role: Literal["owner", "staff", "ngo"]
    username: str = Field(min_length=3, max_length=40, pattern=r"^[a-zA-Z0-9._@-]+$")
    full_name: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=8, max_length=128)

    # Owner / shop profile (also accepted when a staff member signs up for a new shop).
    business_name: str | None = Field(default=None, max_length=160)
    store_type: StoreType | None = None
    city: str | None = Field(default=None, max_length=120)

    # NGO profile (required when role is "ngo").
    ngo_name: str | None = Field(default=None, max_length=160)
    phone: str | None = Field(default=None, max_length=30)
    email: str | None = Field(default=None, max_length=160)
    address_line: str | None = Field(default=None, max_length=255)
    area: str | None = Field(default=None, max_length=120)
    district: str | None = Field(default=None, max_length=120)
    state: str = Field(default="Karnataka", max_length=120)
    pincode: str | None = Field(default=None, pattern=r"^\d{6}$")
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    accepted_food_types: list[FoodType] | None = Field(default=None, max_length=6)
    pickup_hours: str | None = Field(default=None, max_length=160)
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        return value.strip().lower()

    @field_validator("full_name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Enter your full name.")
        return cleaned

    @field_validator(
        "business_name",
        "city",
        "ngo_name",
        "phone",
        "email",
        "address_line",
        "area",
        "district",
        "state",
        "pickup_hours",
        "notes",
    )
    @classmethod
    def clean_optional_text(cls, value: str | None) -> str | None:
        return _clean_optional(value)

    @field_validator("pincode", mode="before")
    @classmethod
    def clean_pincode(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip() or None
        return value

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str | None) -> str | None:
        if value is not None and not EMAIL_RE.fullmatch(value):
            raise ValueError("Enter a valid email address.")
        return value

    @field_validator("phone")
    @classmethod
    def clean_phone(cls, value: str | None) -> str | None:
        return _validate_phone(value) if value is not None else None

    @field_validator("accepted_food_types")
    @classmethod
    def unique_types(cls, value: list[str] | None) -> list[str] | None:
        return _unique_food_types(value) if value is not None else None

    @model_validator(mode="after")
    def validate_by_role(self) -> "RegisterRequest":
        if self.role == "ngo":
            missing = [
                label
                for label, value in (
                    ("ngo_name", self.ngo_name),
                    ("phone", self.phone),
                    ("address_line", self.address_line),
                    ("city", self.city),
                )
                if not value
            ]
            if missing:
                raise ValueError(f"Missing NGO details: {', '.join(missing)}.")
            _check_coordinate_pair(self)
        else:
            if not self.business_name and self.role == "owner":
                raise ValueError("Enter the shop or restaurant name.")
            if self.role == "owner" and self.store_type is None:
                raise ValueError("Choose your store type.")
        if self.latitude is None and self.longitude is not None:
            raise ValueError("Provide both latitude and longitude together.")
        if self.latitude is not None and self.longitude is None:
            raise ValueError("Provide both latitude and longitude together.")
        return self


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
    is_food: bool = True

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


class NgoCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    contact_person: str = Field(min_length=2, max_length=120)
    phone: str = Field(min_length=7, max_length=30)
    email: str | None = Field(default=None, max_length=160)
    address_line: str = Field(min_length=3, max_length=255)
    area: str | None = Field(default=None, max_length=120)
    city: str = Field(min_length=2, max_length=120)
    district: str | None = Field(default=None, max_length=120)
    state: str = Field(default="Karnataka", max_length=120)
    pincode: str | None = Field(default=None, pattern=r"^\d{6}$")
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    accepted_food_types: list[FoodType] = Field(min_length=1, max_length=6)
    pickup_hours: str | None = Field(default=None, max_length=160)
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("name", "contact_person", "address_line", "city", "state")
    @classmethod
    def clean_required(cls, value: str) -> str:
        return _clean_required(value)

    @field_validator("area", "district", "email", "pickup_hours", "notes")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _clean_optional(value)

    @field_validator("phone")
    @classmethod
    def clean_phone(cls, value: str) -> str:
        return _validate_phone(value)

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str | None) -> str | None:
        if value is not None and not EMAIL_RE.fullmatch(value):
            raise ValueError("Enter a valid email address.")
        return value

    @field_validator("pincode", mode="before")
    @classmethod
    def clean_pincode(cls, value: object) -> object:
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @field_validator("accepted_food_types")
    @classmethod
    def unique_types(cls, value: list[str]) -> list[str]:
        return _unique_food_types(value)

    @model_validator(mode="after")
    def coordinates_pair(self) -> "NgoCreate":
        _check_coordinate_pair(self)
        return self


class NgoUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    contact_person: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = Field(default=None, min_length=7, max_length=30)
    email: str | None = Field(default=None, max_length=160)
    address_line: str | None = Field(default=None, min_length=3, max_length=255)
    area: str | None = Field(default=None, max_length=120)
    city: str | None = Field(default=None, min_length=2, max_length=120)
    district: str | None = Field(default=None, max_length=120)
    state: str | None = Field(default=None, max_length=120)
    pincode: str | None = Field(default=None, pattern=r"^\d{6}$")
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    accepted_food_types: list[FoodType] | None = Field(default=None, min_length=1, max_length=6)
    pickup_hours: str | None = Field(default=None, max_length=160)
    notes: str | None = Field(default=None, max_length=500)
    is_active: bool | None = None
    is_verified: bool | None = None
    accepting_donations: bool | None = None

    @field_validator("name", "contact_person", "address_line", "city", "state")
    @classmethod
    def clean_required(cls, value: str | None) -> str | None:
        return _clean_required(value) if value is not None else None

    @field_validator("area", "district", "email", "pickup_hours", "notes")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _clean_optional(value)

    @field_validator("phone")
    @classmethod
    def clean_phone(cls, value: str | None) -> str | None:
        return _validate_phone(value) if value is not None else None

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str | None) -> str | None:
        if value is not None and not EMAIL_RE.fullmatch(value):
            raise ValueError("Enter a valid email address.")
        return value

    @field_validator("pincode", mode="before")
    @classmethod
    def clean_pincode(cls, value: object) -> object:
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @field_validator("accepted_food_types")
    @classmethod
    def unique_types(cls, value: list[str] | None) -> list[str] | None:
        return _unique_food_types(value) if value is not None else None

    @model_validator(mode="after")
    def coordinates_pair(self) -> "NgoUpdate":
        _check_coordinate_pair(self)
        return self


class NgoProfileUpdate(BaseModel):
    contact_person: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = Field(default=None, min_length=7, max_length=30)
    email: str | None = Field(default=None, max_length=160)
    address_line: str | None = Field(default=None, min_length=3, max_length=255)
    area: str | None = Field(default=None, max_length=120)
    city: str | None = Field(default=None, min_length=2, max_length=120)
    district: str | None = Field(default=None, max_length=120)
    state: str | None = Field(default=None, max_length=120)
    pincode: str | None = Field(default=None, pattern=r"^\d{6}$")
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    accepted_food_types: list[FoodType] | None = Field(default=None, min_length=1, max_length=6)
    pickup_hours: str | None = Field(default=None, max_length=160)
    notes: str | None = Field(default=None, max_length=500)
    accepting_donations: bool | None = None

    @field_validator("contact_person", "address_line", "city", "state")
    @classmethod
    def clean_required(cls, value: str | None) -> str | None:
        return _clean_required(value) if value is not None else None

    @field_validator("area", "district", "email", "pickup_hours", "notes")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _clean_optional(value)

    @field_validator("phone")
    @classmethod
    def clean_phone(cls, value: str | None) -> str | None:
        return _validate_phone(value) if value is not None else None

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str | None) -> str | None:
        if value is not None and not EMAIL_RE.fullmatch(value):
            raise ValueError("Enter a valid email address.")
        return value

    @field_validator("pincode", mode="before")
    @classmethod
    def clean_pincode(cls, value: object) -> object:
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @field_validator("accepted_food_types")
    @classmethod
    def unique_types(cls, value: list[str] | None) -> list[str] | None:
        return _unique_food_types(value) if value is not None else None

    @model_validator(mode="after")
    def coordinates_pair(self) -> "NgoProfileUpdate":
        _check_coordinate_pair(self)
        return self


class NgoAccountCreate(BaseModel):
    username: str = Field(min_length=3, max_length=40, pattern=r"^[a-zA-Z0-9._@-]+$")
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        return value.strip().lower()

    @field_validator("full_name")
    @classmethod
    def clean_name(cls, value: str | None) -> str | None:
        return _clean_optional(value)


class DonationCreate(BaseModel):
    source: Literal["batch", "prepared"]
    batch_id: int | None = Field(default=None, ge=1)
    ngo_id: int = Field(ge=1)
    food_name: str | None = Field(default=None, max_length=180)
    brand: str | None = Field(default=None, max_length=120)
    food_type: FoodType | None = None
    quantity: int = Field(ge=1, le=1_000_000)
    unit: DonationUnit | None = None
    best_before_at: datetime | None = None
    pickup_window_start: datetime
    pickup_window_end: datetime
    pickup_address: str = Field(min_length=3, max_length=300)
    contact_name: str | None = Field(default=None, max_length=120)
    contact_phone: str = Field(min_length=7, max_length=30)
    notes: str | None = Field(default=None, max_length=500)
    safety_confirmed: bool = False

    @field_validator("food_name", "brand", "contact_name", "notes")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _clean_optional(value)

    @field_validator("pickup_address")
    @classmethod
    def clean_address(cls, value: str) -> str:
        return _clean_required(value)

    @field_validator("contact_phone")
    @classmethod
    def clean_phone(cls, value: str) -> str:
        return _validate_phone(value)

    @field_validator("best_before_at", "pickup_window_start", "pickup_window_end")
    @classmethod
    def aware(cls, value: datetime | None) -> datetime | None:
        return _aware_utc(value)


class DonationAction(BaseModel):
    action: Literal["schedule", "complete", "cancel", "reassign"]
    pickup_at: datetime | None = None
    ngo_id: int | None = Field(default=None, ge=1)
    note: str | None = Field(default=None, max_length=300)

    @field_validator("pickup_at")
    @classmethod
    def aware(cls, value: datetime | None) -> datetime | None:
        return _aware_utc(value)

    @field_validator("note")
    @classmethod
    def clean_note(cls, value: str | None) -> str | None:
        return _clean_optional(value)


class NgoDonationAction(BaseModel):
    action: Literal["accept", "decline", "complete"]
    pickup_at: datetime | None = None
    note: str | None = Field(default=None, max_length=300)

    @field_validator("pickup_at")
    @classmethod
    def aware(cls, value: datetime | None) -> datetime | None:
        return _aware_utc(value)

    @field_validator("note")
    @classmethod
    def clean_note(cls, value: str | None) -> str | None:
        return _clean_optional(value)


class SettingsUpdate(BaseModel):
    red_days: int = Field(ge=0, le=59)
    yellow_days: int = Field(ge=1, le=60)
    business_name: str | None = Field(default=None, min_length=2, max_length=160)
    store_type: StoreType | None = None
    city: str | None = Field(default=None, max_length=120)

    @field_validator("business_name", "city")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _clean_optional(value)

    @model_validator(mode="after")
    def ordered_thresholds(self) -> "SettingsUpdate":
        if self.yellow_days <= self.red_days:
            raise ValueError("Yellow threshold must be greater than red threshold")
        if self.business_name is not None and len(self.business_name.strip()) < 2:
            raise ValueError("Enter the shop or restaurant name.")
        return self
