from __future__ import annotations

import json
import logging
import sys
from datetime import UTC, datetime
from typing import Any

_SENSITIVE_SUBSTRINGS = (
    "password",
    "secret",
    "token",
    "cookie",
    "authorization",
    "dsn",
    "api_key",
    "database_url",
)


def is_sensitive_key(key: str) -> bool:
    lower = key.lower()
    return any(tok in lower for tok in _SENSITIVE_SUBSTRINGS)


def _scrub(data: Any) -> Any:
    if isinstance(data, dict):
        return {
            k: ("[REDACTED]" if is_sensitive_key(str(k)) else _scrub(v))
            for k, v in data.items()
        }
    if isinstance(data, list):
        return [_scrub(item) for item in data]
    return data


class JsonFormatter(logging.Formatter):
    """Structured single-line JSON log formatter with sensitive-field scrubbing."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%S.%fZ"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        extra = getattr(record, "extra_fields", None)
        if isinstance(extra, dict):
            payload.update(_scrub(extra))
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False, default=str)


def configure_logging(level: str = "INFO") -> None:
    root = logging.getLogger()
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root.handlers.clear()
    root.addHandler(handler)
    logging.getLogger("uvicorn.access").setLevel(logging.WARNING)
