"""add public audit summary fields

Revision ID: 7c1e5d2a9f40
Revises: 01ee3a4fe2b9
Create Date: 2026-12-28 20:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = '7c1e5d2a9f40'
down_revision: str | Sequence[str] | None = '01ee3a4fe2b9'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("audit_findings", sa.Column("public_summary", sa.Text(), nullable=True))
    op.add_column(
        "audit_findings", sa.Column("published_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("audit_findings", sa.Column("published_by", sa.UUID(), nullable=True))
    op.create_foreign_key(
        op.f("fk_audit_findings_published_by_users"),
        "audit_findings",
        "users",
        ["published_by"],
        ["id"],
    )
    op.create_check_constraint(
        op.f("ck_audit_findings_published_has_summary"),
        "audit_findings",
        "NOT is_published OR public_summary IS NOT NULL",
    )


def downgrade() -> None:
    # Without its approved summary a finding must not stay public
    op.execute("UPDATE audit_findings SET is_published = false")
    op.drop_constraint(
        op.f("ck_audit_findings_published_has_summary"), "audit_findings", type_="check"
    )
    op.drop_constraint(
        op.f("fk_audit_findings_published_by_users"), "audit_findings", type_="foreignkey"
    )
    op.drop_column("audit_findings", "published_by")
    op.drop_column("audit_findings", "published_at")
    op.drop_column("audit_findings", "public_summary")
