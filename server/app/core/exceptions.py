import logging
from datetime import UTC, datetime
from http import HTTPStatus
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

PROBLEM_MEDIA_TYPE = "application/problem+json"
ERROR_TYPE_BASE = "https://errors.publicfunds.local"

_lifecycle_logger = logging.getLogger("app.lifecycle")

_STATUS_ERROR_CODES: dict[int, tuple[str, str]] = {
    400: ("BAD_REQUEST", "bad-request"),
    401: ("UNAUTHORIZED", "unauthorized"),
    403: ("FORBIDDEN_ACTION", "forbidden-action"),
    404: ("NOT_FOUND", "not-found"),
    405: ("METHOD_NOT_ALLOWED", "method-not-allowed"),
    409: ("RESOURCE_CONFLICT", "resource-conflict"),
    413: ("PAYLOAD_TOO_LARGE", "payload-too-large"),
    422: ("VALIDATION_ERROR", "validation-error"),
    500: ("INTERNAL_SERVER_ERROR", "internal-server-error"),
    502: ("BAD_GATEWAY", "bad-gateway"),
    503: ("SERVICE_UNAVAILABLE", "service-unavailable"),
}


class AppError(Exception):
    """Domain or infrastructure error serialized as RFC 7807 Problem Details."""

    def __init__(
        self,
        *,
        status_code: int,
        detail: str,
        error_code: str,
        title: str | None = None,
        problem_type: str | None = None,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail
        self.error_code = error_code
        self.title = title or _status_phrase(status_code)
        slug = error_code.lower().replace("_", "-")
        self.problem_type = problem_type or f"{ERROR_TYPE_BASE}/{slug}"
        self.details = details


def _status_phrase(status_code: int) -> str:
    try:
        return HTTPStatus(status_code).phrase
    except ValueError:
        return "Error"


def build_problem_response(
    *,
    status_code: int,
    title: str,
    detail: str,
    instance: str,
    error_code: str,
    problem_type: str | None = None,
    details: dict[str, Any] | None = None,
) -> JSONResponse:
    """Build an RFC 7807 `application/problem+json` response with project extensions."""
    slug = error_code.lower().replace("_", "-")
    payload: dict[str, Any] = {
        "type": problem_type or f"{ERROR_TYPE_BASE}/{slug}",
        "title": title,
        "status": status_code,
        "detail": detail,
        "instance": instance,
        "error_code": error_code,
        "timestamp": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }
    if details is not None:
        payload["details"] = details
    return JSONResponse(
        status_code=status_code,
        content=payload,
        media_type=PROBLEM_MEDIA_TYPE,
    )


def register_exception_handlers(app: FastAPI) -> None:
    """Attach global RFC 7807 exception handlers to the FastAPI application."""

    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
        return build_problem_response(
            status_code=exc.status_code,
            title=exc.title,
            detail=exc.detail,
            instance=request.url.path,
            error_code=exc.error_code,
            problem_type=exc.problem_type,
            details=exc.details,
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(
        request: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        error_code, slug = _STATUS_ERROR_CODES.get(
            exc.status_code, ("HTTP_ERROR", "http-error")
        )
        detail = exc.detail if isinstance(exc.detail, str) else _status_phrase(exc.status_code)
        details = exc.detail if isinstance(exc.detail, dict) else None
        return build_problem_response(
            status_code=exc.status_code,
            title=_status_phrase(exc.status_code),
            detail=detail,
            instance=request.url.path,
            error_code=error_code,
            problem_type=f"{ERROR_TYPE_BASE}/{slug}",
            details=details,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        formatted_errors = [
            {
                "field": ".".join(str(part) for part in err.get("loc", ())),
                "message": err.get("msg", "Invalid value"),
                "type": err.get("type", "value_error"),
            }
            for err in exc.errors()
        ]
        return build_problem_response(
            status_code=422,
            title="Validation Error",
            detail="Invalid form input. Please correct highlighted fields.",
            instance=request.url.path,
            error_code="VALIDATION_ERROR",
            problem_type=f"{ERROR_TYPE_BASE}/validation-error",
            details={"errors": formatted_errors},
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_exception(
        request: Request, exc: Exception
    ) -> JSONResponse:
        _lifecycle_logger.exception(
            "Unhandled exception on %s %s: %s",
            request.method,
            request.url.path,
            exc,
        )
        return build_problem_response(
            status_code=500,
            title="Internal Server Error",
            detail="An unexpected server error occurred.",
            instance=request.url.path,
            error_code="INTERNAL_SERVER_ERROR",
            problem_type=f"{ERROR_TYPE_BASE}/internal-server-error",
        )
