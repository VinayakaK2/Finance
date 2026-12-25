from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.core.clock import today_ist
from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.core.errors import AppError, forbidden, too_many_requests
from app.core.middleware import (
    get_client_ip,
    login_rate_limiter,
    password_change_rate_limiter,
)
from app.core.security import EXPECTED_CSRF_HEADER_VALUE, derive_csrf_token
from app.modules.auth.dependencies import (
    enforce_csrf_header,
    enforce_origin_check,
    get_current_session,
    require_role,
)
from app.modules.auth.models import User
from app.modules.auth.schemas import (
    AuthSessionResponse,
    ChangePasswordRequest,
    ChangePasswordResponse,
    CreateUserRequest,
    LoginRequest,
    LogoutResponse,
    UpdateUserRequest,
    UserDTO,
    UserListResponse,
)
from app.modules.auth.service import (
    AuthenticatedSession,
    authenticate_and_create_session,
    change_password,
    create_user,
    list_users,
    resolve_session,
    revoke_session_by_token,
    update_user,
)

router = APIRouter(prefix="/auth", tags=["auth"])


def _set_session_cookie(response: Response, raw_token: str, settings: Settings) -> None:
    response.set_cookie(
        key=settings.effective_cookie_name,
        value=raw_token,
        max_age=settings.session_ttl_hours * 3600,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite=settings.session_cookie_samesite,
        domain=settings.session_cookie_domain or None,
        path="/",
    )


def _clear_session_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        key=settings.effective_cookie_name,
        path="/",
        domain=settings.session_cookie_domain or None,
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite=settings.session_cookie_samesite,
    )


@router.post("/login", response_model=AuthSessionResponse)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthSessionResponse:
    enforce_origin_check(request, settings)
    content_type = request.headers.get("content-type", "")
    xrw = request.headers.get("x-requested-with", "").strip()
    if xrw != EXPECTED_CSRF_HEADER_VALUE and "application/json" not in content_type.lower():
        raise forbidden("CSRF_REJECTED", "Missing required request header for login.")

    client_ip = get_client_ip(request)
    if settings.rate_limit_enabled:
        key = f"login:{client_ip or 'unknown'}"
        if not login_rate_limiter.allow(key, settings.login_rate_limit_per_minute):
            raise too_many_requests("RATE_LIMITED", "Too many login requests. Please wait a minute.")

    prior_token = request.cookies.get(settings.effective_cookie_name)
    user, raw_token = authenticate_and_create_session(
        db,
        identifier=payload.username,
        password=payload.password,
        settings=settings,
        prior_raw_token=prior_token,
        request_id=getattr(request.state, "request_id", None),
        ip_address=client_ip,
        user_agent=request.headers.get("user-agent"),
    )
    request.state.actor_user_id = user.id
    _set_session_cookie(response, raw_token, settings)
    return AuthSessionResponse(
        user=UserDTO.from_model(user),
        csrf_token=derive_csrf_token(raw_token, settings.effective_csrf_secret),
        business_date=today_ist().isoformat(),
    )


@router.post("/logout", response_model=LogoutResponse)
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> LogoutResponse:
    enforce_origin_check(request, settings)
    raw_token = request.cookies.get(settings.effective_cookie_name)
    if raw_token:
        enforce_csrf_header(request, raw_token, settings)
    actor_id: int | None = None
    if raw_token:
        try:
            sess = resolve_session(db, raw_token=raw_token, settings=settings)
            actor_id = sess.user.id
        except AppError:
            actor_id = None
    revoke_session_by_token(
        db,
        raw_token=raw_token,
        actor_user_id=actor_id,
        request_id=getattr(request.state, "request_id", None),
        ip_address=get_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    _clear_session_cookie(response, settings)
    return LogoutResponse()


@router.get("/me", response_model=AuthSessionResponse)
def me(
    auth_sess: AuthenticatedSession = Depends(get_current_session),
    settings: Settings = Depends(get_settings),
) -> AuthSessionResponse:
    return AuthSessionResponse(
        user=UserDTO.from_model(auth_sess.user),
        csrf_token=derive_csrf_token(auth_sess.raw_token, settings.effective_csrf_secret),
        business_date=today_ist().isoformat(),
    )


@router.post("/change-password", response_model=ChangePasswordResponse)
def update_own_password(
    payload: ChangePasswordRequest,
    request: Request,
    response: Response,
    auth_sess: AuthenticatedSession = Depends(get_current_session),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ChangePasswordResponse:
    client_ip = get_client_ip(request)
    if settings.rate_limit_enabled:
        key = f"pwchange:{auth_sess.user.id}:{client_ip or 'unknown'}"
        if not password_change_rate_limiter.allow(key, 5):
            raise too_many_requests(
                "RATE_LIMITED",
                "Too many password change attempts. Please wait a minute.",
            )
    user, new_raw_token = change_password(
        db,
        auth_sess=auth_sess,
        current_password=payload.current_password,
        new_password=payload.new_password,
        settings=settings,
        request_id=getattr(request.state, "request_id", None),
        ip_address=client_ip,
        user_agent=request.headers.get("user-agent"),
    )
    _set_session_cookie(response, new_raw_token, settings)
    return ChangePasswordResponse(
        user=UserDTO.from_model(user),
        csrf_token=derive_csrf_token(new_raw_token, settings.effective_csrf_secret),
    )


@router.get("/users", response_model=UserListResponse)
def get_users(
    _owner: User = Depends(require_role("OWNER")),
    db: Session = Depends(get_db),
) -> UserListResponse:
    return UserListResponse(items=[UserDTO.from_model(u) for u in list_users(db)])


@router.post("/users", response_model=UserDTO, status_code=status.HTTP_201_CREATED)
def post_user(
    payload: CreateUserRequest,
    request: Request,
    owner: User = Depends(require_role("OWNER")),
    db: Session = Depends(get_db),
) -> UserDTO:
    user = create_user(
        db,
        payload=payload,
        actor=owner,
        request_id=getattr(request.state, "request_id", None),
        ip_address=get_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    return UserDTO.from_model(user)


@router.patch("/users/{user_id}", response_model=UserDTO)
def patch_user(
    user_id: int,
    payload: UpdateUserRequest,
    request: Request,
    owner: User = Depends(require_role("OWNER")),
    db: Session = Depends(get_db),
) -> UserDTO:
    user = update_user(
        db,
        user_id=user_id,
        payload=payload,
        actor=owner,
        request_id=getattr(request.state, "request_id", None),
        ip_address=get_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    return UserDTO.from_model(user)
