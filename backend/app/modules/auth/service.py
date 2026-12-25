from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.clock import now_utc
from app.core.config import Settings
from app.core.errors import (
    conflict,
    forbidden,
    map_integrity_error,
    not_found,
    unauthorized,
    unprocessable,
)
from app.core.security import (
    dummy_verify_password,
    generate_session_token,
    hash_password,
    hash_session_token,
    needs_password_rehash,
    verify_password,
)
from app.modules.audit.service import record_event
from app.modules.auth.models import SessionRecord, User
from app.modules.auth.schemas import CreateUserRequest, UpdateUserRequest

logger = logging.getLogger("finance.auth")


@dataclass(frozen=True)
class AuthenticatedSession:
    user: User
    session_record: SessionRecord
    raw_token: str


def _create_session_row(
    db: Session,
    *,
    user_id: int,
    settings: Settings,
    ip_address: str | None,
    user_agent: str | None,
) -> tuple[SessionRecord, str]:
    raw_token = generate_session_token()
    now = now_utc()
    record = SessionRecord(
        user_id=user_id,
        token_hash=hash_session_token(raw_token),
        created_at=now,
        last_seen_at=now,
        idle_expires_at=now + timedelta(minutes=settings.session_idle_timeout_minutes),
        expires_at=now + timedelta(hours=settings.session_ttl_hours),
        ip_address=ip_address,
        user_agent=user_agent[:512] if user_agent else None,
    )
    db.add(record)
    db.flush()
    return record, raw_token


def _find_user_for_login_locked(db: Session, lookup: str) -> User | None:
    """Lookup by username first, then email (deterministic, avoids cross-column 500), locked FOR UPDATE."""
    user = db.execute(
        select(User).where(User.username == lookup).with_for_update()
    ).scalar_one_or_none()
    if user is not None:
        return user
    return (
        db.execute(
            select(User)
            .where(func.lower(User.email) == lookup)
            .order_by(User.id.asc())
            .with_for_update()
        )
        .scalars()
        .first()
    )


def _check_cross_column_collision(
    db: Session,
    *,
    username: str,
    email: str | None,
    exclude_user_id: int | None = None,
) -> None:
    """Prevent User A's username from matching User B's email (SEC-09)."""
    filters = [func.lower(User.email) == username]
    if email:
        filters.append(User.username == email)
    stmt = select(User.id).where(or_(*filters))
    if exclude_user_id is not None:
        stmt = stmt.where(User.id != exclude_user_id)
    if db.execute(stmt).first() is not None:
        raise conflict(
            "DUPLICATE_USERNAME",
            "Username and email cannot collide with another account's login identifier.",
        )


def authenticate_and_create_session(
    db: Session,
    *,
    identifier: str,
    password: str,
    settings: Settings,
    prior_raw_token: str | None,
    request_id: str | None,
    ip_address: str | None,
    user_agent: str | None,
) -> tuple[User, str]:
    lookup = identifier.strip().lower()
    user = _find_user_for_login_locked(db, lookup)
    now = now_utc()

    if user is None:
        dummy_verify_password(password)
        logger.warning(
            "login_failed_unknown_user",
            extra={"extra_fields": {"request_id": request_id, "ip_address": ip_address}},
        )
        raise unauthorized("INVALID_CREDENTIALS", "Invalid username or password.")

    # Reset expired lockout window cleanly before evaluating this attempt (SEC-04).
    if user.locked_until is not None and user.locked_until <= now:
        user.failed_login_attempts = 0
        user.locked_until = None

    if not user.is_active:
        dummy_verify_password(password)
        logger.warning(
            "login_failed_disabled_user",
            extra={"extra_fields": {"request_id": request_id, "ip_address": ip_address}},
        )
        raise unauthorized("INVALID_CREDENTIALS", "Invalid username or password.")

    if user.locked_until is not None and user.locked_until > now:
        dummy_verify_password(password)
        logger.warning(
            "login_failed_locked_user",
            extra={"extra_fields": {"request_id": request_id, "ip_address": ip_address}},
        )
        raise unauthorized("INVALID_CREDENTIALS", "Invalid username or password.")

    if not verify_password(user.password_hash, password):
        user.failed_login_attempts += 1
        user.updated_at = now
        hit_lockout = user.failed_login_attempts >= settings.login_lockout_threshold
        if hit_lockout:
            user.locked_until = now + timedelta(minutes=settings.login_lockout_minutes)
            # Record audit event only on lockout transition (avoids unbounded audit bloat on spray).
            record_event(
                db,
                entity_type="AUTH",
                entity_id=user.id,
                action="LOGIN_LOCKED",
                actor_user_id=None,
                request_id=request_id,
                ip_address=ip_address,
                user_agent=user_agent,
                new_values={"failed_login_attempts": user.failed_login_attempts},
            )
        else:
            logger.warning(
                "login_failed_bad_password",
                extra={"extra_fields": {"request_id": request_id, "ip_address": ip_address}},
            )
        db.commit()
        raise unauthorized("INVALID_CREDENTIALS", "Invalid username or password.")

    # Successful login: reset counters, rehash if needed, revoke prior token (fixation defense).
    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login_at = now
    user.updated_at = now
    if needs_password_rehash(user.password_hash):
        user.password_hash = hash_password(password)

    if prior_raw_token:
        prior_hash = hash_session_token(prior_raw_token)
        db.execute(
            update(SessionRecord)
            .where(SessionRecord.token_hash == prior_hash, SessionRecord.revoked_at.is_(None))
            .values(revoked_at=now)
        )

    _session_row, raw_token = _create_session_row(
        db,
        user_id=user.id,
        settings=settings,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    record_event(
        db,
        entity_type="AUTH",
        entity_id=user.id,
        action="LOGIN_SUCCESS",
        actor_user_id=user.id,
        request_id=request_id,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.commit()
    return user, raw_token


def resolve_session(
    db: Session,
    *,
    raw_token: str | None,
    settings: Settings,
) -> AuthenticatedSession:
    if not raw_token:
        raise unauthorized("UNAUTHENTICATED", "Authentication required.")

    token_hash = hash_session_token(raw_token)
    row = db.execute(
        select(SessionRecord, User)
        .join(User, User.id == SessionRecord.user_id)
        .where(SessionRecord.token_hash == token_hash)
    ).first()

    if row is None:
        raise unauthorized("UNAUTHENTICATED", "Invalid session.")

    sess, user = row
    now = now_utc()
    if sess.revoked_at is not None or sess.expires_at <= now or sess.idle_expires_at <= now:
        raise unauthorized("SESSION_EXPIRED", "Your session has expired. Please sign in again.")
    if not user.is_active:
        raise forbidden("ACCOUNT_DISABLED", "This account has been deactivated.")

    if (now - sess.last_seen_at) >= timedelta(minutes=5):
        sess.last_seen_at = now
        sess.idle_expires_at = min(
            sess.expires_at,
            now + timedelta(minutes=settings.session_idle_timeout_minutes),
        )
        db.commit()

    return AuthenticatedSession(user=user, session_record=sess, raw_token=raw_token)


def revoke_session_by_token(
    db: Session,
    *,
    raw_token: str | None,
    actor_user_id: int | None,
    request_id: str | None,
    ip_address: str | None,
    user_agent: str | None,
) -> None:
    if not raw_token:
        return
    now = now_utc()
    token_hash = hash_session_token(raw_token)
    db.execute(
        update(SessionRecord)
        .where(SessionRecord.token_hash == token_hash, SessionRecord.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    if actor_user_id is not None:
        record_event(
            db,
            entity_type="AUTH",
            entity_id=actor_user_id,
            action="LOGOUT",
            actor_user_id=actor_user_id,
            request_id=request_id,
            ip_address=ip_address,
            user_agent=user_agent,
        )
    db.commit()


def revoke_all_user_sessions(
    db: Session, user_id: int, *, except_session_id: int | None = None
) -> None:
    now = now_utc()
    stmt = update(SessionRecord).where(
        SessionRecord.user_id == user_id,
        SessionRecord.revoked_at.is_(None),
    )
    if except_session_id is not None:
        stmt = stmt.where(SessionRecord.id != except_session_id)
    db.execute(stmt.values(revoked_at=now))


def change_password(
    db: Session,
    *,
    auth_sess: AuthenticatedSession,
    current_password: str,
    new_password: str,
    settings: Settings,
    request_id: str | None,
    ip_address: str | None,
    user_agent: str | None,
) -> tuple[User, str]:
    user = db.execute(
        select(User).where(User.id == auth_sess.user.id).with_for_update()
    ).scalar_one_or_none()
    if user is None:
        raise unauthorized()
    if not verify_password(user.password_hash, current_password):
        raise unauthorized("INVALID_CREDENTIALS", "Current password is incorrect.")
    if current_password == new_password:
        raise unprocessable("VALIDATION_ERROR", "New password must differ from current password.")

    now = now_utc()
    user.password_hash = hash_password(new_password)
    user.must_change_password = False
    user.failed_login_attempts = 0
    user.locked_until = None
    user.updated_at = now
    revoke_all_user_sessions(db, user.id)
    _new_sess, new_raw_token = _create_session_row(
        db,
        user_id=user.id,
        settings=settings,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    record_event(
        db,
        entity_type="USER",
        entity_id=user.id,
        action="PASSWORD_CHANGED",
        actor_user_id=user.id,
        request_id=request_id,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.commit()
    return user, new_raw_token


def list_users(db: Session) -> list[User]:
    return list(db.execute(select(User).order_by(User.id.asc())).scalars().all())


def create_user(
    db: Session,
    *,
    payload: CreateUserRequest,
    actor: User,
    request_id: str | None,
    ip_address: str | None,
    user_agent: str | None,
) -> User:
    _check_cross_column_collision(db, username=payload.username, email=payload.email)
    user = User(
        username=payload.username,
        email=payload.email,
        password_hash=hash_password(payload.password),
        display_name=payload.display_name,
        role=payload.role,
        preferred_language=payload.preferred_language,
        is_active=True,
        must_change_password=payload.must_change_password,
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise map_integrity_error(exc) from exc

    record_event(
        db,
        entity_type="USER",
        entity_id=user.id,
        action="USER_CREATED",
        actor_user_id=actor.id,
        request_id=request_id,
        ip_address=ip_address,
        user_agent=user_agent,
        new_values={
            "username": user.username,
            "email": user.email,
            "display_name": user.display_name,
            "role": user.role,
            "preferred_language": user.preferred_language,
        },
    )
    db.commit()
    db.refresh(user)
    return user


def update_user(
    db: Session,
    *,
    user_id: int,
    payload: UpdateUserRequest,
    actor: User,
    request_id: str | None,
    ip_address: str | None,
    user_agent: str | None,
) -> User:
    # Lock active owners deterministically when role/active status may change (P1-2).
    if payload.role is not None or payload.is_active is not None:
        db.execute(
            select(User.id)
            .where(User.role == "OWNER", User.is_active.is_(True))
            .order_by(User.id.asc())
            .with_for_update()
        ).all()

    user = db.execute(select(User).where(User.id == user_id).with_for_update()).scalar_one_or_none()
    if user is None:
        raise not_found("User not found.")

    if user.id == actor.id and payload.is_active is False:
        raise unprocessable("VALIDATION_ERROR", "You cannot deactivate your own account.")
    if user.id == actor.id and payload.role is not None and payload.role != user.role:
        raise unprocessable("VALIDATION_ERROR", "You cannot change your own role.")

    new_role = payload.role if payload.role is not None else user.role
    new_active = payload.is_active if payload.is_active is not None else user.is_active
    if user.role == "OWNER" and user.is_active and (new_role != "OWNER" or not new_active):
        other_owners = db.execute(
            select(func.count(User.id)).where(
                User.role == "OWNER",
                User.is_active.is_(True),
                User.id != user.id,
            )
        ).scalar_one()
        if int(other_owners) == 0:
            raise unprocessable(
                "VALIDATION_ERROR",
                "Cannot demote or deactivate the last active OWNER account.",
            )

    fields = payload.model_fields_set
    if "email" in fields:
        _check_cross_column_collision(
            db, username=user.username, email=payload.email, exclude_user_id=user.id
        )

    old_values = {
        "display_name": user.display_name,
        "email": user.email,
        "role": user.role,
        "is_active": user.is_active,
        "preferred_language": user.preferred_language,
        "must_change_password": user.must_change_password,
    }

    role_changed = False
    if "display_name" in fields and payload.display_name is not None:
        user.display_name = payload.display_name
    if "email" in fields:
        user.email = payload.email
    if "role" in fields and payload.role is not None and payload.role != user.role:
        user.role = payload.role
        role_changed = True
    if "preferred_language" in fields and payload.preferred_language is not None:
        user.preferred_language = payload.preferred_language
    if "is_active" in fields and payload.is_active is not None:
        user.is_active = payload.is_active
        if not payload.is_active:
            revoke_all_user_sessions(db, user.id)
    if role_changed:
        revoke_all_user_sessions(db, user.id)
    if "reset_password" in fields and payload.reset_password is not None:
        user.password_hash = hash_password(payload.reset_password)
        user.failed_login_attempts = 0
        user.locked_until = None
        user.must_change_password = (
            payload.must_change_password if payload.must_change_password is not None else True
        )
        revoke_all_user_sessions(db, user.id)
    elif "must_change_password" in fields and payload.must_change_password is not None:
        user.must_change_password = payload.must_change_password

    user.updated_at = now_utc()
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise map_integrity_error(exc) from exc

    new_values = {
        "display_name": user.display_name,
        "email": user.email,
        "role": user.role,
        "is_active": user.is_active,
        "preferred_language": user.preferred_language,
        "must_change_password": user.must_change_password,
        "password_reset": "reset_password" in fields and payload.reset_password is not None,
    }
    record_event(
        db,
        entity_type="USER",
        entity_id=user.id,
        action="USER_UPDATED",
        actor_user_id=actor.id,
        request_id=request_id,
        ip_address=ip_address,
        user_agent=user_agent,
        old_values=old_values,
        new_values=new_values,
    )
    db.commit()
    db.refresh(user)
    return user
