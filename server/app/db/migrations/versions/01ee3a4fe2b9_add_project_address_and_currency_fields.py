"""add project address and currency fields

Revision ID: 01ee3a4fe2b9
Revises: bc7ca7975e75
Create Date: 2026-12-26 23:11:40.865517
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = '01ee3a4fe2b9'
down_revision: str | Sequence[str] | None = 'bc7ca7975e75'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "projects",
        sa.Column("state", sa.String(length=100), server_default=sa.text("''"), nullable=False),
    )
    op.add_column(
        "projects",
        sa.Column("city", sa.String(length=100), server_default=sa.text("''"), nullable=False),
    )
    op.add_column(
        "projects",
        sa.Column("site_address", sa.Text(), server_default=sa.text("''"), nullable=False),
    )
    op.add_column(
        "projects",
        sa.Column(
            "currency",
            sa.String(length=3),
            server_default=sa.text("'INR'"),
            nullable=False,
        ),
    )
    op.create_check_constraint(
        "ck_projects_valid_currency",
        "projects",
        "currency IN ('INR', 'USD')",
    )
    op.create_index(op.f("ix_projects_state"), "projects", ["state"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_projects_state"), table_name="projects")
    op.drop_constraint("ck_projects_valid_currency", "projects", type_="check")
    op.drop_column("projects", "currency")
    op.drop_column("projects", "site_address")
    op.drop_column("projects", "city")
    op.drop_column("projects", "state")
