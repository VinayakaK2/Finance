from __future__ import annotations

import hashlib
import hmac
import secrets
from urllib.parse import urlparse

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

# OWASP minimum-recommended Argon2id settings: keeps auth fast and memory-safe on 512MB containers.
_hasher = PasswordHasher(time_cost=2, memory_cost=19456, parallelism=1)

# Pre-computed dummy hash to keep timing uniform when username does not exist.
_DUMMY_HASH = _hasher.hash("dummy-timing-equalization-password-never-used")

EXPECTED_CSRF_HEADER_VALUE = "FinanceLedger"


def hash_password(password: str) -> str:
    """Hash a plaintext password using Argon2id."""
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    """Verify plaintext password against Argon2id hash in constant time."""
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def dummy_verify_password(password: str) -> None:
    """Burn comparable Argon2id time for missing users to resist enumeration."""
    verify_password(_DUMMY_HASH, password)


def needs_password_rehash(password_hash: str) -> bool:
    try:
        return _hasher.check_needs_rehash(password_hash)
    except InvalidHashError:
        return False


def generate_session_token() -> str:
    """Generate a 256-bit CSPRNG opaque session token."""
    return secrets.token_urlsafe(32)


def hash_session_token(raw_token: str) -> str:
    """Return lowercase SHA-256 hex digest (64 chars) for DB storage."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def derive_csrf_token(raw_session_token: str, secret: str) -> str:
    """Derive a deterministic per-session CSRF token using HMAC-SHA256."""
    return hmac.new(
        secret.encode("utf-8"),
        f"csrf:{raw_session_token}".encode(),
        hashlib.sha256,
    ).hexdigest()


def verify_csrf_token(raw_session_token: str, provided_token: str, secret: str) -> bool:
    """Verify provided CSRF token in constant time."""
    if not raw_session_token or not provided_token:
        return False
    expected = derive_csrf_token(raw_session_token, secret)
    return hmac.compare_digest(expected, provided_token.strip())


def extract_origin(url: str) -> str | None:
    """Return normalized scheme://host[:port] origin from an Origin or Referer URL."""
    try:
        parsed = urlparse(url.strip())
    except ValueError:
        return None
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return None
    return f"{parsed.scheme}://{parsed.netloc}".lower()


def is_origin_allowed(
    origin: str | None,
    referer: str | None,
    allowed_origins: list[str],
    request_host: str | None = None,
) -> bool:
    """Verify Origin (or Referer fallback) against allowlist and optional same-host check."""
    candidate_raw = origin or referer
    if not candidate_raw:
        # No browser origin header present (e.g. non-browser API client); caller still checks custom header.
        return True
    if candidate_raw == "null":
        return False
    candidate = extract_origin(candidate_raw)
    if not candidate:
        return False
    normalized_allowed = {o.strip().rstrip("/").lower() for o in allowed_origins if o.strip()}
    if candidate in normalized_allowed:
        return True
    if request_host:
        host_lower = request_host.strip().lower()
        if candidate in (f"https://{host_lower}", f"http://{host_lower}"):
            return True
    return False
