"""NGO directory, food donations and NGO accounts.

Revision ID: 0002_food_donations
Revises: 0001_initial
Create Date: 2027-01-02
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0002_food_donations"
down_revision: Union[str, None] = "0001_initial"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "ngos",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("contact_person", sa.String(length=120), nullable=False),
        sa.Column("phone", sa.String(length=30), nullable=False),
        sa.Column("email", sa.String(length=160), nullable=True),
        sa.Column("address_line", sa.String(length=255), nullable=False),
        sa.Column("area", sa.String(length=120), nullable=True),
        sa.Column("city", sa.String(length=120), nullable=False),
        sa.Column("district", sa.String(length=120), nullable=True),
        sa.Column("state", sa.String(length=120), nullable=False),
        sa.Column("pincode", sa.String(length=10), nullable=True),
        sa.Column("latitude", sa.Numeric(9, 6), nullable=True),
        sa.Column("longitude", sa.Numeric(9, 6), nullable=True),
        sa.Column("accepted_food_types", sa.String(length=200), nullable=False),
        sa.Column("pickup_hours", sa.String(length=160), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("accepting_donations", sa.Boolean(), nullable=False),
        sa.Column("is_verified", sa.Boolean(), nullable=False),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("latitude IS NULL OR (latitude >= -90 AND latitude <= 90)", name="ck_ngos_latitude"),
        sa.CheckConstraint("longitude IS NULL OR (longitude >= -180 AND longitude <= 180)", name="ck_ngos_longitude"),
    )
    op.create_index("ix_ngos_city_pincode", "ngos", ["city", "pincode"])

    op.add_column("users", sa.Column("ngo_id", sa.Integer(), nullable=True))
    op.create_foreign_key("fk_users_ngo_id", "users", "ngos", ["ngo_id"], ["id"], ondelete="RESTRICT")
    op.create_index("ix_users_ngo_id", "users", ["ngo_id"], unique=True)
    op.drop_constraint("ck_users_role", "users", type_="check")
    op.create_check_constraint("ck_users_role", "users", "role IN ('owner', 'staff', 'ngo')")
    op.create_check_constraint(
        "ck_users_role_ngo",
        "users",
        "(role = 'ngo' AND ngo_id IS NOT NULL) OR (role <> 'ngo' AND ngo_id IS NULL)",
    )

    op.add_column("products", sa.Column("is_food", sa.Boolean(), nullable=False, server_default=sa.true()))

    op.create_table(
        "donations",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("source", sa.String(length=20), nullable=False),
        sa.Column("batch_id", sa.Integer(), sa.ForeignKey("batches.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("ngo_id", sa.Integer(), sa.ForeignKey("ngos.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("food_name", sa.String(length=180), nullable=False),
        sa.Column("brand", sa.String(length=120), nullable=True),
        sa.Column("food_type", sa.String(length=20), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("unit", sa.String(length=20), nullable=False),
        sa.Column("best_before_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("pickup_window_start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("pickup_window_end", sa.DateTime(timezone=True), nullable=False),
        sa.Column("pickup_address", sa.String(length=300), nullable=False),
        sa.Column("contact_name", sa.String(length=120), nullable=True),
        sa.Column("contact_phone", sa.String(length=30), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("safety_confirmed", sa.Boolean(), nullable=False),
        sa.Column("estimated_value", sa.Numeric(12, 2), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("decline_reason", sa.String(length=300), nullable=True),
        sa.Column("pickup_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("scheduled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("scheduled_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("declined_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("declined_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("cancelled_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("source IN ('batch', 'prepared')", name="ck_donations_source"),
        sa.CheckConstraint(
            "status IN ('requested', 'scheduled', 'completed', 'declined', 'cancelled')",
            name="ck_donations_status",
        ),
        sa.CheckConstraint(
            "food_type IN ('packaged', 'cooked', 'bakery', 'produce', 'dairy', 'other')",
            name="ck_donations_food_type",
        ),
        sa.CheckConstraint("unit IN ('units', 'packs', 'meals', 'kg')", name="ck_donations_unit"),
        sa.CheckConstraint("quantity > 0", name="ck_donations_qty"),
        sa.CheckConstraint(
            "(source = 'batch' AND batch_id IS NOT NULL) OR (source = 'prepared' AND batch_id IS NULL)",
            name="ck_donations_source_batch",
        ),
        sa.CheckConstraint("pickup_window_end > pickup_window_start", name="ck_donations_window"),
        sa.CheckConstraint("estimated_value IS NULL OR estimated_value >= 0", name="ck_donations_value"),
    )
    op.create_index("ix_donations_batch_id", "donations", ["batch_id"])
    op.create_index("ix_donations_ngo_id", "donations", ["ngo_id"])
    op.create_index("ix_donations_ngo_status", "donations", ["ngo_id", "status"])
    op.create_index("ix_donations_created_at", "donations", ["created_at"])

    op.create_table(
        "donation_events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "donation_id",
            sa.Integer(),
            sa.ForeignKey("donations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("action", sa.String(length=30), nullable=False),
        sa.Column("actor_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("actor_name", sa.String(length=120), nullable=True),
        sa.Column("note", sa.String(length=300), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_donation_events_donation_id", "donation_events", ["donation_id"])


def downgrade() -> None:
    op.drop_index("ix_donation_events_donation_id", table_name="donation_events")
    op.drop_table("donation_events")
    op.drop_index("ix_donations_created_at", table_name="donations")
    op.drop_index("ix_donations_ngo_status", table_name="donations")
    op.drop_index("ix_donations_ngo_id", table_name="donations")
    op.drop_index("ix_donations_batch_id", table_name="donations")
    op.drop_table("donations")
    op.drop_column("products", "is_food")
    op.drop_constraint("ck_users_role_ngo", "users", type_="check")
    op.drop_constraint("ck_users_role", "users", type_="check")
    op.create_check_constraint("ck_users_role", "users", "role IN ('owner', 'staff')")
    op.drop_index("ix_users_ngo_id", table_name="users")
    op.drop_constraint("fk_users_ngo_id", "users", type_="foreignkey")
    op.drop_column("users", "ngo_id")
    op.drop_index("ix_ngos_city_pincode", table_name="ngos")
    op.drop_table("ngos")
