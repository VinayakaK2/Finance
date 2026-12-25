from __future__ import annotations

from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")


def now_utc() -> datetime:
    """Return current timezone-aware UTC timestamp."""
    return datetime.now(UTC)


def today_ist(ref_utc: datetime | None = None) -> date:
    """Return the current business calendar date in Asia/Kolkata (IST)."""
    ref = ref_utc if ref_utc is not None else now_utc()
    if ref.tzinfo is None:
        ref = ref.replace(tzinfo=UTC)
    return ref.astimezone(IST).date()


def to_ist_datetime(dt: datetime) -> datetime:
    """Convert a datetime (naive assumed UTC) to Asia/Kolkata timezone."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(IST)


def format_utc_iso(dt: datetime | None) -> str | None:
    """Serialize a timestamp as UTC ISO-8601 string with trailing Z."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def format_ist_display(dt: datetime) -> str:
    """Human-readable IST timestamp for logs/CSV exports."""
    return to_ist_datetime(dt).strftime("%d %b %Y, %I:%M %p IST")
