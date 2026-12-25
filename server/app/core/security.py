import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import bcrypt
import jwt
from jwt import ExpiredSignatureError, InvalidTokenError

from app.core.config import Settings, get_settings
from app.core.exceptions import AppError

BCRYPT_ROUNDS = 12
BCRYPT_MAX_BYTES = 72


def hash_password(plain_password: str, *, rounds: int = BCRYPT_ROUNDS) -> str:
    """Hash a plaintext password directly with bcrypt (12 rounds per TRD §8.1)."""
    if not plain_password:
        raise ValueError("Password must not be empty.")
    encoded = plain_password.encode("utf-8")
    if len(encoded) > BCRYPT_MAX_BYTES:
        raise ValueError(f"Password must not exceed {BCRYPT_MAX_BYTES} UTF-8 bytes.")
    salt = bcrypt.gensalt(rounds=rounds)
    return bcrypt.hashpw(encoded, salt).decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify a plaintext password against a stored bcrypt hash."""
    if not plain_password or not password_hash:
        return False
    encoded_password = plain_password.encode("utf-8")
    if len(encoded_password) > BCRYPT_MAX_BYTES:
        return False
    try:
        return bcrypt.checkpw(encoded_password, password_hash.encode("utf-8"))
    except ValueError:
        return False


def create_access_token(
    *,
    user_id: uuid.UUID | str,
    email: str,
    role: str,
    full_name: str,
    expires_delta: timedelta | None = None,
    app_settings: Settings | None = None,
) -> tuple[str, int]:
    """Issue a signed HS256 JWT carrying TRD §8.2 identity claims.

    Returns `(encoded_token, expires_in_seconds)`.
    """
    cfg = app_settings or get_settings()
    delta = expires_delta or timedelta(minutes=cfg.ACCESS_TOKEN_EXPIRE_MINUTES)
    now = datetime.now(UTC)
    expires_at = now + delta

    payload: dict[str, Any] = {
        "sub": str(user_id),
        "email": email,
        "role": role,
        "name": full_name,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
        "jti": str(uuid.uuid4()),
    }
    token = jwt.encode(payload, cfg.JWT_SECRET_KEY, algorithm=cfg.JWT_ALGORITHM)
    return token, int(delta.total_seconds())


def decode_access_token(
    token: str,
    *,
    app_settings: Settings | None = None,
) -> dict[str, Any]:
    """Verify signature and expiry of an HS256 JWT and return its payload."""
    cfg = app_settings or get_settings()
    try:
        payload = jwt.decode(
            token,
            cfg.JWT_SECRET_KEY,
            algorithms=[cfg.JWT_ALGORITHM],
            options={"require": ["sub", "exp", "iat"]},
        )
    except ExpiredSignatureError as exc:
        raise AppError(
            status_code=401,
            detail="Your session has expired. Please sign in again.",
            error_code="TOKEN_EXPIRED",
        ) from exc
    except InvalidTokenError as exc:
        raise AppError(
            status_code=401,
            detail="Invalid authentication token.",
            error_code="INVALID_TOKEN",
        ) from exc

    if not isinstance(payload, dict) or not payload.get("sub"):
        raise AppError(
            status_code=401,
            detail="Invalid authentication token.",
            error_code="INVALID_TOKEN",
        )
    return payload
