from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel

from app.core.clock import format_utc_iso


class AuditLogDTO(BaseModel):
    id: int
    entity_type: str
    entity_id: int | None
    action: str
    actor_user_id: int | None
    actor_name: str | None
    request_id: str | None
    old_values: dict[str, Any] | None
    new_values: dict[str, Any] | None
    reason: str | None
    created_at: str

    @classmethod
    def from_row(cls, row: Any, actor_name: str | None) -> AuditLogDTO:
        return cls(
            id=row.id,
            entity_type=row.entity_type,
            entity_id=row.entity_id,
            action=row.action,
            actor_user_id=row.actor_user_id,
            actor_name=actor_name,
            request_id=row.request_id,
            old_values=row.old_values,
            new_values=row.new_values,
            reason=row.reason,
            created_at=format_utc_iso(row.created_at) or _fallback_iso(row.created_at),
        )


def _fallback_iso(dt: datetime) -> str:
    return dt.isoformat()


class PaginatedAuditLogsResponse(BaseModel):
    items: list[AuditLogDTO]
    page: int
    page_size: int
    total: int
    total_pages: int
