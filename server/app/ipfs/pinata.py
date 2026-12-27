from __future__ import annotations

import asyncio
import hashlib
import io
import json
import re
import shutil
import uuid
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from tempfile import SpooledTemporaryFile
from typing import BinaryIO, Literal

import httpx
from fastapi import UploadFile

from app.core.config import SERVER_ROOT, Settings, get_settings
from app.core.exceptions import AppError
from app.core.logging import get_stream_logger

_ipfs_logger = get_stream_logger("app.ipfs")

# Frozen upstream document constraints (TRD §15.2 / Implementation Plan §23)
ALLOWED_MIME_TYPES: frozenset[str] = frozenset(
    {
        "application/pdf",
        "image/jpeg",
        "image/png",
    }
)
MAX_FILE_SIZE_BYTES: int = 15 * 1024 * 1024  # 15 MB (15,728,640 bytes)
READ_CHUNK_SIZE_BYTES: int = 64 * 1024  # 64 KB streaming chunks
SPOOL_MAX_MEMORY_BYTES: int = 1024 * 1024  # 1 MB RAM ceiling before spilling to temp disk
MAGIC_HEADER_BYTES: int = 8
IPFS_PRIVACY_NOTICE: str = "Evidence is publicly accessible via IPFS."
PINATA_PIN_FILE_URL: str = "https://api.pinata.cloud/pinning/pinFileToIPFS"
LOCAL_CID_PREFIX: str = "bafybeilocal"
DEFAULT_LOCAL_STORAGE_DIR: Path = SERVER_ROOT / "local_ipfs_storage"

_MIME_DEFAULT_EXTENSIONS: dict[str, str] = {
    "application/pdf": ".pdf",
    "image/jpeg": ".jpg",
    "image/png": ".png",
}

_SAFE_FILENAME_CHARS = re.compile(r"[^A-Za-z0-9._ -]+")


@dataclass(frozen=True)
class IPFSUploadResult:
    """Result returned after pinning or locally storing an evidence document."""

    cid: str
    storage_mode: Literal["pinata", "local"]


@dataclass
class ValidatedUpload:
    """Bounded spooled upload holding validated file metadata and content stream."""

    file_obj: SpooledTemporaryFile[bytes]
    size_bytes: int
    sha256_hex: str
    mime_type: str
    file_name: str

    def close(self) -> None:
        self.file_obj.close()

    def __enter__(self) -> ValidatedUpload:
        return self

    def __exit__(self, *_exc: object) -> None:
        self.close()


def sanitize_filename(raw_name: str | None, mime_type: str) -> str:
    """Strip paths and unsafe characters while preserving extension and <= 255 char length."""
    fallback_ext = _MIME_DEFAULT_EXTENSIONS.get(mime_type, "")
    candidate = Path(raw_name or "").name.strip()
    candidate = _SAFE_FILENAME_CHARS.sub("_", candidate).strip(" .")
    if not candidate:
        return f"evidence{fallback_ext}"

    if len(candidate) > 255:
        stem = Path(candidate).stem[:240]
        suffix = Path(candidate).suffix[:15] or fallback_ext
        candidate = f"{stem}{suffix}"
    return candidate


def _matches_magic_bytes(data: bytes, mime_type: str) -> bool:
    """Verify leading file signature bytes match the declared MIME type."""
    if mime_type == "application/pdf":
        return data.startswith(b"%PDF-")
    if mime_type == "image/jpeg":
        return data.startswith(b"\xff\xd8\xff")
    if mime_type == "image/png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    return False


async def validate_and_spool_upload(upload: UploadFile) -> ValidatedUpload:
    """Validate MIME, 15 MB ceiling, and file signature into bounded spool storage."""
    raw_mime = (upload.content_type or "").split(";", 1)[0].strip().lower()
    if raw_mime == "image/jpg":
        raw_mime = "image/jpeg"

    if raw_mime not in ALLOWED_MIME_TYPES:
        raise AppError(
            status_code=400,
            detail=(
                f"Unsupported file type '{raw_mime or 'unknown'}'. "
                "Only PDF, JPEG, and PNG files are allowed."
            ),
            error_code="UNSUPPORTED_FILE_TYPE",
        )

    spool: SpooledTemporaryFile[bytes] = SpooledTemporaryFile(
        max_size=SPOOL_MAX_MEMORY_BYTES
    )
    hasher = hashlib.sha256()
    header = bytearray()
    total_size = 0

    try:
        while True:
            chunk = await upload.read(READ_CHUNK_SIZE_BYTES)
            if not chunk:
                break
            total_size += len(chunk)
            if total_size > MAX_FILE_SIZE_BYTES:
                raise AppError(
                    status_code=413,
                    detail="File exceeds the maximum allowed size of 15 MB.",
                    error_code="FILE_TOO_LARGE",
                )
            if len(header) < MAGIC_HEADER_BYTES:
                needed = MAGIC_HEADER_BYTES - len(header)
                header.extend(chunk[:needed])
            hasher.update(chunk)
            await asyncio.to_thread(spool.write, chunk)

        if total_size == 0:
            raise AppError(
                status_code=400,
                detail="Uploaded file is empty.",
                error_code="EMPTY_FILE",
            )

        if not _matches_magic_bytes(bytes(header), raw_mime):
            raise AppError(
                status_code=400,
                detail=(
                    "File content does not match the declared file type. "
                    "Upload a valid PDF, JPEG, or PNG document."
                ),
                error_code="INVALID_FILE_SIGNATURE",
            )

        spool.seek(0)
        safe_name = sanitize_filename(upload.filename, raw_mime)
        return ValidatedUpload(
            file_obj=spool,
            size_bytes=total_size,
            sha256_hex=hasher.hexdigest(),
            mime_type=raw_mime,
            file_name=safe_name,
        )
    except Exception:
        spool.close()
        raise


class IPFSStorageService:
    """Handles document pinning via Pinata API or offline local content-hashed storage."""

    def __init__(
        self,
        app_settings: Settings | None = None,
        *,
        local_storage_dir: Path | None = None,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        self.settings = app_settings or get_settings()
        self.local_storage_dir = (local_storage_dir or DEFAULT_LOCAL_STORAGE_DIR).resolve()
        self._http_client = http_client

    @property
    def mode(self) -> Literal["pinata", "local"]:
        return self.settings.IPFS_STORAGE_MODE

    async def pin_upload(
        self,
        *,
        validated: ValidatedUpload,
        metadata: dict[str, str] | None = None,
    ) -> IPFSUploadResult:
        """Persist a validated spooled upload to Pinata IPFS or local content-hashed fallback."""
        if self.mode == "local":
            return await asyncio.to_thread(
                self._store_locally,
                file_obj=validated.file_obj,
                size_bytes=validated.size_bytes,
                sha256_hex=validated.sha256_hex,
                file_name=validated.file_name,
            )
        return await self._pin_to_pinata(
            file_obj=validated.file_obj,
            size_bytes=validated.size_bytes,
            file_name=validated.file_name,
            mime_type=validated.mime_type,
            metadata=metadata or {},
        )

    async def pin_bytes(
        self,
        *,
        content: bytes,
        file_name: str,
        mime_type: str,
        metadata: dict[str, str] | None = None,
    ) -> IPFSUploadResult:
        """Persist raw document bytes to Pinata IPFS or local content-hashed fallback."""
        digest = hashlib.sha256(content).hexdigest()
        stream = io.BytesIO(content)
        if self.mode == "local":
            return await asyncio.to_thread(
                self._store_locally,
                file_obj=stream,
                size_bytes=len(content),
                sha256_hex=digest,
                file_name=file_name,
            )
        return await self._pin_to_pinata(
            file_obj=stream,
            size_bytes=len(content),
            file_name=file_name,
            mime_type=mime_type,
            metadata=metadata or {},
        )

    def _store_locally(
        self,
        *,
        file_obj: BinaryIO,
        size_bytes: int,
        sha256_hex: str,
        file_name: str,
    ) -> IPFSUploadResult:
        cid = f"{LOCAL_CID_PREFIX}{sha256_hex[:48]}"

        self.local_storage_dir.mkdir(parents=True, exist_ok=True)
        target = (self.local_storage_dir / cid).resolve()
        if target.parent != self.local_storage_dir:
            raise AppError(
                status_code=500,
                detail="Invalid local IPFS storage path.",
                error_code="IPFS_STORAGE_ERROR",
            )

        if not target.exists():
            tmp_target = target.with_name(f"{cid}.{uuid.uuid4().hex}.tmp")
            try:
                file_obj.seek(0)
                with tmp_target.open("wb") as dst:
                    shutil.copyfileobj(file_obj, dst, length=READ_CHUNK_SIZE_BYTES)
                tmp_target.replace(target)
            finally:
                if tmp_target.exists():
                    tmp_target.unlink(missing_ok=True)

        _ipfs_logger.info(
            "Stored document locally (cid=%s, size=%d, file=%s).",
            cid,
            size_bytes,
            file_name,
        )
        return IPFSUploadResult(cid=cid, storage_mode="local")

    async def _pin_to_pinata(
        self,
        *,
        file_obj: BinaryIO,
        size_bytes: int,
        file_name: str,
        mime_type: str,
        metadata: dict[str, str],
    ) -> IPFSUploadResult:
        jwt_token = self.settings.PINATA_JWT.strip()
        if not jwt_token or jwt_token.startswith("your_"):
            raise AppError(
                status_code=500,
                detail=(
                    "Pinata IPFS credentials are not configured on the Server. "
                    "Set PINATA_JWT or switch IPFS_STORAGE_MODE=local."
                ),
                error_code="IPFS_NOT_CONFIGURED",
            )

        headers = {"Authorization": f"Bearer {jwt_token}"}
        pinata_metadata = json.dumps(
            {
                "name": file_name,
                "keyvalues": {k: str(v) for k, v in metadata.items() if v},
            }
        )
        file_obj.seek(0)
        files = {"file": (file_name, file_obj, mime_type)}
        data = {"pinataMetadata": pinata_metadata}

        try:
            if self._http_client is not None:
                response = await self._http_client.post(
                    PINATA_PIN_FILE_URL,
                    headers=headers,
                    files=files,
                    data=data,
                )
            else:
                async with httpx.AsyncClient(timeout=30.0) as client:
                    response = await client.post(
                        PINATA_PIN_FILE_URL,
                        headers=headers,
                        files=files,
                        data=data,
                    )
        except httpx.HTTPError as exc:
            _ipfs_logger.error("Pinata upload transport failure: %s", exc)
            raise AppError(
                status_code=500,
                detail="Failed to reach Pinata IPFS service. Please try again later.",
                error_code="IPFS_UPLOAD_FAILED",
            ) from exc

        if response.status_code < 200 or response.status_code >= 300:
            _ipfs_logger.error(
                "Pinata upload rejected with HTTP %d.", response.status_code
            )
            raise AppError(
                status_code=500,
                detail=(
                    f"Pinata IPFS rejected the upload (HTTP {response.status_code}). "
                    "Verify Pinata API key permissions or switch to local mode."
                ),
                error_code="IPFS_UPLOAD_FAILED",
            )

        try:
            body = response.json()
        except ValueError as exc:
            _ipfs_logger.error("Pinata returned non-JSON upload response.")
            raise AppError(
                status_code=500,
                detail="Pinata IPFS returned an invalid response.",
                error_code="IPFS_UPLOAD_FAILED",
            ) from exc

        cid = str(body.get("IpfsHash") or "").strip()
        if not cid:
            _ipfs_logger.error("Pinata upload response missing IpfsHash.")
            raise AppError(
                status_code=500,
                detail="Pinata IPFS response did not include a content identifier (CID).",
                error_code="IPFS_UPLOAD_FAILED",
            )

        _ipfs_logger.info(
            "Pinned document to Pinata IPFS (cid=%s, size=%d, file=%s).",
            cid,
            size_bytes,
            file_name,
        )
        return IPFSUploadResult(cid=cid, storage_mode="pinata")

    def resolve_local_file_path(self, cid: str) -> Path | None:
        """Return the safe local file path for a locally stored CID if it exists."""
        if not re.fullmatch(r"[A-Za-z0-9]+", cid):
            return None
        candidate = (self.local_storage_dir / cid).resolve()
        if candidate.parent != self.local_storage_dir or not candidate.is_file():
            return None
        return candidate

    def is_local_cid(self, cid: str) -> bool:
        """Identify CIDs stored in the local offline fallback directory."""
        return cid.startswith(LOCAL_CID_PREFIX) or self.resolve_local_file_path(cid) is not None

    def build_urls(
        self, *, document_id: str, cid: str
    ) -> tuple[str, str, Literal["pinata", "local"]]:
        """Compute canonical gateway URL, fallback gateway URL, and storage mode."""
        if self.is_local_cid(cid):
            local_url = f"/api/v1/documents/{document_id}/file"
            return local_url, local_url, "local"

        primary = f"{self.settings.PINATA_GATEWAY_URL.rstrip('/')}/{cid}"
        fallback = f"{self.settings.IPFS_GATEWAY_URL.rstrip('/')}/{cid}"
        return primary, fallback, "pinata"


@lru_cache
def get_ipfs_service() -> IPFSStorageService:
    """Return the singleton IPFS storage service for FastAPI dependency injection."""
    return IPFSStorageService(app_settings=get_settings())
