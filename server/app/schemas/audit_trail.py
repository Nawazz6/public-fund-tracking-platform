import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict


class AuditTrailEventItem(BaseModel):
    """Single indexed on-chain event returned by `GET /api/v1/projects/{id}/audit-trail`."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    event_type: str
    project_id: uuid.UUID
    entity_id: uuid.UUID | None = None
    tx_hash: str
    block_number: int
    block_timestamp: datetime
    log_index: int
    event_data: dict[str, Any]
    indexed_at: datetime


class AuditTrailResponse(BaseModel):
    project_id: uuid.UUID
    project_on_chain_id: int | None = None
    project_name: str
    project_currency: str = "INR"
    items: list[AuditTrailEventItem]
    total: int
    page: int
    page_size: int
