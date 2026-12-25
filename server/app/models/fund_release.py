import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.session import Base
from app.models.enums import FundReleaseStatus, OfficerRecommendation

_RELEASE_STATUS_VALUES = ", ".join(f"'{s.value}'" for s in FundReleaseStatus)
_RECOMMENDATION_VALUES = ", ".join(f"'{r.value}'" for r in OfficerRecommendation)


class FundRelease(Base):
    __tablename__ = "fund_releases"
    __table_args__ = (
        CheckConstraint("requested_amount > 0", name="requested_amount_positive"),
        CheckConstraint("approved_amount >= 0", name="approved_amount_non_negative"),
        CheckConstraint(f"status IN ({_RELEASE_STATUS_VALUES})", name="valid_status"),
        CheckConstraint(
            (
                "officer_recommendation IS NULL OR "
                f"officer_recommendation IN ({_RECOMMENDATION_VALUES})"
            ),
            name="valid_officer_recommendation",
        ),
        Index("ix_fund_releases_milestone_status", "milestone_id", "status"),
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
    milestone_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("milestones.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    contractor_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    contractor_wallet: Mapped[str] = mapped_column(String(42), nullable=False)
    requested_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    approved_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2),
        nullable=False,
        default=Decimal("0.00"),
        server_default=text("0"),
    )
    status: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default=FundReleaseStatus.PENDING.value,
        server_default=text("'Pending'"),
        index=True,
    )
    officer_recommendation: Mapped[str | None] = mapped_column(
        String(30), nullable=True
    )
    officer_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    tx_hash: Mapped[str | None] = mapped_column(String(66), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    decided_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    milestone = relationship("Milestone", back_populates="fund_releases")
    contractor = relationship("User", foreign_keys=[contractor_id])
