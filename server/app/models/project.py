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
from app.models.enums import ProjectCurrency, ProjectStatus

_PROJECT_STATUS_VALUES = ", ".join(f"'{s.value}'" for s in ProjectStatus)
_PROJECT_CURRENCY_VALUES = ", ".join(f"'{c.value}'" for c in ProjectCurrency)


class Project(Base):
    __tablename__ = "projects"
    __table_args__ = (
        CheckConstraint("total_budget > 0", name="total_budget_positive"),
        CheckConstraint("allocated_budget >= 0", name="allocated_budget_non_negative"),
        CheckConstraint("disbursed_amount >= 0", name="disbursed_amount_non_negative"),
        CheckConstraint("expected_end_date >= start_date", name="end_date_gte_start_date"),
        CheckConstraint(f"status IN ({_PROJECT_STATUS_VALUES})", name="valid_status"),
        CheckConstraint(f"currency IN ({_PROJECT_CURRENCY_VALUES})", name="valid_currency"),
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
    project_code: Mapped[str] = mapped_column(
        String(50), unique=True, nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(100), nullable=False)
    state: Mapped[str] = mapped_column(
        String(100), nullable=False, default="", server_default=text("''"), index=True
    )
    city: Mapped[str] = mapped_column(
        String(100), nullable=False, default="", server_default=text("''")
    )
    region_district: Mapped[str] = mapped_column(
        String(100), nullable=False, index=True
    )
    site_address: Mapped[str] = mapped_column(
        Text, nullable=False, default="", server_default=text("''")
    )
    currency: Mapped[str] = mapped_column(
        String(3),
        nullable=False,
        default=ProjectCurrency.INR.value,
        server_default=text("'INR'"),
    )
    total_budget: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    allocated_budget: Mapped[Decimal] = mapped_column(
        Numeric(18, 2),
        nullable=False,
        default=Decimal("0.00"),
        server_default=text("0"),
    )
    disbursed_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2),
        nullable=False,
        default=Decimal("0.00"),
        server_default=text("0"),
    )
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    expected_end_date: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default=ProjectStatus.DRAFT.value,
        server_default=text("'Draft'"),
        index=True,
    )
    assigned_officer_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True
    )
    created_by: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    assigned_officer = relationship("User", foreign_keys=[assigned_officer_id])
    creator = relationship("User", foreign_keys=[created_by])
    milestones = relationship(
        "Milestone", back_populates="project", cascade="all, delete-orphan"
    )
