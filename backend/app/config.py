from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]  # 프로젝트 루트 (.env, src/data/demo-data.json)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")

    database_url: str = f"sqlite:///{(ROOT / 'backend' / 'kite.db').as_posix()}"
    jwt_secret: str = Field(min_length=32)  # 짧거나 빈 값이면 시작하지 않는다 (토큰 위조 방지)
    jwt_expires_hours: int = 24
    demo_password: str = Field(min_length=8)
    allow_demo_reset: bool = False
    demo_data_path: Path = ROOT / "src" / "data" / "demo-data.json"
    # 데모 캐시 번역의 인위적 지연 (테스트는 0)
    translate_delay_sec: float = 2.0
    reviewers_per_work: int = 3
    gold_per_task: int = 1
    episode_max_chars: int = 10000
    line_max_chars: int = 500
    edit_max_chars: int = 2000


settings = Settings()
