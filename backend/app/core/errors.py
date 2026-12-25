from __future__ import annotations

from typing import Any

from sqlalchemy.exc import IntegrityError


class AppError(Exception):
    """Structured domain/application error mapped directly to the JSON error envelope."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details or {}


def bad_request(code: str, message: str, details: dict[str, Any] | None = None) -> AppError:
    return AppError(400, code, message, details)


def unauthorized(code: str = "UNAUTHENTICATED", message: str = "Authentication required.") -> AppError:
    return AppError(401, code, message)


def forbidden(code: str = "FORBIDDEN", message: str = "Insufficient permissions.") -> AppError:
    return AppError(403, code, message)


def not_found(message: str = "Requested resource was not found.", details: dict[str, Any] | None = None) -> AppError:
    return AppError(404, "NOT_FOUND", message, details)


def conflict(code: str, message: str, details: dict[str, Any] | None = None) -> AppError:
    return AppError(409, code, message, details)


def unprocessable(code: str, message: str, details: dict[str, Any] | None = None) -> AppError:
    return AppError(422, code, message, details)


def too_many_requests(code: str, message: str, details: dict[str, Any] | None = None) -> AppError:
    return AppError(429, code, message, details)


def extract_constraint_name(exc: IntegrityError) -> str | None:
    """Extract PostgreSQL constraint/index name safely from psycopg v3 IntegrityError."""
    orig = getattr(exc, "orig", None)
    if orig is None:
        return None
    diag = getattr(orig, "diag", None)
    if diag is not None:
        name = getattr(diag, "constraint_name", None)
        if name:
            return str(name)
    return None


def map_integrity_error(exc: IntegrityError) -> AppError:
    """Map known PostgreSQL constraint violations to safe client-facing errors."""
    cname = extract_constraint_name(exc)
    if cname == "uq_collection_entries_active_loan_date":
        return conflict(
            "ALREADY_RECORDED_FOR_DATE",
            "An active collection entry already exists for this loan on the selected date.",
        )
    if cname == "uq_collection_entries_idempotency_key":
        return conflict(
            "IDEMPOTENCY_IN_PROGRESS",
            "A request with this idempotency key is already being processed or recorded.",
        )
    if cname == "uq_completion_adjustments_active_loan":
        return conflict(
            "LOAN_ALREADY_COMPLETED",
            "This loan already has an active completion adjustment.",
        )
    if cname == "uq_users_username":
        return conflict("DUPLICATE_USERNAME", "A user with this username already exists.")
    if cname == "uq_users_email":
        return conflict("DUPLICATE_EMAIL", "A user with this email already exists.")
    if cname == "uq_idempotency_keys_user_key":
        return conflict(
            "IDEMPOTENCY_IN_PROGRESS",
            "This idempotency key is already in use.",
        )
    if cname and cname.startswith("ck_"):
        return unprocessable(
            "VALIDATION_ERROR",
            "The submitted values violate a financial or data integrity constraint.",
        )
    return conflict("CONFLICT", "The operation conflicted with existing data.")
