from httpx import ASGITransport, AsyncClient

from app.api.v1.health import get_db_health_status
from app.db.session import build_async_engine, check_db_connection
from app.main import create_app


async def test_health_check_v1_returns_ok_when_db_connected() -> None:
    test_app = create_app()
    test_app.dependency_overrides[get_db_health_status] = lambda: (True, None)

    transport = ASGITransport(app=test_app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "public-fund-tracking-server",
        "db": "connected",
    }


async def test_root_health_check_returns_ok_when_db_connected() -> None:
    test_app = create_app()
    test_app.dependency_overrides[get_db_health_status] = lambda: (True, None)

    transport = ASGITransport(app=test_app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "public-fund-tracking-server",
        "db": "connected",
    }


async def test_health_check_returns_rfc7807_503_when_db_disconnected() -> None:
    test_app = create_app()
    test_app.dependency_overrides[get_db_health_status] = lambda: (
        False,
        "ConnectionRefusedError",
    )

    transport = ASGITransport(app=test_app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/health")

    assert response.status_code == 503
    assert response.headers["content-type"].startswith("application/problem+json")
    body = response.json()
    assert body["status"] == 503
    assert body["title"] == "Database Unavailable"
    assert body["error_code"] == "DATABASE_UNAVAILABLE"
    assert body["instance"] == "/health"
    assert body["details"]["db"] == "disconnected"


async def test_check_db_connection_handles_unreachable_database_cleanly() -> None:
    bad_engine = build_async_engine(
        "postgresql+asyncpg://postgres:postgres@127.0.0.1:1/nonexistent_db"
    )
    try:
        connected, reason = await check_db_connection(
            target_engine=bad_engine,
            timeout_seconds=1.5,
        )
    finally:
        await bad_engine.dispose()

    assert connected is False
    assert reason is not None
