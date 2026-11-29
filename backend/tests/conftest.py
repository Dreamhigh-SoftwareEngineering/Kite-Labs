import os
import tempfile
from pathlib import Path

# 앱을 import하기 전에 테스트용 설정을 넣는다 (.env보다 환경변수가 우선)
_db = Path(tempfile.mkdtemp()) / "test.db"
os.environ.update(DATABASE_URL=f"sqlite:///{_db.as_posix()}", JWT_SECRET="test-secret-" + "x" * 32,
                  DEMO_PASSWORD="demo-pass-1", TRANSLATE_DELAY_SEC="0", ALLOW_DEMO_RESET="true")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.seed import reset  # noqa: E402

PW = "demo-pass-1"
EMAIL = {"CLIENT": "client@kitelabs.test", "ADMIN": "admin@kitelabs.test", "MANAGER": "manager@kitelabs.test",
         "A": "reviewer.a@kitelabs.test", "B": "reviewer.b@kitelabs.test", "C": "reviewer.c@kitelabs.test"}


@pytest.fixture
def client():
    reset("review")
    with TestClient(app) as c:
        yield c


@pytest.fixture
def auth(client):
    """auth('B') → 검수자 B로 로그인한 Authorization 헤더."""
    def _login(who: str) -> dict:
        r = client.post("/api/auth/login", json={"email": EMAIL[who], "password": PW})
        assert r.status_code == 200, r.text
        return {"Authorization": f"Bearer {r.json()['access_token']}"}
    return _login
