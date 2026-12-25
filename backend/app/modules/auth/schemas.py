from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.clock import format_utc_iso
from app.core.unicode_norm import normalize_optional_text, normalize_required_name
from app.modules.auth.models import User


class UserDTO(BaseModel):
    id: int
    username: str
    email: str | None
    display_name: str
    role: Literal["OWNER", "OPERATOR"]
    preferred_language: Literal["kn", "en"]
    is_active: bool
    must_change_password: bool
    last_login_at: str | None
    created_at: str
    updated_at: str

    @classmethod
    def from_model(cls, user: User) -> UserDTO:
        return cls(
            id=user.id,
            username=user.username,
            email=user.email,
            display_name=user.display_name,
            role=user.role,  # type: ignore[arg-type]
            preferred_language=user.preferred_language,  # type: ignore[arg-type]
            is_active=user.is_active,
            must_change_password=user.must_change_password,
            last_login_at=format_utc_iso(user.last_login_at),
            created_at=format_utc_iso(user.created_at) or "",
            updated_at=format_utc_iso(user.updated_at) or "",
        )


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=1, max_length=256)


class AuthSessionResponse(BaseModel):
    user: UserDTO
    csrf_token: str
    business_date: str


class LogoutResponse(BaseModel):
    status: str = "logged_out"


class ChangePasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=10, max_length=256)


class ChangePasswordResponse(BaseModel):
    status: str = "password_changed"
    user: UserDTO
    csrf_token: str


class UserListResponse(BaseModel):
    items: list[UserDTO]


class CreateUserRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=3, max_length=64)
    email: str | None = Field(default=None, max_length=160)
    display_name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=10, max_length=256)
    role: Literal["OWNER", "OPERATOR"] = "OPERATOR"
    preferred_language: Literal["kn", "en"] = "kn"
    must_change_password: bool = True

    @field_validator("username")
    @classmethod
    def _norm_username(cls, value: str) -> str:
        norm = value.strip().lower()
        if len(norm) < 3 or any(ch.isspace() for ch in norm):
            raise ValueError("Username must be at least 3 characters without spaces.")
        return norm

    @field_validator("email")
    @classmethod
    def _norm_email(cls, value: str | None) -> str | None:
        cleaned = normalize_optional_text(value, "Email", max_len=160)
        if cleaned is None:
            return None
        lowered = cleaned.lower()
        if "@" not in lowered or " " in lowered or lowered.startswith("@") or lowered.endswith("@"):
            raise ValueError("Email address is invalid.")
        local, _, domain = lowered.partition("@")
        if not local or "." not in domain or domain.startswith(".") or domain.endswith("."):
            raise ValueError("Email address is invalid.")
        return lowered

    @field_validator("display_name")
    @classmethod
    def _norm_display_name(cls, value: str) -> str:
        return normalize_required_name(value, "Display name", max_len=120)


class UpdateUserRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: str | None = Field(default=None, max_length=120)
    email: str | None = Field(default=None, max_length=160)
    role: Literal["OWNER", "OPERATOR"] | None = None
    is_active: bool | None = None
    preferred_language: Literal["kn", "en"] | None = None
    reset_password: str | None = Field(default=None, min_length=10, max_length=256)
    must_change_password: bool | None = None

    @field_validator("display_name")
    @classmethod
    def _norm_display_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return normalize_required_name(value, "Display name", max_len=120)

    @field_validator("email")
    @classmethod
    def _norm_email(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = normalize_optional_text(value, "Email", max_len=160)
        if cleaned is None:
            return None
        lowered = cleaned.lower()
        if "@" not in lowered or " " in lowered:
            raise ValueError("Email address is invalid.")
        return lowered
