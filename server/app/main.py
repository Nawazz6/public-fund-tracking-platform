import asyncio
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from app.ai.model_loader import load_risk_model
from app.api.api_router import api_router
from app.api.v1.health import router as health_router
from app.blockchain.indexer import BlockchainEventIndexer
from app.core.config import Settings, get_settings
from app.core.exceptions import register_exception_handlers
from app.core.logging import configure_logging, get_stream_logger
from app.db.session import dispose_engine
from app.tasks.scheduler import build_scheduler


def _build_lifespan(cfg: Settings):
    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        """Application startup and shutdown lifecycle hook.

        Loads the Isolation Forest once (Phase 13), then runs the in-process Blockchain Event
        Indexer (Phase 7) and the APScheduler overdue milestone check (Phase 12).
        """
        lifecycle_logger = get_stream_logger("app.lifecycle")
        lifecycle_logger.info("Server startup initialized (env=%s).", cfg.ENVIRONMENT)

        indexer: BlockchainEventIndexer | None = None
        scheduler: AsyncIOScheduler | None = None
        if cfg.ENVIRONMENT != "test":
            await asyncio.to_thread(load_risk_model, cfg)
            try:
                indexer = BlockchainEventIndexer(app_settings=cfg)
                indexer.start()
                application.state.blockchain_indexer = indexer
            except Exception as exc:
                lifecycle_logger.warning(
                    "Blockchain event indexer did not start cleanly: %s", exc
                )
            try:
                scheduler = build_scheduler(cfg)
                scheduler.start()
                lifecycle_logger.info(
                    "Deadline scheduler started (every %d minute(s)).",
                    cfg.DEADLINE_CHECK_INTERVAL_MINUTES,
                )
            except Exception as exc:
                lifecycle_logger.warning("Deadline scheduler did not start cleanly: %s", exc)

        try:
            yield
        finally:
            if scheduler is not None and scheduler.running:
                scheduler.shutdown(wait=False)
            if indexer is not None:
                await indexer.stop()
            await dispose_engine()
            lifecycle_logger.info("Server shutdown complete; database engine disposed.")

    return lifespan


def create_app(app_settings: Settings | None = None) -> FastAPI:
    """Build and configure the FastAPI Server application."""
    cfg = app_settings or get_settings()
    configure_logging(cfg)
    access_logger = get_stream_logger("app.access")

    application = FastAPI(
        title="Public Fund Tracking & Anomaly Detection Server",
        version="0.1.0",
        lifespan=_build_lifespan(cfg),
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["Authorization", "Content-Type"],
    )

    @application.middleware("http")
    async def log_requests(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        start = time.perf_counter()
        response = await call_next(request)
        latency_ms = (time.perf_counter() - start) * 1000
        access_logger.info(
            "%s %s -> %d (%.1fms)",
            request.method,
            request.url.path,
            response.status_code,
            latency_ms,
        )
        return response

    register_exception_handlers(application)

    # Expose /health (Implementation Plan §14) and /api/v1/* (TRD §10)
    application.include_router(health_router)
    application.include_router(api_router)

    return application


app = create_app()
