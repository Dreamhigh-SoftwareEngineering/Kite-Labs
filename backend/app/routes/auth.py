from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import select

from app.errors import ApiError
from app.models import User
from app.security import DB, CurrentUser, create_token, password_hash

router = APIRouter(prefix="/api/auth", tags=["인증"])


class LoginIn(BaseModel):
    email: str
    password: str


def user_out(u: User) -> dict:
    return {"id": u.id, "email": u.email, "name": u.name, "role": u.role}


@router.post("/login")
def login(body: LoginIn, db: DB):
    user = db.scalar(select(User).where(User.email == body.email.strip().lower()))
    if not user or not password_hash.verify(body.password, user.password_hash):
        raise ApiError(401, "AUTH_FAILED", "이메일 또는 비밀번호가 올바르지 않습니다")
    return {"access_token": create_token(user), "user": user_out(user)}


@router.get("/me")
def me(user: CurrentUser):
    return user_out(user)
