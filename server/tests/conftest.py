from collections.abc import AsyncIterator
from pathlib import Path
from unittest.mock import AsyncMock

import psycopg
import pytest
from alembic import command
from alembic.config import Config as AlembicConfig
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from psycopg import sql
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.ai import hooks as ai_hooks
from app.core.config import get_settings
from app.db.session import build_async_engine, get_db
from app.main import create_app

SERVER_ROOT = Path(__file__).resolve().parents[1]
TEST_DB_NAME = "public_fund_test_db"


def _build_test_urls() -> tuple[str, str]:
    settings = get_settings()
    sync_url = make_url(settings.DATABASE_SYNC_URL).set(database=TEST_DB_NAME)
    async_url = make_url(settings.DATABASE_URL).set(database=TEST_DB_NAME)
    return (
        sync_url.render_as_string(hide_password=False),
        async_url.render_as_string(hide_password=False),
    )


def _ensure_test_database_exists(sync_test_url: str) -> None:
    parsed = make_url(sync_test_url)
    admin_url = parsed.set(database="postgres").render_as_string(hide_password=False)
    # psycopg.connect expects a standard postgresql:// URI without +psycopg
    conninfo = admin_url.replace("postgresql+psycopg://", "postgresql://", 1)
    with psycopg.connect(conninfo, autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT 1 FROM pg_database WHERE datname = %s", (TEST_DB_NAME,))
            if cur.fetchone() is None:
                cur.execute(
                    sql.SQL("CREATE DATABASE {}").format(sql.Identifier(TEST_DB_NAME))
                )


@pytest.fixture(scope="session")
def migrated_test_db_urls() -> tuple[str, str]:
    """Create (if needed) and migrate an isolated PostgreSQL test database via Alembic."""
    sync_test_url, async_test_url = _build_test_urls()
    _ensure_test_database_exists(sync_test_url)

    alembic_cfg = AlembicConfig(str(SERVER_ROOT / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(SERVER_ROOT / "app" / "db" / "migrations"))
    alembic_cfg.cmd_opts = type("CmdOpts", (), {"x": [f"db_url={sync_test_url}"]})()
    command.upgrade(alembic_cfg, "head")
    return sync_test_url, async_test_url


@pytest.fixture
async def db_engine(
    migrated_test_db_urls: tuple[str, str],
) -> AsyncIterator[AsyncEngine]:
    """Provide an isolated async SQLAlchemy engine connected to the test database."""
    _, async_test_url = migrated_test_db_urls
    test_engine = build_async_engine(async_test_url)
    try:
        yield test_engine
    finally:
        await test_engine.dispose()


@pytest.fixture
async def db_session(db_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """Provide a transactional AsyncSession that rolls back after each test."""
    async with db_engine.connect() as conn:
        trans = await conn.begin()
        session = AsyncSession(
            bind=conn,
            expire_on_commit=False,
            join_transaction_mode="create_savepoint",
        )
        try:
            yield session
        finally:
            await session.close()
            await trans.rollback()


@pytest.fixture(autouse=True)
def background_ai_analysis(monkeypatch: pytest.MonkeyPatch) -> AsyncMock:
    """Stop background AI checks from opening the real database; AI tests opt back in."""
    stub = AsyncMock()
    monkeypatch.setattr(ai_hooks, "run_ai_analysis", stub)
    return stub


@pytest.fixture
def test_app(db_session: AsyncSession) -> FastAPI:
    """Create a FastAPI app instance backed by the rollback-isolated test DB session."""
    app = create_app()

    async def _override_get_db() -> AsyncIterator[AsyncSession]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    return app


@pytest.fixture
async def api_client(test_app: FastAPI) -> AsyncIterator[AsyncClient]:
    """Provide an async HTTPX client wired to `test_app`."""
    transport = ASGITransport(app=test_app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client
