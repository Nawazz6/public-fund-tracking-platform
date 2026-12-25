import asyncio
import logging
from collections.abc import AsyncIterator
from typing import Any

from sqlalchemy import MetaData, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import (
    AsyncAttrs,
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from app.core.config import settings

_lifecycle_logger = logging.getLogger("app.lifecycle")

NAMING_CONVENTION: dict[str, str] = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(AsyncAttrs, DeclarativeBase):
    """Declarative base for all SQLAlchemy 2.0 ORM models."""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)


def build_async_engine(database_url: str | None = None) -> AsyncEngine:
    """Create a configured SQLAlchemy 2.0 async engine."""
    url = database_url or settings.DATABASE_URL
    engine_kwargs: dict[str, Any] = {"pool_pre_ping": True}
    if url.startswith("postgresql+asyncpg://"):
        engine_kwargs["connect_args"] = {"timeout": 3}
    return create_async_engine(url, **engine_kwargs)


engine: AsyncEngine = build_async_engine()

AsyncSessionLocal: async_sessionmaker[AsyncSession] = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


async def get_db() -> AsyncIterator[AsyncSession]:
    """Yield an async database session for FastAPI route dependencies."""
    async with AsyncSessionLocal() as session:
        yield session


async def check_db_connection(
    target_engine: AsyncEngine | None = None,
    timeout_seconds: float = 3.0,
) -> tuple[bool, str | None]:
    """Verify PostgreSQL connectivity via `SELECT 1` without raising unhandled errors."""
    db_engine = target_engine or engine

    async def _probe() -> None:
        async with db_engine.connect() as conn:
            await conn.execute(text("SELECT 1"))

    try:
        await asyncio.wait_for(_probe(), timeout=timeout_seconds)
        return True, None
    except (SQLAlchemyError, OSError, TimeoutError) as exc:
        _lifecycle_logger.warning("Database health check failed: %s", exc)
        return False, type(exc).__name__


async def dispose_engine() -> None:
    """Cleanly dispose pooled async DB connections on Server shutdown."""
    await engine.dispose()
