from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.middleware import get_client_ip
from app.modules.auth.dependencies import get_current_user, require_role
from app.modules.auth.models import User
from app.modules.settings.schemas import BusinessSettingsDTO, UpdateBusinessSettingsRequest
from app.modules.settings.service import get_business_settings, update_business_settings

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("", response_model=BusinessSettingsDTO)
def read_settings(
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> BusinessSettingsDTO:
    return BusinessSettingsDTO.from_model(get_business_settings(db))


@router.patch("", response_model=BusinessSettingsDTO)
def patch_settings(
    payload: UpdateBusinessSettingsRequest,
    request: Request,
    owner: User = Depends(require_role("OWNER")),
    db: Session = Depends(get_db),
) -> BusinessSettingsDTO:
    row = update_business_settings(
        db,
        payload=payload,
        actor=owner,
        request_id=getattr(request.state, "request_id", None),
        ip_address=get_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    return BusinessSettingsDTO.from_model(row)
