import uuid
from pathlib import Path

from fastapi import UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import AppError
from app.core.logging import get_stream_logger
from app.ipfs.pinata import (
    IPFS_PRIVACY_NOTICE,
    IPFSStorageService,
    validate_and_spool_upload,
)
from app.models.document import Document
from app.models.enums import DocumentEntityType, ProjectStatus, UserRole
from app.models.project import Project
from app.models.user import User
from app.schemas.document import DocumentListResponse, DocumentResponse
from app.schemas.project import ProjectActorSummary
from app.services.project_service import _assert_project_visibility

_lifecycle_logger = get_stream_logger("app.lifecycle")

_ROLE_ALLOWED_ENTITY_TYPES: dict[str, frozenset[DocumentEntityType]] = {
    UserRole.CONTRACTOR.value: frozenset({DocumentEntityType.FUND_RELEASE_EVIDENCE}),
    UserRole.DEPARTMENT_OFFICER.value: frozenset({DocumentEntityType.OFFICER_REPORT}),
    UserRole.AUDITOR.value: frozenset({DocumentEntityType.AUDIT_REPORT}),
}


async def _load_project_or_404(db: AsyncSession, project_id: uuid.UUID) -> Project:
    stmt = (
        select(Project)
        .where(Project.id == project_id)
        .execution_options(populate_existing=True)
    )
    project = (await db.execute(stmt)).scalar_one_or_none()
    if project is None:
        raise AppError(
            status_code=404,
            detail="Project not found.",
            error_code="PROJECT_NOT_FOUND",
        )
    return project


async def _load_document_or_404(db: AsyncSession, document_id: uuid.UUID) -> Document:
    stmt = (
        select(Document)
        .options(selectinload(Document.uploader))
        .where(Document.id == document_id)
        .execution_options(populate_existing=True)
    )
    document = (await db.execute(stmt)).scalar_one_or_none()
    if document is None:
        raise AppError(
            status_code=404,
            detail="Document not found.",
            error_code="DOCUMENT_NOT_FOUND",
        )
    return document


def _assert_upload_permission(
    actor: User,
    entity_type: DocumentEntityType,
    project: Project | None,
) -> None:
    allowed_types = _ROLE_ALLOWED_ENTITY_TYPES.get(actor.role)
    if not allowed_types:
        raise AppError(
            status_code=403,
            detail="Your role is not permitted to upload evidence documents.",
            error_code="FORBIDDEN_ROLE",
        )

    if entity_type not in allowed_types:
        raise AppError(
            status_code=403,
            detail=(
                f"Role '{actor.role}' is not permitted to upload "
                f"'{entity_type.value}' documents."
            ),
            error_code="FORBIDDEN_DOCUMENT_TYPE",
        )

    if project is None:
        return

    if actor.role == UserRole.CONTRACTOR.value:
        if project.status != ProjectStatus.ACTIVE.value:
            raise AppError(
                status_code=400,
                detail="Contractors can only upload evidence for Active projects.",
                error_code="PROJECT_NOT_ACTIVE",
            )
    elif actor.role == UserRole.DEPARTMENT_OFFICER.value:
        if project.assigned_officer_id != actor.id:
            raise AppError(
                status_code=403,
                detail="You can only upload inspection reports for projects assigned to you.",
                error_code="FORBIDDEN_PROJECT_ACCESS",
            )
        if project.status != ProjectStatus.ACTIVE.value:
            raise AppError(
                status_code=400,
                detail="Department Officers can only upload reports for Active projects.",
                error_code="PROJECT_NOT_ACTIVE",
            )
    elif actor.role == UserRole.AUDITOR.value:
        _assert_project_visibility(project, actor)


async def _assert_document_read_access(
    db: AsyncSession,
    document: Document,
    current_user: User,
) -> None:
    if current_user.role == UserRole.PLATFORM_ADMIN.value:
        raise AppError(
            status_code=403,
            detail="Platform Admin does not have access to operational evidence documents.",
            error_code="FORBIDDEN_ROLE",
        )

    if document.project_id is not None:
        project = await _load_project_or_404(db, document.project_id)
        _assert_project_visibility(project, current_user)
        return

    if current_user.role in {UserRole.GOVERNMENT_ADMIN.value, UserRole.AUDITOR.value}:
        return

    if document.uploaded_by != current_user.id:
        raise AppError(
            status_code=403,
            detail="You do not have permission to access this document.",
            error_code="FORBIDDEN_DOCUMENT_ACCESS",
        )


def _serialize_document(
    document: Document,
    ipfs_service: IPFSStorageService,
) -> DocumentResponse:
    gateway_url, fallback_gateway_url, storage_mode = ipfs_service.build_urls(
        document_id=str(document.id),
        cid=document.ipfs_cid,
    )
    return DocumentResponse(
        id=document.id,
        project_id=document.project_id,
        entity_type=DocumentEntityType(document.entity_type),
        entity_id=document.entity_id,
        file_name=document.file_name,
        file_size_bytes=document.file_size_bytes,
        mime_type=document.mime_type,
        ipfs_cid=document.ipfs_cid,
        storage_mode=storage_mode,
        gateway_url=gateway_url,
        fallback_gateway_url=fallback_gateway_url,
        privacy_notice=IPFS_PRIVACY_NOTICE,
        uploaded_by=document.uploaded_by,
        uploader=(
            ProjectActorSummary.model_validate(document.uploader)
            if document.uploader is not None
            else None
        ),
        created_at=document.created_at,
    )


async def upload_document(
    db: AsyncSession,
    *,
    upload: UploadFile,
    entity_type: DocumentEntityType,
    project_id: uuid.UUID | None,
    entity_id: uuid.UUID | None,
    actor: User,
    ipfs_service: IPFSStorageService,
) -> DocumentResponse:
    """Validate, pin to Pinata/local IPFS, and persist a Document metadata row."""
    project: Project | None = None
    if project_id is not None:
        project = await _load_project_or_404(db, project_id)

    _assert_upload_permission(actor, entity_type, project)

    with await validate_and_spool_upload(upload) as validated:
        upload_result = await ipfs_service.pin_upload(
            validated=validated,
            metadata={
                "projectId": str(project_id) if project_id is not None else "",
                "entityType": entity_type.value,
                "uploadedBy": str(actor.id),
            },
        )
        file_name = validated.file_name
        file_size_bytes = validated.size_bytes
        mime_type = validated.mime_type

    resolved_entity_id = entity_id or project_id or uuid.uuid4()
    document = Document(
        project_id=project_id,
        entity_type=entity_type.value,
        entity_id=resolved_entity_id,
        file_name=file_name,
        file_size_bytes=file_size_bytes,
        mime_type=mime_type,
        ipfs_cid=upload_result.cid,
        uploaded_by=actor.id,
    )
    db.add(document)
    await db.commit()

    refreshed = await _load_document_or_404(db, document.id)
    _lifecycle_logger.info(
        "Document %s uploaded (cid=%s, mode=%s, type=%s, project=%s) by %s.",
        refreshed.id,
        refreshed.ipfs_cid,
        upload_result.storage_mode,
        refreshed.entity_type,
        refreshed.project_id,
        actor.email,
    )
    return _serialize_document(refreshed, ipfs_service)


async def get_document_detail(
    db: AsyncSession,
    *,
    document_id: uuid.UUID,
    current_user: User,
    ipfs_service: IPFSStorageService,
) -> DocumentResponse:
    document = await _load_document_or_404(db, document_id)
    await _assert_document_read_access(db, document, current_user)
    return _serialize_document(document, ipfs_service)


async def list_project_documents(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    current_user: User,
    ipfs_service: IPFSStorageService,
    entity_type: DocumentEntityType | None = None,
) -> DocumentListResponse:
    project = await _load_project_or_404(db, project_id)
    _assert_project_visibility(project, current_user)

    stmt = (
        select(Document)
        .options(selectinload(Document.uploader))
        .where(Document.project_id == project.id)
        .order_by(Document.created_at.desc())
    )
    if entity_type is not None:
        stmt = stmt.where(Document.entity_type == entity_type.value)

    rows = list((await db.execute(stmt)).scalars().all())
    items = [_serialize_document(doc, ipfs_service) for doc in rows]
    return DocumentListResponse(
        project_id=project.id,
        privacy_notice=IPFS_PRIVACY_NOTICE,
        items=items,
        total=len(items),
    )


async def resolve_local_document_file(
    db: AsyncSession,
    *,
    document_id: uuid.UUID,
    current_user: User,
    ipfs_service: IPFSStorageService,
) -> tuple[Path, Document]:
    document = await _load_document_or_404(db, document_id)
    await _assert_document_read_access(db, document, current_user)

    file_path = ipfs_service.resolve_local_file_path(document.ipfs_cid)
    if file_path is None:
        raise AppError(
            status_code=404,
            detail=(
                "Document binary is not stored in local IPFS storage. "
                "Use the IPFS gateway URL to retrieve this document."
            ),
            error_code="LOCAL_DOCUMENT_FILE_NOT_FOUND",
        )
    return file_path, document
