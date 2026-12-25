from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Application startup and shutdown lifecycle hook."""
    yield


app = FastAPI(
    title="Public Fund Tracking & Anomaly Detection Server",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.get("/api/v1/health", tags=["system"])
async def health_check() -> dict[str, str]:
    """Liveness health check endpoint for Phase 0 readiness verification."""
    return {"status": "ok", "service": "public-fund-tracking-server"}
