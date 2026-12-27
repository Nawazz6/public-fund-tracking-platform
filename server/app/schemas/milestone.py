import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.enums import MilestoneStatus
from app.schemas.project import ProjectActorSummary


class MilestoneCreateRequest(BaseModel):
    name: str = Field(..., min_length=3, max_length=255)
    deliverable_description: str = Field(..., min_length=10, max_length=4000)
    budget_portion: Decimal = Field(..., gt=Decimal("0"), max_digits=18, decimal_places=2)
    due_date: date

    @field_validator("name", "deliverable_description")
    @classmethod
    def strip_required_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field must not be empty.")
        return cleaned


class ProgressUpdateRequest(BaseModel):
    progress_percentage: int = Field(..., ge=0, le=100)
    description: str = Field(..., min_length=5, max_length=2000)

    @field_validator("description")
    @classmethod
    def strip_description(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Inspection note must not be empty.")
        return cleaned


class ProgressEntryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    milestone_id: uuid.UUID
    progress_percentage: int
    description: str | None = None
    recorded_by: uuid.UUID
    recorder: ProjectActorSummary | None = None
    created_at: datetime


class MilestoneResponse(BaseModel):
    id: uuid.UUID
    on_chain_id: int | None = None
    project_id: uuid.UUID
    name: str
    deliverable_description: str
    budget_portion: Decimal
    disbursed_amount: Decimal
    due_date: date
    status: MilestoneStatus
    physical_progress_pct: int = 0
    progress_entry_count: int = 0
    latest_progress_note: str | None = None
    latest_progress_at: datetime | None = None
    latest_tx_hash: str | None = None
    created_at: datetime
    completed_at: datetime | None = None
    missed_at: datetime | None = None


class MilestoneListResponse(BaseModel):
    project_id: uuid.UUID
    allocated_budget: Decimal
    total_milestone_budget: Decimal
    remaining_milestone_budget: Decimal
    project_physical_progress_pct: float
    items: list[MilestoneResponse]
    total: int
