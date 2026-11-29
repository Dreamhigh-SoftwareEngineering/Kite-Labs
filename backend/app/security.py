from datetime import timedelta
from typing import Annotated

import jwt
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pwdlib import PasswordHash
from pwdlib.hashers.bcrypt import BcryptHasher
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db, now
from app.errors import ApiError, forbidden
from app.models import User

password_hash = PasswordHash((BcryptHasher(),))
_bearer = HTTPBearer(auto_error=False)


def create_token(user: User) -> str:
    # sub = 이메일: 데모 초기화로 사용자 행을 다시 만들어도 같은 계정을 가리킨다
    payload = {"sub": user.email, "exp": now() + timedelta(hours=settings.jwt_expires_hours)}
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def current_user(
    cred: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    db: Annotated[Session, Depends(get_db)],
) -> User:
    if not cred:
        raise ApiError(401, "AUTH_REQUIRED", "다시 로그인해 주세요")
    try:
        email = jwt.decode(cred.credentials, settings.jwt_secret, algorithms=["HS256"])["sub"]
    except jwt.ExpiredSignatureError:
        raise ApiError(401, "TOKEN_EXPIRED", "다시 로그인해 주세요")
    except jwt.PyJWTError:
        raise ApiError(401, "AUTH_REQUIRED", "다시 로그인해 주세요")
    user = db.scalar(select(User).where(User.email == email))
    if not user:
        raise ApiError(401, "AUTH_REQUIRED", "다시 로그인해 주세요")
    return user


CurrentUser = Annotated[User, Depends(current_user)]
DB = Annotated[Session, Depends(get_db)]


def require_role(user: User, *roles: str) -> None:
    if user.role not in roles:
        raise forbidden()
