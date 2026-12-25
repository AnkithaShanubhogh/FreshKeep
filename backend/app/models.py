from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("role IN ('owner', 'staff')", name="ck_users_role"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(60), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(120))
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(20), default="staff")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class Supplier(Base):
    __tablename__ = "suppliers"
    __table_args__ = (
        CheckConstraint("return_rule IN ('AFTER_EXPIRY', 'BEFORE_EXPIRY')", name="ck_suppliers_rule"),
        CheckConstraint("return_window_days >= 0 AND return_window_days <= 365", name="ck_suppliers_window"),
        CheckConstraint("refund_percentage >= 0 AND refund_percentage <= 100", name="ck_suppliers_refund"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    return_rule: Mapped[str] = mapped_column(String(20), default="AFTER_EXPIRY")
    return_window_days: Mapped[int] = mapped_column(Integer, default=0)
    refund_percentage: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=Decimal("50.00"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class Product(Base):
    __tablename__ = "products"

    id: Mapped[int] = mapped_column(primary_key=True)
    barcode: Mapped[str | None] = mapped_column(String(40), unique=True, nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(180))
    brand: Mapped[str | None] = mapped_column(String(120), nullable=True)
    category: Mapped[str | None] = mapped_column(String(120), nullable=True)
    image_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class Batch(Base):
    __tablename__ = "batches"
    __table_args__ = (
        CheckConstraint("return_rule IN ('AFTER_EXPIRY', 'BEFORE_EXPIRY')", name="ck_batches_rule"),
        CheckConstraint("quantity_received > 0", name="ck_batches_received"),
        CheckConstraint("quantity_remaining >= 0 AND quantity_remaining <= quantity_received", name="ck_batches_remaining"),
        CheckConstraint("cost_price >= 0", name="ck_batches_cost"),
        CheckConstraint("refund_percentage >= 0 AND refund_percentage <= 100", name="ck_batches_refund"),
        Index("ix_batches_expiry_date", "expiry_date"),
        Index("ix_batches_supplier_deadline", "supplier_id", "return_deadline"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="RESTRICT"), index=True)
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id", ondelete="RESTRICT"), index=True)
    quantity_received: Mapped[int] = mapped_column(Integer)
    quantity_remaining: Mapped[int] = mapped_column(Integer)
    cost_price: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    expiry_date: Mapped[date] = mapped_column(Date)
    return_rule: Mapped[str] = mapped_column(String(20))
    return_window_days: Mapped[int] = mapped_column(Integer)
    refund_percentage: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    return_deadline: Mapped[date] = mapped_column(Date)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    product: Mapped[Product] = relationship(lazy="joined")
    supplier: Mapped[Supplier] = relationship(lazy="joined")
    creator: Mapped[User] = relationship(foreign_keys=[created_by], lazy="joined")


class SupplierReturn(Base):
    __tablename__ = "returns"
    __table_args__ = (
        CheckConstraint("status IN ('draft', 'sent', 'refunded', 'cancelled')", name="ck_returns_status"),
        CheckConstraint("actual_refund_amount IS NULL OR actual_refund_amount >= 0", name="ck_returns_actual"),
        Index("ix_returns_supplier_status", "supplier_id", "status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id", ondelete="RESTRICT"), index=True)
    status: Mapped[str] = mapped_column(String(20), default="draft")
    expected_refund: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    actual_refund_amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    sent_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    refunded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    refunded_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    supplier: Mapped[Supplier] = relationship(lazy="joined")
    creator: Mapped[User] = relationship(foreign_keys=[created_by], lazy="joined")
    sent_by_user: Mapped[User | None] = relationship(foreign_keys=[sent_by], lazy="joined")
    refunded_by_user: Mapped[User | None] = relationship(foreign_keys=[refunded_by], lazy="joined")
    items: Mapped[list["ReturnItem"]] = relationship(
        back_populates="supplier_return", cascade="all, delete-orphan", order_by="ReturnItem.id", lazy="selectin"
    )


class ReturnItem(Base):
    __tablename__ = "return_items"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_return_items_qty"),
        UniqueConstraint("return_id", "batch_id", name="uq_return_items_return_batch"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    return_id: Mapped[int] = mapped_column(ForeignKey("returns.id", ondelete="CASCADE"), index=True)
    batch_id: Mapped[int] = mapped_column(ForeignKey("batches.id", ondelete="RESTRICT"), index=True)
    quantity: Mapped[int] = mapped_column(Integer)
    unit_cost: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    refund_percentage: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    expected_refund: Mapped[Decimal] = mapped_column(Numeric(12, 2))

    supplier_return: Mapped[SupplierReturn] = relationship(back_populates="items")
    batch: Mapped[Batch] = relationship(lazy="joined")


class Alert(Base):
    __tablename__ = "alerts"
    __table_args__ = (
        CheckConstraint("type IN ('expiry', 'return_deadline')", name="ck_alerts_type"),
        CheckConstraint("severity IN ('yellow', 'red')", name="ck_alerts_severity"),
        UniqueConstraint("user_id", "dedupe_key", name="uq_alerts_user_dedupe"),
        Index("ix_alerts_user_read", "user_id", "read_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    batch_id: Mapped[int] = mapped_column(ForeignKey("batches.id", ondelete="CASCADE"), index=True)
    type: Mapped[str] = mapped_column(String(30))
    severity: Mapped[str] = mapped_column(String(10))
    due_date: Mapped[date] = mapped_column(Date)
    dedupe_key: Mapped[str] = mapped_column(String(120))
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    user: Mapped[User] = relationship(lazy="joined")
    batch: Mapped[Batch] = relationship(lazy="joined")


class WasteLog(Base):
    __tablename__ = "waste_logs"
    __table_args__ = (
        CheckConstraint("waste_type IN ('expired', 'damaged', 'surplus')", name="ck_waste_type"),
        CheckConstraint("quantity > 0", name="ck_waste_qty"),
        CheckConstraint("unit_cost >= 0", name="ck_waste_cost"),
        CheckConstraint("loss_amount >= 0", name="ck_waste_loss"),
        Index("ix_waste_logs_created_at", "created_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    batch_id: Mapped[int] = mapped_column(ForeignKey("batches.id", ondelete="RESTRICT"), index=True)
    waste_type: Mapped[str] = mapped_column(String(20))
    quantity: Mapped[int] = mapped_column(Integer)
    unit_cost: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    loss_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    logged_by: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    batch: Mapped[Batch] = relationship(lazy="joined")
    user: Mapped[User] = relationship(lazy="joined")


class Setting(Base):
    __tablename__ = "settings"
    __table_args__ = (
        CheckConstraint("id = 1", name="ck_settings_singleton"),
        CheckConstraint("red_days >= 0", name="ck_settings_red"),
        CheckConstraint("yellow_days > red_days AND yellow_days <= 60", name="ck_settings_yellow"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    red_days: Mapped[int] = mapped_column(Integer, default=3)
    yellow_days: Mapped[int] = mapped_column(Integer, default=7)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
