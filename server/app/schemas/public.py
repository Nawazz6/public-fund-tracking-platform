"""Everything the public website can receive.

Each field is an explicit decision to publish it (FRD §23). Never reuse an internal schema here.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum

from pydantic import BaseModel

from app.models.enums import AuditOutcome, MilestoneStatus, ProjectCurrency


class PublicProjectStatus(StrEnum):
    """Draft projects are never public."""

    ACTIVE = "Active"
    COMPLETED = "Completed"


class PublicProject(BaseModel):
    id: uuid.UUID
    project_code: str
    name: str
    category: str
    state: str
    city: str
    region_district: str
    status: PublicProjectStatus
    currency: ProjectCurrency
    total_budget: Decimal
    released_amount: Decimal
    financial_utilization_pct: float
    physical_progress_pct: float
    overdue_milestone_count: int


class PublicProjectList(BaseModel):
    items: list[PublicProject]
    total: int
    page: int
    limit: int


class PublicMilestone(BaseModel):
    name: str
    due_date: date
    status: MilestoneStatus


class PublicProjectDetail(PublicProject):
    description: str
    site_address: str
    allocated_budget: Decimal
    milestones: list[PublicMilestone]


class PublicTimelineEvent(BaseModel):
    event_type: str
    occurred_at: datetime
    block_number: int
    amount: Decimal | None = None
    milestone_name: str | None = None
    outcome: AuditOutcome | None = None


class PublicTimeline(BaseModel):
    currency: ProjectCurrency
    items: list[PublicTimelineEvent]
    total: int
    page: int
    limit: int


class PublicProgressPoint(BaseModel):
    at: datetime
    financial_pct: float
    physical_pct: float


class PublicProgressHistory(BaseModel):
    items: list[PublicProgressPoint]


class PublicAuditSummary(BaseModel):
    outcome: AuditOutcome
    summary: str
    audited_at: datetime


class PublicAuditSummaryList(BaseModel):
    items: list[PublicAuditSummary]


class PublicCurrencyTotal(BaseModel):
    currency: ProjectCurrency
    total_budget: Decimal
    released_amount: Decimal


class PublicOverview(BaseModel):
    """Totals over every public project, plus the choices for the list filters."""

    project_count: int
    completed_count: int
    overdue_project_count: int
    totals: list[PublicCurrencyTotal]
    cities: list[str]
    regions: list[str]
    categories: list[str]
