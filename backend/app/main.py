from contextlib import asynccontextmanager

from fastapi import FastAPI

from app import errors
from app.db import Base, engine
from app.routes import auth, demo, episodes, setup, tasks, works
from app.services import recover_on_startup


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(engine)  # 마이그레이션 도구 없이 시작 시 생성
    recover_on_startup()
    yield


app = FastAPI(title="Kite Labs API", lifespan=lifespan)
errors.install(app)
for r in (auth, works, setup, episodes, tasks, demo):
    app.include_router(r.router)


@app.get("/api/health", tags=["공통"])
def health():
    return {"status": "ok"}
