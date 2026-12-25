import logging
import re
from collections.abc import Iterable
from typing import Any

from app.core.config import Settings, get_settings

LOG_STREAMS: tuple[str, ...] = (
    "app.access",
    "app.lifecycle",
    "app.blockchain",
    "app.ai",
)

_BEARER_JWT_RE = re.compile(
    r"(Bearer\s+)(eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)",
    re.IGNORECASE,
)
_RAW_JWT_RE = re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b")
_PRIVATE_KEY_RE = re.compile(
    r"(?i)((?:blockchain_signer_)?private_key\s*[:=]\s*['\"]?)(0x[a-fA-F0-9]{64})(['\"]?)"
)
_SECRET_KV_RE = re.compile(
    r"(?i)(['\"]?(?:password|password_hash|jwt_secret_key|pinata_jwt|"
    r"pinata_api_secret|pinata_api_key)['\"]?\s*[:=]\s*['\"]?)([^\s,'\"}\]]+)(['\"]?)"
)


def redact_sensitive_text(text: str, extra_secrets: Iterable[str] = ()) -> str:
    """Mask JWTs, passwords, private keys, and Pinata credentials per TRD §23.2."""
    redacted = _BEARER_JWT_RE.sub(r"\1eyJ...[REDACTED]", text)
    redacted = _RAW_JWT_RE.sub("eyJ...[REDACTED]", redacted)
    redacted = _PRIVATE_KEY_RE.sub(r"\1[REDACTED]\3", redacted)
    redacted = _SECRET_KV_RE.sub(r"\1[REDACTED]\3", redacted)
    for secret in extra_secrets:
        if secret and secret in redacted:
            redacted = redacted.replace(secret, "[REDACTED]")
    return redacted


class SensitiveDataFilter(logging.Filter):
    """Logging filter that strips sensitive values from formatted log messages."""

    def __init__(self, secrets: Iterable[str] = ()) -> None:
        super().__init__()
        self._secrets = tuple(secrets)

    def _redact_arg(self, value: Any) -> Any:
        if isinstance(value, str):
            return redact_sensitive_text(value, self._secrets)
        return value

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = redact_sensitive_text(record.msg, self._secrets)
        if record.args:
            if isinstance(record.args, dict):
                record.args = {k: self._redact_arg(v) for k, v in record.args.items()}
            elif isinstance(record.args, tuple):
                record.args = tuple(self._redact_arg(v) for v in record.args)
        return True


def configure_logging(app_settings: Settings | None = None) -> dict[str, logging.Logger]:
    """Configure the four structured operational log streams with secret redaction."""
    cfg = app_settings or get_settings()
    level = logging.DEBUG if cfg.ENVIRONMENT == "development" else logging.INFO
    formatter = logging.Formatter(
        fmt="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
        datefmt="%Y-%m-%dT%H:%M:%S%z",
    )
    redaction_filter = SensitiveDataFilter(cfg.secret_values())

    configured: dict[str, logging.Logger] = {}
    for stream_name in LOG_STREAMS:
        logger = logging.getLogger(stream_name)
        logger.setLevel(level)
        logger.propagate = False
        if not logger.handlers:
            handler = logging.StreamHandler()
            handler.setFormatter(formatter)
            handler.addFilter(redaction_filter)
            logger.addHandler(handler)
        else:
            for existing in logger.handlers:
                existing.setFormatter(formatter)
                if not any(isinstance(f, SensitiveDataFilter) for f in existing.filters):
                    existing.addFilter(redaction_filter)
        configured[stream_name] = logger

    return configured


def get_stream_logger(stream_name: str) -> logging.Logger:
    """Return one of the four named operational loggers."""
    return logging.getLogger(stream_name)
