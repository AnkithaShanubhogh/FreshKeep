"""Self-registration and shop/store profile fields.

Revision ID: 0003_registration_store_profile
Revises: 0002_food_donations
Create Date: 2027-01-02
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0003_registration_store_profile"
down_revision: Union[str, None] = "0002_food_donations"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "settings",
        sa.Column("business_name", sa.String(length=160), nullable=False, server_default="Rao General Store"),
    )
    op.add_column(
        "settings",
        sa.Column("store_type", sa.String(length=30), nullable=False, server_default="grocery"),
    )
    op.add_column("settings", sa.Column("city", sa.String(length=120), nullable=True))
    op.execute("UPDATE settings SET city = 'Udupi' WHERE city IS NULL")
    op.create_check_constraint(
        "ck_settings_store_type",
        "settings",
        "store_type IN ('produce', 'grocery', 'restaurant')",
    )


def downgrade() -> None:
    op.drop_constraint("ck_settings_store_type", "settings", type_="check")
    op.drop_column("settings", "city")
    op.drop_column("settings", "store_type")
    op.drop_column("settings", "business_name")
