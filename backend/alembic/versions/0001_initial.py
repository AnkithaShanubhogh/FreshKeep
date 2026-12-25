"""Initial ExpiryGuard schema (nine tables).

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-25
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0001_initial"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("username", sa.String(length=60), nullable=False),
        sa.Column("full_name", sa.String(length=120), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("role", sa.String(length=20), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("role IN ('owner', 'staff')", name="ck_users_role"),
    )
    op.create_index("ix_users_username", "users", ["username"], unique=True)

    op.create_table(
        "suppliers",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(length=120), nullable=False, unique=True),
        sa.Column("phone", sa.String(length=30), nullable=True),
        sa.Column("return_rule", sa.String(length=20), nullable=False),
        sa.Column("return_window_days", sa.Integer(), nullable=False),
        sa.Column("refund_percentage", sa.Numeric(5, 2), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("return_rule IN ('AFTER_EXPIRY', 'BEFORE_EXPIRY')", name="ck_suppliers_rule"),
        sa.CheckConstraint("return_window_days >= 0 AND return_window_days <= 365", name="ck_suppliers_window"),
        sa.CheckConstraint("refund_percentage >= 0 AND refund_percentage <= 100", name="ck_suppliers_refund"),
    )

    op.create_table(
        "products",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("barcode", sa.String(length=40), nullable=True),
        sa.Column("name", sa.String(length=180), nullable=False),
        sa.Column("brand", sa.String(length=120), nullable=True),
        sa.Column("category", sa.String(length=120), nullable=True),
        sa.Column("image_url", sa.String(length=500), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_products_barcode", "products", ["barcode"], unique=True)

    op.create_table(
        "batches",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("product_id", sa.Integer(), sa.ForeignKey("products.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("supplier_id", sa.Integer(), sa.ForeignKey("suppliers.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("quantity_received", sa.Integer(), nullable=False),
        sa.Column("quantity_remaining", sa.Integer(), nullable=False),
        sa.Column("cost_price", sa.Numeric(12, 2), nullable=False),
        sa.Column("expiry_date", sa.Date(), nullable=False),
        sa.Column("return_rule", sa.String(length=20), nullable=False),
        sa.Column("return_window_days", sa.Integer(), nullable=False),
        sa.Column("refund_percentage", sa.Numeric(5, 2), nullable=False),
        sa.Column("return_deadline", sa.Date(), nullable=False),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("return_rule IN ('AFTER_EXPIRY', 'BEFORE_EXPIRY')", name="ck_batches_rule"),
        sa.CheckConstraint("quantity_received > 0", name="ck_batches_received"),
        sa.CheckConstraint(
            "quantity_remaining >= 0 AND quantity_remaining <= quantity_received", name="ck_batches_remaining"
        ),
        sa.CheckConstraint("cost_price >= 0", name="ck_batches_cost"),
        sa.CheckConstraint("refund_percentage >= 0 AND refund_percentage <= 100", name="ck_batches_refund"),
    )
    op.create_index("ix_batches_product_id", "batches", ["product_id"])
    op.create_index("ix_batches_supplier_id", "batches", ["supplier_id"])
    op.create_index("ix_batches_expiry_date", "batches", ["expiry_date"])
    op.create_index("ix_batches_supplier_deadline", "batches", ["supplier_id", "return_deadline"])

    op.create_table(
        "returns",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("supplier_id", sa.Integer(), sa.ForeignKey("suppliers.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("expected_refund", sa.Numeric(12, 2), nullable=False),
        sa.Column("actual_refund_amount", sa.Numeric(12, 2), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("sent_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("refunded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("refunded_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("status IN ('draft', 'sent', 'refunded', 'cancelled')", name="ck_returns_status"),
        sa.CheckConstraint("actual_refund_amount IS NULL OR actual_refund_amount >= 0", name="ck_returns_actual"),
    )
    op.create_index("ix_returns_supplier_id", "returns", ["supplier_id"])
    op.create_index("ix_returns_supplier_status", "returns", ["supplier_id", "status"])

    op.create_table(
        "return_items",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("return_id", sa.Integer(), sa.ForeignKey("returns.id", ondelete="CASCADE"), nullable=False),
        sa.Column("batch_id", sa.Integer(), sa.ForeignKey("batches.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("unit_cost", sa.Numeric(12, 2), nullable=False),
        sa.Column("refund_percentage", sa.Numeric(5, 2), nullable=False),
        sa.Column("expected_refund", sa.Numeric(12, 2), nullable=False),
        sa.CheckConstraint("quantity > 0", name="ck_return_items_qty"),
        sa.UniqueConstraint("return_id", "batch_id", name="uq_return_items_return_batch"),
    )
    op.create_index("ix_return_items_return_id", "return_items", ["return_id"])
    op.create_index("ix_return_items_batch_id", "return_items", ["batch_id"])

    op.create_table(
        "alerts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("batch_id", sa.Integer(), sa.ForeignKey("batches.id", ondelete="CASCADE"), nullable=False),
        sa.Column("type", sa.String(length=30), nullable=False),
        sa.Column("severity", sa.String(length=10), nullable=False),
        sa.Column("due_date", sa.Date(), nullable=False),
        sa.Column("dedupe_key", sa.String(length=120), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("type IN ('expiry', 'return_deadline')", name="ck_alerts_type"),
        sa.CheckConstraint("severity IN ('yellow', 'red')", name="ck_alerts_severity"),
        sa.UniqueConstraint("user_id", "dedupe_key", name="uq_alerts_user_dedupe"),
    )
    op.create_index("ix_alerts_user_id", "alerts", ["user_id"])
    op.create_index("ix_alerts_batch_id", "alerts", ["batch_id"])
    op.create_index("ix_alerts_user_read", "alerts", ["user_id", "read_at"])

    op.create_table(
        "waste_logs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("batch_id", sa.Integer(), sa.ForeignKey("batches.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("waste_type", sa.String(length=20), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("unit_cost", sa.Numeric(12, 2), nullable=False),
        sa.Column("loss_amount", sa.Numeric(12, 2), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("logged_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("waste_type IN ('expired', 'damaged', 'surplus')", name="ck_waste_type"),
        sa.CheckConstraint("quantity > 0", name="ck_waste_qty"),
        sa.CheckConstraint("unit_cost >= 0", name="ck_waste_cost"),
        sa.CheckConstraint("loss_amount >= 0", name="ck_waste_loss"),
    )
    op.create_index("ix_waste_logs_batch_id", "waste_logs", ["batch_id"])
    op.create_index("ix_waste_logs_created_at", "waste_logs", ["created_at"])

    op.create_table(
        "settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("red_days", sa.Integer(), nullable=False),
        sa.Column("yellow_days", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.CheckConstraint("id = 1", name="ck_settings_singleton"),
        sa.CheckConstraint("red_days >= 0", name="ck_settings_red"),
        sa.CheckConstraint("yellow_days > red_days AND yellow_days <= 60", name="ck_settings_yellow"),
    )


def downgrade() -> None:
    op.drop_table("settings")
    op.drop_index("ix_waste_logs_created_at", table_name="waste_logs")
    op.drop_index("ix_waste_logs_batch_id", table_name="waste_logs")
    op.drop_table("waste_logs")
    op.drop_index("ix_alerts_user_read", table_name="alerts")
    op.drop_index("ix_alerts_batch_id", table_name="alerts")
    op.drop_index("ix_alerts_user_id", table_name="alerts")
    op.drop_table("alerts")
    op.drop_index("ix_return_items_batch_id", table_name="return_items")
    op.drop_index("ix_return_items_return_id", table_name="return_items")
    op.drop_table("return_items")
    op.drop_index("ix_returns_supplier_status", table_name="returns")
    op.drop_index("ix_returns_supplier_id", table_name="returns")
    op.drop_table("returns")
    op.drop_index("ix_batches_supplier_deadline", table_name="batches")
    op.drop_index("ix_batches_expiry_date", table_name="batches")
    op.drop_index("ix_batches_supplier_id", table_name="batches")
    op.drop_index("ix_batches_product_id", table_name="batches")
    op.drop_table("batches")
    op.drop_index("ix_products_barcode", table_name="products")
    op.drop_table("products")
    op.drop_table("suppliers")
    op.drop_index("ix_users_username", table_name="users")
    op.drop_table("users")
