import json
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

SERVER_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Typed Server settings loaded from `server/.env` and environment variables."""

    model_config = SettingsConfigDict(
        env_file=SERVER_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        env_ignore_empty=True,
    )

    # Server & environment
    ENVIRONMENT: Literal["development", "test", "production"] = "development"
    HOST: str = "127.0.0.1"
    PORT: int = Field(default=8000, ge=1, le=65535)
    CORS_ORIGINS: list[str] = Field(
        default_factory=lambda: ["http://localhost:5173", "http://127.0.0.1:5173"]
    )

    # PostgreSQL database
    DATABASE_URL: str = (
        "postgresql+asyncpg://postgres:postgres@127.0.0.1:5432/public_fund_db"
    )
    DATABASE_SYNC_URL: str = (
        "postgresql+psycopg://postgres:postgres@127.0.0.1:5432/public_fund_db"
    )

    # Authentication & security (TRD §8 / §22)
    JWT_SECRET_KEY: str = (
        "development_secret_key_change_in_production_min_32_bytes_long!"
    )
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = Field(default=60, ge=1)

    # Initial Platform Admin bootstrap defaults (dev/demo only — override via .env)
    BOOTSTRAP_ADMIN_EMAIL: str = "admin@publicfunds.gov"
    BOOTSTRAP_ADMIN_PASSWORD: str = "Admin@123456"
    BOOTSTRAP_ADMIN_NAME: str = "Platform Administrator"

    # Hardhat blockchain (TRD §11 / §13 / §14)
    BLOCKCHAIN_RPC_URL: str = "http://127.0.0.1:8545"
    BLOCKCHAIN_CHAIN_ID: int = 31337
    CONTRACT_ADDRESS: str = "0x5FbDB2315678afecb367f032d93F642f64180aa3"
    BLOCKCHAIN_SIGNER_PRIVATE_KEY: str = (
        "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
    )
    INDEXER_POLL_INTERVAL_SECONDS: int = Field(default=2, ge=1)

    # Pinata IPFS + offline demo fallback (TRD §15)
    IPFS_STORAGE_MODE: Literal["pinata", "local"] = "pinata"
    PINATA_API_KEY: str = ""
    PINATA_API_SECRET: str = ""
    PINATA_JWT: str = ""
    PINATA_GATEWAY_URL: str = "https://gateway.pinata.cloud/ipfs"
    IPFS_GATEWAY_URL: str = "https://ipfs.io/ipfs"

    # AI / ML (TRD §16)
    AI_RISK_THRESHOLD: int = Field(default=65, ge=0, le=100)
    AI_MODEL_PATH: str = "../ml/models/isolation_forest.joblib"

    # Scheduler (TRD §18)
    DEADLINE_CHECK_INTERVAL_MINUTES: int = Field(default=60, ge=1)

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: Any) -> list[str]:
        if isinstance(value, list):
            return [str(origin).strip() for origin in value if str(origin).strip()]
        if isinstance(value, str):
            raw = value.strip()
            if not raw:
                return []
            if raw.startswith("["):
                parsed = json.loads(raw)
                if isinstance(parsed, list):
                    return [str(origin).strip() for origin in parsed if str(origin).strip()]
            return [item.strip() for item in raw.split(",") if item.strip()]
        raise ValueError("CORS_ORIGINS must be a JSON array or comma-separated string.")

    def secret_values(self) -> tuple[str, ...]:
        """Return configured secret strings that must never appear in logs."""
        candidates = (
            self.JWT_SECRET_KEY,
            self.BOOTSTRAP_ADMIN_PASSWORD,
            self.BLOCKCHAIN_SIGNER_PRIVATE_KEY,
            self.PINATA_JWT,
            self.PINATA_API_SECRET,
            self.PINATA_API_KEY,
        )
        return tuple(
            val
            for val in candidates
            if val and len(val) >= 12 and not val.startswith("your_")
        )


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()


settings = get_settings()
