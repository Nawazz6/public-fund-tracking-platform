import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_role
from app.db.session import get_db
from app.ipfs.pinata import IPFSStorageService, get_ipfs_service
from app.models.enums import DocumentEntityType, UserRole
from app.models.user import User
from app.schemas.document import DocumentListResponse, DocumentResponse
from app.services import document_service

router = APIRouter(tags=["documents"])

_require_document_uploader = require_role(
    UserRole.CONTRACTOR,
    UserRole.DEPARTMENT_OFFICER,
    UserRole.AUDITOR,
)
_require_document_reader = require_role(
    UserRole.GOVERNMENT_ADMIN,
    UserRole.DEPARTMENT_OFFICER,
    UserRole.CONTRACTOR,
    UserRole.AUDITOR,
)

DocumentUploaderDep = Annotated[User, Depends(_require_document_uploader)]
DocumentReaderDep = Annotated[User, Depends(_require_document_reader)]
DbSessionDep = Annotated[AsyncSession, Depends(get_db)]
IPFSServiceDep = Annotated[IPFSStorageService, Depends(get_ipfs_service)]


@router.post(
    "/documents/upload",
    response_model=DocumentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_document(
    current_user: DocumentUploaderDep,
    db: DbSessionDep,
    ipfs_service: IPFSServiceDep,
    file: Annotated[UploadFile, File(...)],
    entity_type: Annotated[DocumentEntityType, Form(...)],
    project_id: Annotated[uuid.UUID | None, Form()] = None,
    entity_id: Annotated[uuid.UUID | None, Form()] = None,
) -> DocumentResponse:
    """Upload a PDF, JPEG, or PNG evidence document (<= 15 MB) to IPFS / local fallback."""
    return await document_service.upload_document(
        db,
        upload=file,
        entity_type=entity_type,
        project_id=project_id,
        entity_id=entity_id,
        actor=current_user,
        ipfs_service=ipfs_service,
    )


@router.get("/documents/{document_id}", response_model=DocumentResponse)
async def get_document(
    document_id: uuid.UUID,
    current_user: DocumentReaderDep,
    db: DbSessionDep,
    ipfs_service: IPFSServiceDep,
) -> DocumentResponse:
    """Retrieve document metadata, CID, gateway URLs, and privacy notice."""
    return await document_service.get_document_detail(
        db,
        document_id=document_id,
        current_user=current_user,
        ipfs_service=ipfs_service,
    )


@router.get("/documents/{document_id}/file")
async def download_local_document_file(
    document_id: uuid.UUID,
    current_user: DocumentReaderDep,
    db: DbSessionDep,
    ipfs_service: IPFSServiceDep,
) -> FileResponse:
    """Stream locally stored evidence binary when IPFS_STORAGE_MODE=local is active."""
    file_path, document = await document_service.resolve_local_document_file(
        db,
        document_id=document_id,
        current_user=current_user,
        ipfs_service=ipfs_service,
    )
    return FileResponse(
        path=file_path,
        media_type=document.mime_type,
        filename=document.file_name,
        content_disposition_type="inline",
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=300",
        },
    )


@router.get("/projects/{project_id}/documents", response_model=DocumentListResponse)
async def list_project_documents(
    project_id: uuid.UUID,
    current_user: DocumentReaderDep,
    db: DbSessionDep,
    ipfs_service: IPFSServiceDep,
    entity_type: Annotated[DocumentEntityType | None, Query()] = None,
) -> DocumentListResponse:
    """List all evidence documents linked to a visible project."""
    return await document_service.list_project_documents(
        db,
        project_id=project_id,
        current_user=current_user,
        ipfs_service=ipfs_service,
        entity_type=entity_type,
    )
