import logging

from httpx import ASGITransport, AsyncClient
from pydantic import BaseModel

from app.core.config import Settings
from app.core.exceptions import AppError
from app.core.logging import (
    LOG_STREAMS,
    SensitiveDataFilter,
    configure_logging,
    redact_sensitive_text,
)
from app.main import create_app


def test_settings_parse_cors_origins_json_and_csv() -> None:
    json_cfg = Settings(
        _env_file=None,
        CORS_ORIGINS='["http://localhost:5173", "http://127.0.0.1:5173"]',
    )
    assert json_cfg.CORS_ORIGINS == ["http://localhost:5173", "http://127.0.0.1:5173"]

    csv_cfg = Settings(
        _env_file=None,
        CORS_ORIGINS="http://localhost:5173, http://127.0.0.1:5173",
    )
    assert csv_cfg.CORS_ORIGINS == ["http://localhost:5173", "http://127.0.0.1:5173"]


def test_configure_logging_creates_four_streams_and_redacts_secrets() -> None:
    cfg = Settings(
        _env_file=None,
        JWT_SECRET_KEY="super_secret_jwt_signing_key_for_testing_only",
        PINATA_JWT="pinata_jwt_secret_value_123456",
    )
    streams = configure_logging(cfg)
    assert set(streams.keys()) == set(LOG_STREAMS)

    fake_jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c3JfMSJ9.signaturepart12345"
    fake_priv = "0x" + "ab" * 32
    raw = (
        f"Authorization: Bearer {fake_jwt} | "
        f"BLOCKCHAIN_SIGNER_PRIVATE_KEY={fake_priv} | "
        f"password=MySecretPassword! | "
        f"pinata={cfg.PINATA_JWT}"
    )
    sanitized = redact_sensitive_text(raw, cfg.secret_values())
    assert fake_jwt not in sanitized
    assert "Bearer eyJ...[REDACTED]" in sanitized
    assert fake_priv not in sanitized
    assert "MySecretPassword!" not in sanitized
    assert cfg.PINATA_JWT not in sanitized

    log_filter = SensitiveDataFilter(cfg.secret_values())
    record = logging.LogRecord(
        name="app.access",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg="Token %s and secret %s",
        args=(f"Bearer {fake_jwt}", cfg.JWT_SECRET_KEY),
        exc_info=None,
    )
    assert log_filter.filter(record) is True
    formatted = record.getMessage()
    assert fake_jwt not in formatted
    assert cfg.JWT_SECRET_KEY not in formatted


async def test_rfc7807_problem_details_for_app_http_validation_and_unhandled_errors() -> None:
    test_app = create_app()

    class SamplePayload(BaseModel):
        amount: int

    @test_app.get("/_test/conflict")
    async def trigger_conflict() -> None:
        raise AppError(
            status_code=409,
            title="Resource Conflict",
            detail="A fund release request is already active for this milestone.",
            error_code="RESOURCE_CONFLICT",
            details={"milestone_id": "ms-1"},
        )

    @test_app.post("/_test/validate")
    async def trigger_validation(payload: SamplePayload) -> dict[str, int]:
        return {"amount": payload.amount}

    @test_app.get("/_test/crash")
    async def trigger_crash() -> None:
        raise RuntimeError("secret-internal-stack-message")

    transport = ASGITransport(app=test_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        # 1. Domain AppError (409)
        conflict = await client.get("/_test/conflict")
        assert conflict.status_code == 409
        assert conflict.headers["content-type"].startswith("application/problem+json")
        c_body = conflict.json()
        assert c_body["type"] == "https://errors.publicfunds.local/resource-conflict"
        assert c_body["title"] == "Resource Conflict"
        assert c_body["status"] == 409
        assert c_body["instance"] == "/_test/conflict"
        assert c_body["error_code"] == "RESOURCE_CONFLICT"
        assert c_body["details"] == {"milestone_id": "ms-1"}
        assert "timestamp" in c_body

        # 2. HTTP 404 via StarletteHTTPException
        missing = await client.get("/api/v1/does-not-exist")
        assert missing.status_code == 404
        assert missing.headers["content-type"].startswith("application/problem+json")
        m_body = missing.json()
        assert m_body["error_code"] == "NOT_FOUND"
        assert m_body["instance"] == "/api/v1/does-not-exist"

        # 3. RequestValidationError (422)
        invalid = await client.post("/_test/validate", json={"amount": "not-an-int"})
        assert invalid.status_code == 422
        assert invalid.headers["content-type"].startswith("application/problem+json")
        v_body = invalid.json()
        assert v_body["error_code"] == "VALIDATION_ERROR"
        assert len(v_body["details"]["errors"]) == 1
        assert v_body["details"]["errors"][0]["field"] == "body.amount"

        # 4. Generic unhandled Exception (500 — no internal leak)
        crashed = await client.get("/_test/crash")
        assert crashed.status_code == 500
        assert crashed.headers["content-type"].startswith("application/problem+json")
        e_body = crashed.json()
        assert e_body["error_code"] == "INTERNAL_SERVER_ERROR"
        assert "secret-internal-stack-message" not in e_body["detail"]


async def test_cors_allows_configured_client_origin() -> None:
    test_app = create_app()
    transport = ASGITransport(app=test_app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.options(
            "/api/v1/health",
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "GET",
            },
        )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
