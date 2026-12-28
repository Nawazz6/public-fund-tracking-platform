import re
import uuid
from datetime import datetime
from typing import Annotated

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from app.models.enums import AuditOutcome, InvestigationStatus
from app.schemas.ai_risk import (
    FindingSummary,
    FlaggedProject,
    FlaggedProjectDetail,
    LinkedFlag,
)
from app.schemas.document import DocumentResponse
from app.schemas.project import ProjectActorSummary

_TX_HASH_PATTERN = re.compile(r"^0x[a-fA-F0-9]{64}$")

RequiredText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class EscalationCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_id: uuid.UUID
    reason: Annotated[RequiredText, Field(max_length=2000)]
    flag_id: uuid.UUID | None = None


class EscalationSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    reason: str
    status: InvestigationStatus
    created_at: datetime
    escalator: ProjectActorSummary
    project: FlaggedProject
    flag: LinkedFlag | None
    finding_id: uuid.UUID | None = None


class EscalationDetail(EscalationSummary):
    project: FlaggedProjectDetail
    finding: FindingSummary | None = None


class EscalationListResponse(BaseModel):
    items: list[EscalationSummary]
    total: int
    page: int
    limit: int


class FindingPrepareRequest(BaseModel):
    """One case (an AI flag or an escalation) and the conclusion the Auditor wants to sign."""

    model_config = ConfigDict(extra="forbid")

    flag_id: uuid.UUID | None = None
    escalation_id: uuid.UUID | None = None
    outcome: AuditOutcome
    report_narrative: Annotated[RequiredText, Field(max_length=10_000)]
    report_document_id: uuid.UUID

    @model_validator(mode="after")
    def require_exactly_one_case(self) -> "FindingPrepareRequest":
        if (self.flag_id is None) == (self.escalation_id is None):
            raise ValueError("Provide either flag_id or escalation_id, not both.")
        return self


class FindingPrepareResponse(BaseModel):
    """Exact `recordAuditFinding` arguments for the Auditor's wallet to sign."""

    project_id: int
    finding_id: int
    flag_id: int
    finding_outcome: int
    report_cid: str


class FindingCreateRequest(FindingPrepareRequest):
    finding_id: int = Field(gt=0, le=2**63 - 1)
    tx_hash: str

    @field_validator("tx_hash")
    @classmethod
    def validate_tx_hash(cls, value: str) -> str:
        value = value.strip().lower()
        if not _TX_HASH_PATTERN.match(value):
            raise ValueError(
                "Transaction hash must be a 0x-prefixed 64-character hexadecimal string."
            )
        return value


class FindingListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    outcome: AuditOutcome
    created_at: datetime
    auditor: ProjectActorSummary
    project: FlaggedProject
    report_ipfs_cid: str
    is_published: bool


class FindingListResponse(BaseModel):
    items: list[FindingListItem]
    total: int
    page: int
    limit: int


class PublishSummaryRequest(BaseModel):
    """Publish (or edit) the public summary of a finding, or withdraw it from the public site."""

    model_config = ConfigDict(extra="forbid")

    is_published: bool = True
    public_summary: Annotated[RequiredText, Field(max_length=1000)] | None = None

    @model_validator(mode="after")
    def require_summary_only_when_publishing(self) -> "PublishSummaryRequest":
        if self.is_published and self.public_summary is None:
            raise ValueError("Write a public summary before publishing.")
        if not self.is_published and self.public_summary is not None:
            raise ValueError("A public summary cannot be changed while withdrawing it.")
        return self


class FindingDetail(FindingSummary):
    report_narrative: str
    is_published: bool
    public_summary: str | None
    published_at: datetime | None
    publisher: ProjectActorSummary | None
    report_document: DocumentResponse | None
    project: FlaggedProjectDetail
    flag: LinkedFlag | None
    escalation_reasons: list[str]
