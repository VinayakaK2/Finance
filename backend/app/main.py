from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.core.config import get_settings
from app.core.db import get_db
from app.core.errors import AppError, map_integrity_error
from app.core.logging import configure_logging
from app.core.middleware import BodySizeLimitMiddleware, RequestContextMiddleware
from app.modules.audit.router import router as audit_router
from app.modules.auth.router import router as auth_router
from app.modules.closures.router import router as closures_router
from app.modules.collections.router import router as collections_router
from app.modules.ledger.router import router as ledger_router
from app.modules.loans.router import router as loans_router
from app.modules.persons.router import router as persons_router
from app.modules.reports.router import dashboard_router, reports_router
from app.modules.settings.router import router as settings_router

logger = logging.getLogger("finance.app")


def _error_response(
    request: Request,
    *,
    status_code: int,
    code: str,
    message: str,
    details: dict[str, Any] | None = None,
) -> JSONResponse:
    req_id = getattr(request.state, "request_id", None) or ""
    request.state.error_code = code
    return JSONResponse(
        status_code=status_code,
        content={
            "error": {
                "code": code,
                "message": message,
                "details": details or {},
                "request_id": req_id,
            }
        },
        headers={"X-Request-ID": req_id} if req_id else None,
    )


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(settings.log_level)

    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        docs_url="/docs" if settings.docs_enabled else None,
        redoc_url="/redoc" if settings.docs_enabled else None,
        openapi_url="/openapi.json" if settings.docs_enabled else None,
    )

    # Note: Starlette executes middleware in LIFO order (last added runs outermost).
    # Register CORSMiddleware first so RequestContextMiddleware wraps preflights too (INFO-04).
    origins = settings.cors_origin_list
    if origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=origins,
            allow_credentials=True,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=[
                "Content-Type",
                "X-Requested-With",
                "X-CSRF-Token",
                "Idempotency-Key",
                "X-Request-ID",
            ],
            expose_headers=[
                "X-Request-ID",
                "X-Idempotent-Replay",
                "Content-Disposition",
                "X-Export-Truncated",
            ],
        )

    app.add_middleware(BodySizeLimitMiddleware)
    app.add_middleware(RequestContextMiddleware)

    if settings.is_production and settings.allowed_host_list:
        app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.allowed_host_list)

    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
        return _error_response(
            request,
            status_code=exc.status_code,
            code=exc.code,
            message=exc.message,
            details=exc.details,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        errors = exc.errors()
        sanitized: list[dict[str, Any]] = []
        has_invalid_decimal = False
        has_json_invalid = False
        for err in errors:
            err_type = str(err.get("type", ""))
            if err_type == "invalid_decimal":
                has_invalid_decimal = True
            if err_type == "json_invalid":
                has_json_invalid = True
            sanitized.append(
                {
                    "loc": [str(part) for part in err.get("loc", ())],
                    "msg": str(err.get("msg", "Invalid value.")),
                    "type": err_type,
                }
            )
        if has_json_invalid:
            return _error_response(
                request,
                status_code=400,
                code="BAD_REQUEST",
                message="Malformed JSON request body.",
                details={"errors": sanitized},
            )
        if has_invalid_decimal:
            return _error_response(
                request,
                status_code=400,
                code="INVALID_DECIMAL",
                message="Raw floating-point numbers are forbidden for monetary/percentage fields; send a decimal string.",
                details={"errors": sanitized},
            )
        return _error_response(
            request,
            status_code=422,
            code="VALIDATION_ERROR",
            message="One or more request fields failed validation.",
            details={"errors": sanitized},
        )

    @app.exception_handler(IntegrityError)
    async def handle_integrity_error(request: Request, exc: IntegrityError) -> JSONResponse:
        mapped = map_integrity_error(exc)
        return _error_response(
            request,
            status_code=mapped.status_code,
            code=mapped.code,
            message=mapped.message,
            details=mapped.details,
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = "NOT_FOUND" if exc.status_code == 404 else "HTTP_ERROR"
        if exc.status_code == 405:
            code = "METHOD_NOT_ALLOWED"
        return _error_response(
            request,
            status_code=exc.status_code,
            code=code,
            message=str(exc.detail),
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        logger.exception(
            "unhandled_exception",
            extra={
                "extra_fields": {
                    "request_id": getattr(request.state, "request_id", None),
                    "path": request.url.path,
                    "method": request.method,
                }
            },
        )
        return _error_response(
            request,
            status_code=500,
            code="INTERNAL_ERROR",
            message="An unexpected server error occurred. Please retry with the request ID.",
        )

    health_router = APIRouter(prefix="/health", tags=["health"])

    @health_router.get("/live")
    def health_live() -> dict[str, str]:
        return {"status": "ok"}

    @health_router.get("/ready")
    def health_ready(db: Session = Depends(get_db)) -> JSONResponse:
        try:
            db.execute(text("SELECT 1"))
            return JSONResponse(status_code=200, content={"status": "ready"})
        except SQLAlchemyError:
            return JSONResponse(status_code=503, content={"status": "degraded"})

    prefix = settings.api_v1_prefix.rstrip("/")
    app.include_router(health_router, prefix=prefix)
    app.include_router(auth_router, prefix=prefix)
    app.include_router(settings_router, prefix=prefix)
    app.include_router(persons_router, prefix=prefix)
    app.include_router(dashboard_router, prefix=prefix)
    app.include_router(loans_router, prefix=prefix)
    app.include_router(closures_router, prefix=prefix)
    app.include_router(collections_router, prefix=prefix)
    app.include_router(ledger_router, prefix=prefix)
    app.include_router(reports_router, prefix=prefix)
    app.include_router(audit_router, prefix=prefix)

    return app


app = create_app()
