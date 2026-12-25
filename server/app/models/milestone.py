import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Numeric,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.session import Base
from app.models.enums import MilestoneStatus

_MILESTONE_STATUS_VALUES = ", ".join(f"'{s.value}'" for s in MilestoneStatus)


class Milestone(Base):
    __tablename__ = "milestones"
    __table_args__ = (
        CheckConstraint("budget_portion > 0", name="budget_portion_positive"),
        CheckConstraint("disbursed_amount >= 0", name="disbursed_amount_non_negative"),
        CheckConstraint(f"status IN ({_MILESTONE_STATUS_VALUES})", name="valid_status"),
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
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    deliverable_description: Mapped[str] = mapped_column(Text, nullable=False)
    budget_portion: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    disbursed_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2),
        nullable=False,
        default=Decimal("0.00"),
        server_default=text("0"),
    )
    due_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    status: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default=MilestoneStatus.ACTIVE.value,
        server_default=text("'Active'"),
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    missed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    project = relationship("Project", back_populates="milestones")
    progress_entries = relationship(
        "ProjectProgress", back_populates="milestone", cascade="all, delete-orphan"
    )
    fund_releases = relationship(
        "FundRelease", back_populates="milestone", cascade="all, delete-orphan"
    )
