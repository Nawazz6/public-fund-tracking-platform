import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.ipfs.pinata import IPFS_PRIVACY_NOTICE
from app.models.enums import DocumentEntityType
from app.schemas.project import ProjectActorSummary


class DocumentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID | None = None
    entity_type: DocumentEntityType
    entity_id: uuid.UUID
    file_name: str
    file_size_bytes: int
    mime_type: str
    ipfs_cid: str
    storage_mode: Literal["pinata", "local"]
    gateway_url: str
    fallback_gateway_url: str
    privacy_notice: str = IPFS_PRIVACY_NOTICE
    uploaded_by: uuid.UUID
    uploader: ProjectActorSummary | None = None
    created_at: datetime


class DocumentListResponse(BaseModel):
    project_id: uuid.UUID
    privacy_notice: str = IPFS_PRIVACY_NOTICE
    items: list[DocumentResponse]
    total: int
