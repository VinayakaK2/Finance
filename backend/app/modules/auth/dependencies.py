from __future__ import annotations

from collections.abc import Callable

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.core.errors import forbidden
from app.core.security import (
    EXPECTED_CSRF_HEADER_VALUE,
    is_origin_allowed,
    verify_csrf_token,
)
from app.modules.auth.models import User
from app.modules.auth.service import AuthenticatedSession, resolve_session

# Endpoints allowed while must_change_password == True (SEC-08)
_PASSWORD_CHANGE_ALLOWED_SUFFIXES = (
    "/auth/me",
    "/auth/change-password",
    "/auth/logout",
)


def enforce_origin_check(request: Request, settings: Settings) -> None:
    allowed = list(settings.cors_origin_list)
    if settings.frontend_base_url:
        allowed.append(settings.frontend_base_url.rstrip("/"))
    origin = request.headers.get("origin")
    referer = request.headers.get("referer")
    # Never blindly trust spoofable X-Forwarded-Host; only allow same-host match if host is explicitly allowed or non-prod.
    raw_host = request.headers.get("host", "").split(":", 1)[0].strip().lower()
    request_host: str | None = None
    if raw_host and (not settings.is_production or raw_host in settings.allowed_host_list):
        request_host = request.headers.get("host")
    if not is_origin_allowed(origin, referer, allowed, request_host=request_host):
        raise forbidden("CSRF_REJECTED", "Request origin is not allowed.")


def enforce_csrf_header(
    request: Request,
    raw_token: str | None,
    settings: Settings,
) -> None:
    xrw = request.headers.get("x-requested-with", "").strip()
    csrf_hdr = request.headers.get("x-csrf-token", "").strip()
    header_ok = xrw == EXPECTED_CSRF_HEADER_VALUE or verify_csrf_token(
        raw_token or "",
        csrf_hdr,
        settings.effective_csrf_secret,
    )
    if not header_ok:
        raise forbidden(
            "CSRF_REJECTED",
            "Missing required CSRF header (X-Requested-With: FinanceLedger or X-CSRF-Token).",
        )


def get_current_session(
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthenticatedSession:
    raw_token = request.cookies.get(settings.effective_cookie_name)
    auth_sess = resolve_session(db, raw_token=raw_token, settings=settings)
    request.state.actor_user_id = auth_sess.user.id

    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        enforce_origin_check(request, settings)
        enforce_csrf_header(request, raw_token, settings)

    if auth_sess.user.must_change_password:
        path = request.url.path.rstrip("/")
        if not any(path.endswith(suffix) for suffix in _PASSWORD_CHANGE_ALLOWED_SUFFIXES):
            raise forbidden(
                "PASSWORD_CHANGE_REQUIRED",
                "You must change your temporary password before accessing the system.",
            )

    return auth_sess


def get_current_user(
    auth_sess: AuthenticatedSession = Depends(get_current_session),
) -> User:
    return auth_sess.user


def require_role(*allowed_roles: str) -> Callable[..., User]:
    def _dep(user: User = Depends(get_current_user)) -> User:
        if user.role not in allowed_roles:
            raise forbidden("FORBIDDEN", "You do not have permission to perform this action.")
        return user

    return _dep
