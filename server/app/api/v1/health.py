from fastapi import APIRouter, Depends

from app.core.exceptions import AppError
from app.db.session import check_db_connection

router = APIRouter(tags=["system"])


async def get_db_health_status() -> tuple[bool, str | None]:
    """Dependency wrapper for database connectivity checks (overridable in tests)."""
    return await check_db_connection()


@router.get("/health")
async def health_check(
    db_status: tuple[bool, str | None] = Depends(get_db_health_status),
) -> dict[str, str]:
    """Verify Server liveness and PostgreSQL connectivity."""
    is_connected, reason = db_status
    if not is_connected:
        raise AppError(
            status_code=503,
            title="Database Unavailable",
            detail="Database connection failed. Please verify PostgreSQL is running.",
            error_code="DATABASE_UNAVAILABLE",
            details={"db": "disconnected", "reason": reason or "connection_error"},
        )
    return {
        "status": "ok",
        "service": "public-fund-tracking-server",
        "db": "connected",
    }
