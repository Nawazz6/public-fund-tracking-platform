import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict

from app.models.enums import AuditOutcome, InvestigationStatus, ProjectCurrency, ProjectStatus
from app.schemas.project import ProjectActorSummary

# Mandatory wherever AI risk results are shown (FRD-AI-006)
AI_DISCLAIMER = (
    "AI risk flags indicate anomalous patterns and do not establish fraud or corruption."
)


class ContributingFactor(BaseModel):
    capability: str
    name: str
    severity: str
    metric_observed: str
    narrative: str


class FlaggedProject(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_code: str
    name: str
    status: ProjectStatus


class FlaggedProjectDetail(FlaggedProject):
    category: str
    city: str
    state: str
    currency: ProjectCurrency
    total_budget: Decimal
    start_date: date
    expected_end_date: date


class LinkedFlag(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    on_chain_id: int | None
    risk_score: int
    status: InvestigationStatus


class LinkedEscalation(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    reason: str
    status: InvestigationStatus
    created_at: datetime
    escalator: ProjectActorSummary


class FindingSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    on_chain_id: int | None
    outcome: AuditOutcome
    auditor: ProjectActorSummary
    auditor_wallet: str
    report_ipfs_cid: str
    tx_hash: str
    created_at: datetime


class AIFlagSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    on_chain_id: int | None
    risk_score: int
    anomaly_types: list[str]
    contributing_factors: list[ContributingFactor]
    status: InvestigationStatus
    created_at: datetime
    project: FlaggedProject


class AIFlagDetail(AIFlagSummary):
    trigger_event_type: str
    tx_hash: str | None
    project: FlaggedProjectDetail
    escalations: list[LinkedEscalation] = []
    finding: FindingSummary | None = None
    disclaimer: str = AI_DISCLAIMER


class AIFlagListResponse(BaseModel):
    items: list[AIFlagSummary]
    total: int
    page: int
    limit: int
    disclaimer: str = AI_DISCLAIMER
