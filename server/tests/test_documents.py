from datetime import date
from decimal import Decimal
from pathlib import Path
from unittest.mock import AsyncMock

import httpx
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.security import create_access_token, hash_password
from app.ipfs.pinata import (
    IPFS_PRIVACY_NOTICE,
    MAX_FILE_SIZE_BYTES,
    IPFSStorageService,
    get_ipfs_service,
)
from app.models.document import Document
from app.models.enums import DocumentEntityType, ProjectStatus, UserRole
from app.models.project import Project
from app.models.user import User

VALID_PDF_BYTES = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"
VALID_PNG_BYTES = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
VALID_JPEG_BYTES = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"


async def _seed_document_actors(
    db: AsyncSession,
) -> tuple[dict[str, tuple[User, dict[str, str]]], Project, Project]:
    specs = [
        ("gov", "gov.doc@publicfunds.local", "Meera Patel", UserRole.GOVERNMENT_ADMIN),
        ("officer", "officer.doc@publicfunds.local", "Eren Yeager", UserRole.DEPARTMENT_OFFICER),
        (
            "other_officer",
            "officer2.doc@publicfunds.local",
            "Neha Kulkarni",
            UserRole.DEPARTMENT_OFFICER,
        ),
        ("contractor", "contractor.doc@publicfunds.local", "Apex Infra", UserRole.CONTRACTOR),
        ("auditor", "auditor.doc@publicfunds.local", "Kiran Rao", UserRole.AUDITOR),
        ("padmin", "padmin.doc@publicfunds.local", "Platform Admin", UserRole.PLATFORM_ADMIN),
    ]
    actors: dict[str, tuple[User, dict[str, str]]] = {}
    for key, email, name, role in specs:
        user = User(
            email=email,
            password_hash=hash_password("TestPass@123"),
            full_name=name,
            role=role.value,
            is_active=True,
        )
        db.add(user)
        await db.flush()
        token, _ = create_access_token(
            user_id=user.id,
            email=user.email,
            role=user.role,
            full_name=user.full_name,
        )
        actors[key] = (user, {"Authorization": f"Bearer {token}"})

    gov_user, _ = actors["gov"]
    officer_user, _ = actors["officer"]

    active_project = Project(
        on_chain_id=301,
        project_code="PRJ-DOC-ACT",
        name="Coastal Drainage Upgrade",
        description="Stormwater culverts and flood retention basins.",
        category="Water",
        state="Maharashtra",
        city="Panvel",
        region_district="Raigad",
        site_address="Sector 12, New Panvel 410206",
        currency="INR",
        total_budget=Decimal("1000000.00"),
        allocated_budget=Decimal("500000.00"),
        disbursed_amount=Decimal("0.00"),
        start_date=date(2026, 1, 10),
        expected_end_date=date(2026, 12, 20),
        status=ProjectStatus.ACTIVE.value,
        assigned_officer_id=officer_user.id,
        created_by=gov_user.id,
    )
    draft_project = Project(
        on_chain_id=302,
        project_code="PRJ-DOC-DRF",
        name="Draft Civic Library",
        description="Draft district library renovation.",
        category="Public Buildings",
        state="Maharashtra",
        city="Pune",
        region_district="Pune",
        site_address="Shivajinagar, Pune 411005",
        currency="INR",
        total_budget=Decimal("400000.00"),
        allocated_budget=Decimal("0.00"),
        disbursed_amount=Decimal("0.00"),
        start_date=date(2026, 3, 1),
        expected_end_date=date(2026, 11, 1),
        status=ProjectStatus.DRAFT.value,
        assigned_officer_id=officer_user.id,
        created_by=gov_user.id,
    )
    db.add_all([active_project, draft_project])
    await db.commit()
    return actors, active_project, draft_project


def _local_ipfs_service(tmp_path: Path) -> IPFSStorageService:
    cfg = Settings(IPFS_STORAGE_MODE="local")
    return IPFSStorageService(app_settings=cfg, local_storage_dir=tmp_path / "ipfs")


async def test_local_ipfs_upload_pdf_jpeg_png_retrieve_and_download(
    test_app: FastAPI,
    api_client: AsyncClient,
    db_session: AsyncSession,
    tmp_path: Path,
) -> None:
    actors, active_project, _ = await _seed_document_actors(db_session)
    _, gov_headers = actors["gov"]
    _, officer_headers = actors["officer"]
    _, contractor_headers = actors["contractor"]
    _, auditor_headers = actors["auditor"]

    local_svc = _local_ipfs_service(tmp_path)
    test_app.dependency_overrides[get_ipfs_service] = lambda: local_svc

    # 1. Contractor uploads PDF invoice
    pdf_res = await api_client.post(
        "/api/v1/documents/upload",
        headers=contractor_headers,
        data={
            "entity_type": DocumentEntityType.FUND_RELEASE_EVIDENCE.value,
            "project_id": str(active_project.id),
        },
        files={"file": ("invoice_m1.pdf", VALID_PDF_BYTES, "application/pdf")},
    )
    assert pdf_res.status_code == 201
    pdf_doc = pdf_res.json()
    assert pdf_doc["file_name"] == "invoice_m1.pdf"
    assert pdf_doc["mime_type"] == "application/pdf"
    assert pdf_doc["file_size_bytes"] == len(VALID_PDF_BYTES)
    assert pdf_doc["storage_mode"] == "local"
    assert pdf_doc["ipfs_cid"].startswith("bafybeilocal")
    assert pdf_doc["gateway_url"] == f"/api/v1/documents/{pdf_doc['id']}/file"
    assert pdf_doc["privacy_notice"] == IPFS_PRIVACY_NOTICE
    assert pdf_doc["uploader"]["full_name"] == "Apex Infra"

    # 2. Officer uploads JPEG site inspection photo
    jpg_res = await api_client.post(
        "/api/v1/documents/upload",
        headers=officer_headers,
        data={
            "entity_type": DocumentEntityType.OFFICER_REPORT.value,
            "project_id": str(active_project.id),
        },
        files={"file": ("site_photo.jpg", VALID_JPEG_BYTES, "image/jpeg")},
    )
    assert jpg_res.status_code == 201
    assert jpg_res.json()["mime_type"] == "image/jpeg"

    # 3. Auditor uploads PNG evidence chart
    png_res = await api_client.post(
        "/api/v1/documents/upload",
        headers=auditor_headers,
        data={
            "entity_type": DocumentEntityType.AUDIT_REPORT.value,
            "project_id": str(active_project.id),
        },
        files={"file": ("audit_finding.png", VALID_PNG_BYTES, "image/png")},
    )
    assert png_res.status_code == 201
    assert png_res.json()["mime_type"] == "image/png"

    # 4. List all project documents & filter by entity_type
    list_all = await api_client.get(
        f"/api/v1/projects/{active_project.id}/documents",
        headers=gov_headers,
    )
    assert list_all.status_code == 200
    assert list_all.json()["total"] == 3
    assert list_all.json()["privacy_notice"] == IPFS_PRIVACY_NOTICE

    list_filtered = await api_client.get(
        f"/api/v1/projects/{active_project.id}/documents",
        headers=gov_headers,
        params={"entity_type": DocumentEntityType.OFFICER_REPORT.value},
    )
    assert list_filtered.status_code == 200
    assert list_filtered.json()["total"] == 1
    assert list_filtered.json()["items"][0]["file_name"] == "site_photo.jpg"

    # 5. Get single document metadata & stream local binary with nosniff header
    meta_res = await api_client.get(
        f"/api/v1/documents/{pdf_doc['id']}",
        headers=gov_headers,
    )
    assert meta_res.status_code == 200
    assert meta_res.json()["ipfs_cid"] == pdf_doc["ipfs_cid"]

    file_res = await api_client.get(
        f"/api/v1/documents/{pdf_doc['id']}/file",
        headers=gov_headers,
    )
    assert file_res.status_code == 200
    assert file_res.content == VALID_PDF_BYTES
    assert file_res.headers["content-type"].startswith("application/pdf")
    assert file_res.headers["x-content-type-options"] == "nosniff"


async def test_document_upload_rejects_oversize_disallowed_mime_and_spoofed_bytes(
    test_app: FastAPI,
    api_client: AsyncClient,
    db_session: AsyncSession,
    tmp_path: Path,
) -> None:
    actors, active_project, _ = await _seed_document_actors(db_session)
    _, contractor_headers = actors["contractor"]

    test_app.dependency_overrides[get_ipfs_service] = lambda: _local_ipfs_service(tmp_path)

    # Disallowed MIME types (WebP, GIF, MP4) -> 400
    for filename, mime in (
        ("photo.webp", "image/webp"),
        ("anim.gif", "image/gif"),
        ("clip.mp4", "video/mp4"),
    ):
        bad_mime = await api_client.post(
            "/api/v1/documents/upload",
            headers=contractor_headers,
            data={
                "entity_type": DocumentEntityType.FUND_RELEASE_EVIDENCE.value,
                "project_id": str(active_project.id),
            },
            files={"file": (filename, b"dummy-content", mime)},
        )
        assert bad_mime.status_code == 400
        assert bad_mime.json()["error_code"] == "UNSUPPORTED_FILE_TYPE"

    # Spoofed magic bytes (HTML content declared as application/pdf) -> 400
    spoofed = await api_client.post(
        "/api/v1/documents/upload",
        headers=contractor_headers,
        data={
            "entity_type": DocumentEntityType.FUND_RELEASE_EVIDENCE.value,
            "project_id": str(active_project.id),
        },
        files={"file": ("fake.pdf", b"<html><script>alert(1)</script></html>", "application/pdf")},
    )
    assert spoofed.status_code == 400
    assert spoofed.json()["error_code"] == "INVALID_FILE_SIGNATURE"

    # Empty file -> 400
    empty = await api_client.post(
        "/api/v1/documents/upload",
        headers=contractor_headers,
        data={
            "entity_type": DocumentEntityType.FUND_RELEASE_EVIDENCE.value,
            "project_id": str(active_project.id),
        },
        files={"file": ("empty.pdf", b"", "application/pdf")},
    )
    assert empty.status_code == 400
    assert empty.json()["error_code"] == "EMPTY_FILE"

    # File exceeding 15 MB ceiling -> 413 Payload Too Large
    oversized_bytes = b"%PDF-1.4\n" + (b"0" * MAX_FILE_SIZE_BYTES)
    oversized = await api_client.post(
        "/api/v1/documents/upload",
        headers=contractor_headers,
        data={
            "entity_type": DocumentEntityType.FUND_RELEASE_EVIDENCE.value,
            "project_id": str(active_project.id),
        },
        files={"file": ("huge.pdf", oversized_bytes, "application/pdf")},
    )
    assert oversized.status_code == 413
    assert oversized.json()["error_code"] == "FILE_TOO_LARGE"


async def test_pinata_mode_success_and_failure_handling(
    test_app: FastAPI,
    api_client: AsyncClient,
    db_session: AsyncSession,
    tmp_path: Path,
) -> None:
    actors, active_project, _ = await _seed_document_actors(db_session)
    _, contractor_headers = actors["contractor"]

    # 1. Mocked Pinata 200 OK response
    mock_http = AsyncMock(spec=httpx.AsyncClient)
    mock_http.post.return_value = httpx.Response(
        status_code=200,
        json={"IpfsHash": "QmTestPinataCid1234567890abcdef"},
    )
    pinata_cfg = Settings(
        IPFS_STORAGE_MODE="pinata",
        PINATA_JWT="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test_pinata_token",
        PINATA_GATEWAY_URL="https://gateway.pinata.cloud/ipfs",
        IPFS_GATEWAY_URL="https://ipfs.io/ipfs",
    )
    pinata_svc = IPFSStorageService(
        app_settings=pinata_cfg,
        local_storage_dir=tmp_path / "empty_local",
        http_client=mock_http,
    )
    test_app.dependency_overrides[get_ipfs_service] = lambda: pinata_svc

    ok_res = await api_client.post(
        "/api/v1/documents/upload",
        headers=contractor_headers,
        data={
            "entity_type": DocumentEntityType.FUND_RELEASE_EVIDENCE.value,
            "project_id": str(active_project.id),
        },
        files={"file": ("pinata_invoice.pdf", VALID_PDF_BYTES, "application/pdf")},
    )
    assert ok_res.status_code == 201
    doc = ok_res.json()
    assert doc["ipfs_cid"] == "QmTestPinataCid1234567890abcdef"
    assert doc["storage_mode"] == "pinata"
    assert doc["gateway_url"] == "https://gateway.pinata.cloud/ipfs/QmTestPinataCid1234567890abcdef"
    assert doc["fallback_gateway_url"] == "https://ipfs.io/ipfs/QmTestPinataCid1234567890abcdef"
    mock_http.post.assert_awaited_once()
    sent_headers = mock_http.post.await_args.kwargs["headers"]
    assert sent_headers["Authorization"].startswith("Bearer eyJhbGciOiJIUzI1Ni")

    # Local binary endpoint returns 404 when document lives on Pinata only
    local_miss = await api_client.get(
        f"/api/v1/documents/{doc['id']}/file",
        headers=contractor_headers,
    )
    assert local_miss.status_code == 404
    assert local_miss.json()["error_code"] == "LOCAL_DOCUMENT_FILE_NOT_FOUND"

    # 2. Mocked Pinata 500 error -> returns HTTP 500 and persists nothing
    failing_http = AsyncMock(spec=httpx.AsyncClient)
    failing_http.post.return_value = httpx.Response(status_code=503, text="Pinata unavailable")
    failing_svc = IPFSStorageService(
        app_settings=pinata_cfg,
        local_storage_dir=tmp_path / "empty_local",
        http_client=failing_http,
    )
    test_app.dependency_overrides[get_ipfs_service] = lambda: failing_svc

    fail_res = await api_client.post(
        "/api/v1/documents/upload",
        headers=contractor_headers,
        data={
            "entity_type": DocumentEntityType.FUND_RELEASE_EVIDENCE.value,
            "project_id": str(active_project.id),
        },
        files={"file": ("failed.pdf", VALID_PDF_BYTES, "application/pdf")},
    )
    assert fail_res.status_code == 500
    assert fail_res.json()["error_code"] == "IPFS_UPLOAD_FAILED"

    stored = (
        await db_session.execute(
            select(Document).where(Document.file_name == "failed.pdf")
        )
    ).scalar_one_or_none()
    assert stored is None


async def test_document_rbac_enforces_role_entity_type_and_project_visibility(
    test_app: FastAPI,
    api_client: AsyncClient,
    db_session: AsyncSession,
    tmp_path: Path,
) -> None:
    actors, active_project, draft_project = await _seed_document_actors(db_session)
    _, gov_headers = actors["gov"]
    _, officer_headers = actors["officer"]
    _, other_officer_headers = actors["other_officer"]
    _, contractor_headers = actors["contractor"]
    _, padmin_headers = actors["padmin"]

    test_app.dependency_overrides[get_ipfs_service] = lambda: _local_ipfs_service(tmp_path)

    # Platform Admin and Gov Admin cannot upload evidence documents
    for headers in (padmin_headers, gov_headers):
        denied = await api_client.post(
            "/api/v1/documents/upload",
            headers=headers,
            data={
                "entity_type": DocumentEntityType.FUND_RELEASE_EVIDENCE.value,
                "project_id": str(active_project.id),
            },
            files={"file": ("nope.pdf", VALID_PDF_BYTES, "application/pdf")},
        )
        assert denied.status_code == 403

    # Contractor cannot upload OFFICER_REPORT or upload to a Draft project
    wrong_type = await api_client.post(
        "/api/v1/documents/upload",
        headers=contractor_headers,
        data={
            "entity_type": DocumentEntityType.OFFICER_REPORT.value,
            "project_id": str(active_project.id),
        },
        files={"file": ("wrong.pdf", VALID_PDF_BYTES, "application/pdf")},
    )
    assert wrong_type.status_code == 403
    assert wrong_type.json()["error_code"] == "FORBIDDEN_DOCUMENT_TYPE"

    draft_upload = await api_client.post(
        "/api/v1/documents/upload",
        headers=contractor_headers,
        data={
            "entity_type": DocumentEntityType.FUND_RELEASE_EVIDENCE.value,
            "project_id": str(draft_project.id),
        },
        files={"file": ("draft.pdf", VALID_PDF_BYTES, "application/pdf")},
    )
    assert draft_upload.status_code == 400
    assert draft_upload.json()["error_code"] == "PROJECT_NOT_ACTIVE"

    # Unassigned Department Officer cannot upload or view documents on active_project
    unassigned_upload = await api_client.post(
        "/api/v1/documents/upload",
        headers=other_officer_headers,
        data={
            "entity_type": DocumentEntityType.OFFICER_REPORT.value,
            "project_id": str(active_project.id),
        },
        files={"file": ("unassigned.pdf", VALID_PDF_BYTES, "application/pdf")},
    )
    assert unassigned_upload.status_code == 403

    # Assigned Officer uploads validly; Platform Admin & unassigned Officer blocked from reading
    ok_upload = await api_client.post(
        "/api/v1/documents/upload",
        headers=officer_headers,
        data={
            "entity_type": DocumentEntityType.OFFICER_REPORT.value,
            "project_id": str(active_project.id),
        },
        files={"file": ("inspection.pdf", VALID_PDF_BYTES, "application/pdf")},
    )
    assert ok_upload.status_code == 201
    doc_id = ok_upload.json()["id"]

    for headers in (padmin_headers, other_officer_headers):
        list_denied = await api_client.get(
            f"/api/v1/projects/{active_project.id}/documents", headers=headers
        )
        assert list_denied.status_code == 403

        get_denied = await api_client.get(f"/api/v1/documents/{doc_id}", headers=headers)
        assert get_denied.status_code == 403

        file_denied = await api_client.get(f"/api/v1/documents/{doc_id}/file", headers=headers)
        assert file_denied.status_code == 403
