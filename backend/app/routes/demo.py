from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from app.config import settings
from app.errors import forbidden
from app.security import CurrentUser
from app.seed import reset

router = APIRouter(prefix="/api/demo", tags=["데모"])


class ResetIn(BaseModel):
    stage: Literal["start", "review"] = "review"


@router.post("/reset")
def demo_reset(body: ResetIn, _: CurrentUser):
    """데모 전용: ALLOW_DEMO_RESET=true일 때만. DB 전체를 지우고 시드를 다시 넣는다."""
    if not settings.allow_demo_reset:
        raise forbidden()
    reset(body.stage)
    return {"stage": body.stage}
