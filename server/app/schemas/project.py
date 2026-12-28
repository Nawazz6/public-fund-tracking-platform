import re
import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.enums import ProjectCurrency, ProjectStatus

PROJECT_CODE_REGEX = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{1,49}$")

APPROVED_PROJECT_CATEGORIES: tuple[str, ...] = (
    "Roads",
    "Healthcare",
    "Education",
    "Water",
    "Energy",
    "Sanitation",
    "Public Buildings",
    "Transport",
)


class ProjectActorSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    full_name: str
    email: str


class OfficerOption(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    full_name: str
    email: str


class ProjectCreateRequest(BaseModel):
    project_code: str | None = Field(default=None, max_length=50)
    name: str = Field(..., min_length=3, max_length=255)
    description: str = Field(..., min_length=10, max_length=4000)
    category: str = Field(..., min_length=2, max_length=100)
    state: str = Field(..., min_length=2, max_length=100)
    city: str = Field(..., min_length=2, max_length=100)
    region_district: str = Field(..., min_length=2, max_length=100)
    site_address: str = Field(..., min_length=5, max_length=500)
    currency: ProjectCurrency = Field(default=ProjectCurrency.INR)
    total_budget: Decimal = Field(..., gt=Decimal("0"), max_digits=18, decimal_places=2)
    start_date: date
    expected_end_date: date

    @field_validator("project_code")
    @classmethod
    def validate_project_code(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().upper()
        if not cleaned:
            return None
        if not PROJECT_CODE_REGEX.match(cleaned):
            raise ValueError(
                "Project code must be 2-50 characters using letters, digits, "
                "hyphens, or underscores."
            )
        return cleaned

    @field_validator(
        "name",
        "description",
        "category",
        "state",
        "city",
        "region_district",
        "site_address",
        mode="before",
    )
    @classmethod
    def strip_text(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()
        return value

    @model_validator(mode="after")
    def validate_date_range(self) -> "ProjectCreateRequest":
        if self.expected_end_date < self.start_date:
            raise ValueError("Expected end date must be on or after the start date.")
        return self


class ProjectUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=3, max_length=255)
    description: str | None = Field(default=None, min_length=10, max_length=4000)
    category: str | None = Field(default=None, min_length=2, max_length=100)
    state: str | None = Field(default=None, min_length=2, max_length=100)
    city: str | None = Field(default=None, min_length=2, max_length=100)
    region_district: str | None = Field(default=None, min_length=2, max_length=100)
    site_address: str | None = Field(default=None, min_length=5, max_length=500)
    expected_end_date: date | None = None

    @field_validator(
        "name",
        "description",
        "category",
        "state",
        "city",
        "region_district",
        "site_address",
        mode="before",
    )
    @classmethod
    def strip_optional_text(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()
        return value


class BudgetAllocationRequest(BaseModel):
    amount: Decimal = Field(..., gt=Decimal("0"), max_digits=18, decimal_places=2)


class AssignOfficerRequest(BaseModel):
    officer_id: uuid.UUID


class ProjectResponse(BaseModel):
    id: uuid.UUID
    on_chain_id: int | None = None
    project_code: str
    name: str
    description: str
    category: str
    state: str
    city: str
    region_district: str
    site_address: str
    currency: ProjectCurrency
    total_budget: Decimal
    allocated_budget: Decimal
    disbursed_amount: Decimal
    approved_released_amount: Decimal
    financial_utilization_pct: float
    physical_progress_pct: float
    start_date: date
    expected_end_date: date
    status: ProjectStatus
    assigned_officer_id: uuid.UUID | None = None
    assigned_officer: ProjectActorSummary | None = None
    created_by: uuid.UUID
    creator: ProjectActorSummary | None = None
    milestone_count: int = 0
    completed_milestone_count: int = 0
    overdue_milestone_count: int = 0
    pending_release_count: int = 0
    latest_tx_hash: str | None = None
    created_at: datetime
    updated_at: datetime


class ProgressPoint(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    at: datetime
    financial_pct: float
    physical_pct: float


class ProgressHistory(BaseModel):
    items: list[ProgressPoint]


class ProjectListResponse(BaseModel):
    items: list[ProjectResponse]
    total: int
    page: int
    page_size: int
