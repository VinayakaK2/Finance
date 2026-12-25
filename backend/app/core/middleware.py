from __future__ import annotations

import ipaddress
import logging
import re
import time
import uuid
from collections import OrderedDict, deque
from collections.abc import Callable
from threading import Lock

from fastapi import Request, Response
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.config import get_settings

logger = logging.getLogger("finance.http")

_SAFE_REQ_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")


def _validate_ip(candidate: str | None) -> str | None:
    if not candidate:
        return None
    try:
        return str(ipaddress.ip_address(candidate.strip()))
    except ValueError:
        return None


def get_client_ip(request: Request) -> str | None:
    """Extract validated IPv4/IPv6 client IP without trusting spoofable leftmost X-Forwarded-For.

    When TRUSTED_PROXY_COUNT > 0, pick the trusted hop counting from the right of X-Forwarded-For.
    Otherwise use the direct socket peer (which Uvicorn sets cleanly when --forwarded-allow-ips is configured).
    """
    trusted_proxies = get_settings().trusted_proxy_count
    if trusted_proxies > 0:
        xff = request.headers.get("x-forwarded-for")
        if xff:
            valid_hops = [
                ip for part in xff.split(",") if (ip := _validate_ip(part)) is not None
            ]
            if valid_hops:
                idx = max(0, len(valid_hops) - trusted_proxies)
                return valid_hops[idx]
    if request.client and request.client.host:
        return _validate_ip(request.client.host)
    return None


class InMemoryRateLimiter:
    """Bounded sliding-window per-key rate limiter with TTL eviction (OOM-safe)."""

    def __init__(self, *, max_keys: int = 10_000, sweep_interval: int = 256) -> None:
        self._hits: OrderedDict[str, deque[float]] = OrderedDict()
        self._max_keys = max_keys
        self._sweep_interval = sweep_interval
        self._ops = 0
        self._lock = Lock()

    def _evict_expired(self, cutoff: float) -> None:
        stale_keys = [
            key for key, dq in self._hits.items() if not dq or dq[-1] < cutoff
        ]
        for key in stale_keys:
            self._hits.pop(key, None)

    def allow(self, key: str, limit: int, window_seconds: float = 60.0) -> bool:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            self._ops += 1
            if self._ops >= self._sweep_interval or len(self._hits) >= self._max_keys:
                self._ops = 0
                self._evict_expired(cutoff)

            q = self._hits.get(key)
            if q is not None:
                while q and q[0] < cutoff:
                    q.popleft()
                if len(q) >= limit:
                    self._hits.move_to_end(key)
                    return False
                q.append(now)
                self._hits.move_to_end(key)
                return True

            while len(self._hits) >= self._max_keys:
                self._hits.popitem(last=False)

            dq: deque[float] = deque([now])
            self._hits[key] = dq
            return True

    def key_count(self) -> int:
        with self._lock:
            return len(self._hits)

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()
            self._ops = 0


login_rate_limiter = InMemoryRateLimiter(max_keys=5_000)
api_rate_limiter = InMemoryRateLimiter(max_keys=10_000)
password_change_rate_limiter = InMemoryRateLimiter(max_keys=2_000)


class BodySizeLimitMiddleware(BaseHTTPMiddleware):
    """Reject oversized HTTP request bodies (Content-Length or streaming) with 413."""

    async def dispatch(self, request: Request, call_next: Callable) -> Response:
        if request.method in ("POST", "PUT", "PATCH", "DELETE"):
            max_bytes = get_settings().max_request_body_bytes
            cl_header = request.headers.get("content-length")
            if cl_header:
                try:
                    content_length = int(cl_header)
                except ValueError:
                    return JSONResponse(
                        status_code=400,
                        content={
                            "error": {
                                "code": "BAD_REQUEST",
                                "message": "Invalid Content-Length header.",
                                "details": {},
                                "request_id": getattr(request.state, "request_id", ""),
                            }
                        },
                    )
                if content_length > max_bytes:
                    return JSONResponse(
                        status_code=413,
                        content={
                            "error": {
                                "code": "PAYLOAD_TOO_LARGE",
                                "message": f"Request body exceeds maximum allowed size ({max_bytes} bytes).",
                                "details": {"max_bytes": max_bytes},
                                "request_id": getattr(request.state, "request_id", ""),
                            }
                        },
                    )
            else:
                body = await request.body()
                if len(body) > max_bytes:
                    return JSONResponse(
                        status_code=413,
                        content={
                            "error": {
                                "code": "PAYLOAD_TOO_LARGE",
                                "message": f"Request body exceeds maximum allowed size ({max_bytes} bytes).",
                                "details": {"max_bytes": max_bytes},
                                "request_id": getattr(request.state, "request_id", ""),
                            }
                        },
                    )
        return await call_next(request)


class RequestContextMiddleware(BaseHTTPMiddleware):
    """Assigns correlation X-Request-ID, enforces API rate limit, attaches security headers, logs JSON."""

    async def dispatch(self, request: Request, call_next: Callable) -> Response:
        raw_req_id = request.headers.get("x-request-id", "").strip()
        if raw_req_id and _SAFE_REQ_ID_RE.match(raw_req_id):
            request_id = raw_req_id
        else:
            request_id = str(uuid.uuid4())

        request.state.request_id = request_id
        request.state.actor_user_id = None
        request.state.error_code = None

        start = time.perf_counter()
        settings = get_settings()
        path = request.url.path
        if (
            settings.rate_limit_enabled
            and path.startswith("/api/")
            and not path.startswith("/api/v1/health/")
        ):
            client_ip = get_client_ip(request) or "unknown"
            if not api_rate_limiter.allow(
                f"api:{client_ip}", settings.api_rate_limit_per_minute
            ):
                request.state.error_code = "RATE_LIMITED"
                response: Response = JSONResponse(
                    status_code=429,
                    content={
                        "error": {
                            "code": "RATE_LIMITED",
                            "message": "Too many requests. Please slow down and try again.",
                            "details": {},
                            "request_id": request_id,
                        }
                    },
                )
            else:
                response = await call_next(request)
        else:
            response = await call_next(request)

        duration_ms = round((time.perf_counter() - start) * 1000, 2)

        response.headers["X-Request-ID"] = request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        if path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")

        logger.info(
            "http_request",
            extra={
                "extra_fields": {
                    "request_id": request_id,
                    "method": request.method,
                    "path": path,
                    "status_code": response.status_code,
                    "duration_ms": duration_ms,
                    "actor_user_id": getattr(request.state, "actor_user_id", None),
                    "error_code": getattr(request.state, "error_code", None),
                }
            },
        )
        return response
