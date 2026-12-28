import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.session import Base
from app.models.enums import AuditOutcome

_OUTCOME_VALUES = ", ".join(f"'{o.value}'" for o in AuditOutcome)


class AuditFinding(Base):
    __tablename__ = "audit_findings"
    __table_args__ = (
        CheckConstraint(f"outcome IN ({_OUTCOME_VALUES})", name="valid_outcome"),
        CheckConstraint(
            "NOT is_published OR public_summary IS NOT NULL", name="published_has_summary"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()"),
    )
    on_chain_id: Mapped[int | None] = mapped_column(
        BigInteger, unique=True, nullable=True, index=True
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    flag_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("ai_flags.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    escalation_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("escalations.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    auditor_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    auditor_wallet: Mapped[str] = mapped_column(String(42), nullable=False)
    outcome: Mapped[str] = mapped_column(String(50), nullable=False)
    report_narrative: Mapped[str] = mapped_column(Text, nullable=False)
    report_ipfs_cid: Mapped[str] = mapped_column(String(100), nullable=False)
    tx_hash: Mapped[str] = mapped_column(String(66), nullable=False, index=True)
    is_published: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false"), index=True
    )
    # Written by the Government Admin; the only text about a finding that citizens can read
    public_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    published_by: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    auditor = relationship("User", foreign_keys=[auditor_id])
    publisher = relationship("User", foreign_keys=[published_by])
    project = relationship("Project")
    flag = relationship("AIFlag")
