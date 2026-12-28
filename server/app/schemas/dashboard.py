"""One response per role, so a dashboard can never carry another role's data (FRD §24)."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel

from app.models.enums import (
    FundReleaseStatus,
    MilestoneStatus,
    OfficerRecommendation,
    ProjectCurrency,
    ProjectStatus,
    UserRole,
)
from app.schemas.ai_risk import AI_DISCLAIMER, AIFlagSummary
from app.schemas.investigation import EscalationSummary, FindingListItem


class DashboardProject(BaseModel):
    id: uuid.UUID
    project_code: str
    name: str
    status: ProjectStatus
    currency: ProjectCurrency
    total_budget: Decimal
    released_amount: Decimal
    financial_utilization_pct: float
    physical_progress_pct: float
    overdue_milestone_count: int


class GovernmentProject(DashboardProject):
    """AI results are only for the Government Admin and the Auditor."""

    latest_risk_score: int | None
    active_flag_count: int
    highest_active_score: int | None
    highest_active_severity: Literal["LOW", "MEDIUM", "HIGH"] | None


class DashboardMilestone(BaseModel):
    id: uuid.UUID
    name: str
    project_id: uuid.UUID
    project_name: str
    due_date: date
    status: MilestoneStatus
    # Negative when the due date is still ahead
    days_overdue: int


class DashboardRelease(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    project_name: str
    milestone_id: uuid.UUID
    milestone_name: str
    currency: ProjectCurrency
    requested_amount: Decimal
    status: FundReleaseStatus
    contractor_name: str
    officer_recommendation: OfficerRecommendation | None
    rejection_reason: str | None
    created_at: datetime


class CurrencyTotal(BaseModel):
    currency: ProjectCurrency
    total_budget: Decimal
    allocated_budget: Decimal
    released_amount: Decimal


class GovernmentDashboard(BaseModel):
    active_project_count: int
    pending_approval_count: int
    active_flag_count: int
    overdue_milestone_count: int
    open_escalation_count: int
    totals: list[CurrencyTotal]
    projects: list[GovernmentProject]
    pending_approvals: list[DashboardRelease]
    overdue_milestones: list[DashboardMilestone]
    disclaimer: str = AI_DISCLAIMER


class OfficerDashboard(BaseModel):
    active_project_count: int
    pending_verification_count: int
    due_soon_count: int
    overdue_milestone_count: int
    projects: list[DashboardProject]
    pending_verifications: list[DashboardRelease]
    due_soon_milestones: list[DashboardMilestone]
    overdue_milestones: list[DashboardMilestone]


class ContractorDashboard(BaseModel):
    in_progress_count: int
    approved_count: int
    rejected_count: int
    open_milestone_count: int
    recent_releases: list[DashboardRelease]
    # Rejected, and nothing newer was sent for the same milestone
    releases_to_fix: list[DashboardRelease]
    open_milestones: list[DashboardMilestone]


class SeverityCounts(BaseModel):
    low: int
    medium: int
    high: int


class AuditorDashboard(BaseModel):
    active_flag_count: int
    open_escalation_count: int
    finding_count: int
    severity: SeverityCounts
    flags: list[AIFlagSummary]
    escalations: list[EscalationSummary]
    findings: list[FindingListItem]
    disclaimer: str = AI_DISCLAIMER


class RoleCount(BaseModel):
    role: UserRole
    active: int
    inactive: int


class SystemStatus(BaseModel):
    database: bool
    blockchain: bool
    ai_model: bool


class PlatformDashboard(BaseModel):
    """No money, fund release or AI flag details (FRD-ADMIN-005)."""

    user_count: int
    active_user_count: int
    project_count: int
    roles: list[RoleCount]
    system: SystemStatus
