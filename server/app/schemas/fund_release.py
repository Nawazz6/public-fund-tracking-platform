import re
import uuid
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.enums import (
    FundReleaseStatus,
    MilestoneStatus,
    OfficerRecommendation,
    ProjectCurrency,
    ProjectStatus,
)
from app.schemas.document import DocumentResponse
from app.schemas.project import ProjectActorSummary

_TX_HASH_PATTERN = re.compile(r"^0x[a-fA-F0-9]{64}$")


class FundReleaseCreateRequest(BaseModel):
    milestone_id: uuid.UUID
    requested_amount: Decimal = Field(
        ..., gt=Decimal("0"), max_digits=18, decimal_places=2
    )
    tx_hash: str = Field(..., min_length=66, max_length=66)
    document_ids: list[uuid.UUID] = Field(..., min_length=1, max_length=10)

    @field_validator("tx_hash", mode="before")
    @classmethod
    def normalize_tx_hash_field(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()
        return value

    @field_validator("tx_hash")
    @classmethod
    def validate_tx_hash_hex(cls, value: str) -> str:
        if not _TX_HASH_PATTERN.match(value):
            raise ValueError(
                "Transaction hash must be a 0x-prefixed 64-character hexadecimal string."
            )
        return value.lower()


class FundReleaseVerifyRequest(BaseModel):
    recommendation: OfficerRecommendation
    report_document_id: uuid.UUID
    notes: str | None = Field(default=None, max_length=4000)

    @field_validator("notes", mode="before")
    @classmethod
    def strip_optional_notes(cls, value: object) -> object:
        if isinstance(value, str):
            cleaned = value.strip()
            return cleaned if cleaned else None
        return value

    @model_validator(mode="after")
    def require_notes_when_rejected(self) -> "FundReleaseVerifyRequest":
        if self.recommendation == OfficerRecommendation.REJECTED and not self.notes:
            raise ValueError(
                "Inspection notes are required when recommending rejection."
            )
        return self


class FundReleaseRejectRequest(BaseModel):
    reason: str = Field(..., min_length=5, max_length=4000)

    @field_validator("reason", mode="before")
    @classmethod
    def strip_reason(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()
        return value


class FundReleaseProjectSummary(BaseModel):
    id: uuid.UUID
    on_chain_id: int | None = None
    project_code: str
    name: str
    currency: ProjectCurrency
    status: ProjectStatus
    assigned_officer_id: uuid.UUID | None = None


class FundReleaseMilestoneSummary(BaseModel):
    id: uuid.UUID
    on_chain_id: int | None = None
    name: str
    budget_portion: Decimal
    disbursed_amount: Decimal
    remaining_budget: Decimal
    status: MilestoneStatus


class FundReleaseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    on_chain_id: int | None = None
    project_id: uuid.UUID
    milestone_id: uuid.UUID
    contractor_id: uuid.UUID
    contractor_wallet: str
    requested_amount: Decimal
    approved_amount: Decimal
    status: FundReleaseStatus
    officer_recommendation: OfficerRecommendation | None = None
    officer_notes: str | None = None
    rejection_reason: str | None = None
    tx_hash: str | None = None
    created_at: datetime
    verified_at: datetime | None = None
    decided_at: datetime | None = None
    contractor: ProjectActorSummary | None = None
    project: FundReleaseProjectSummary | None = None
    milestone: FundReleaseMilestoneSummary | None = None
    evidence_documents: list[DocumentResponse] = Field(default_factory=list)
    officer_report_document: DocumentResponse | None = None


class FundReleaseListResponse(BaseModel):
    items: list[FundReleaseResponse]
    total: int
    page: int
    page_size: int
