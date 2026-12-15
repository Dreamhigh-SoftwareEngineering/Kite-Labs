# LitFly

웹소설 번역 검수 플랫폼 데모. 프론트(React + Vite)와 백엔드(FastAPI + SQLite)로 되어 있다.

- 프론트는 `VITE_API_MODE`로 두 가지 방식 중 하나로 동작한다.
  - `local`: 지금까지의 프론트 단독 데모 (zustand + localStorage). 서버 없이 동작하는 발표용 안전판.
  - `server`: 백엔드 API에 연결. 상단 역할 탭이 시드 계정 '빠른 로그인'으로 동작하고, [데모 초기화]는 서버를 `review` 단계로 다시 시드한다.
- 시드·데모 데이터 원본: `src/data/demo-data.json`

## 1. 준비: `.env`

프로젝트 루트에 `.env`를 만든다 (`.env.example` 복사). `.env`는 커밋하지 않는다.

```env
JWT_SECRET=<32바이트 이상 무작위 값>   # python -c "import secrets;print(secrets.token_urlsafe(48))"
DEMO_PASSWORD=<시드 계정 공통 비밀번호>
ALLOW_DEMO_RESET=true                  # 데모 초기화 API 허용 (데모 환경에서만)
TRANSLATE_DELAY_SEC=2                  # 데모 캐시 번역 지연 (초)
VITE_API_MODE=local                    # local | server
VITE_DEMO_PASSWORD=<DEMO_PASSWORD와 같은 값>   # server 모드 빠른 로그인용 (데모 전용)
```

## 2. 백엔드

Python 3.12. 처음 한 번:

```bash
cd backend
py -3.12 -m venv .venv                  # macOS/Linux: python3.12 -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt   # macOS/Linux: .venv/bin/python
```

시드 (DB 파일 `backend/kite.db`를 지우고 다시 만든다):

```bash
.venv/Scripts/python -m scripts.seed --stage review   # 지금 데모와 같은 검수 단계 (A·C 승인, B 작성 중)
.venv/Scripts/python -m scripts.seed --stage start    # 계정 6개만 (작품 없음)
```

실행과 테스트:

```bash
.venv/Scripts/python -m uvicorn app.main:app --reload --port 8000   # API 문서: http://localhost:8000/docs
.venv/Scripts/python -m pytest
```

시드 계정 6개 (비밀번호는 모두 `.env`의 `DEMO_PASSWORD`):

| 역할 | 이메일 | 이름 |
|---|---|---|
| 의뢰자 | client@kitelabs.test | 의뢰자 |
| 관리자 | admin@kitelabs.test | 관리자 |
| 담당자 | manager@kitelabs.test | 담당자 |
| 검수자 A / B / C | reviewer.a / reviewer.b / reviewer.c @kitelabs.test | 김하늘 / 이도윤 / 박서연 |

`/docs`에서 써 보기: `POST /api/auth/login` → 응답의 `access_token`을 오른쪽 위 **Authorize**에 넣는다.

AI 번역은 실제 API를 호출하지 않는다. 등록된 원문이 `demo-data.json`의 1화와 같으면 저장된 번역 4종을 2초 뒤 결과로 저장하고, 다르면 `CACHE_MISS`로 실패 처리한다.

## 3. 프론트

```bash
npm install
npm run dev      # .env의 VITE_API_MODE를 따른다 (local이 기본)
npm run build
```

server 모드로 띄우기: 백엔드(8000)를 먼저 실행한 뒤

```bash
VITE_API_MODE=server npm run dev   # 또는 .env에서 VITE_API_MODE=server
```

- 개발 서버가 `/api` 요청을 `http://localhost:8000`으로 넘긴다 (`vite.config.ts`).
- 토큰은 탭마다 따로 보관한다 (sessionStorage). 탭마다 다른 역할로 로그인할 수 있다.
- 화면 데이터는 화면에 들어갈 때와 저장·제출·승인 같은 쓰기 뒤에 다시 불러온다. 다른 탭에서 바꾼 내용은 화면을 다시 열면 보인다.

server 모드 화면 (local 모드에는 없음):

| 역할 | 화면 |
|---|---|
| 공통 | SCR-01 로그인 (가입 없음). 위쪽 역할 탭 = 시드 계정 빠른 로그인 |
| 의뢰자 | SCR-02 내 작품 (+ 작품 등록) → SCR-03 작품 상세 [화 목록] (화 추가·분할 미리보기) / [진행 현황] |
| 담당자 | SCR-11 홈 (담당 작품·작업공간) → SCR-05 기준 관리 (용어집·문체 지침, 확정 후 읽기 전용) → SCR-06 번역 (AI 번역 시작·비교 번역) → SCR-09 → SCR-10 |
| 검수자 | SCR-11 내 작업 → SCR-08 검수 편집 |

- 작품을 등록하면 시드된 담당자 1명과 검수자 A·B·C가 자동 배정된다 (관리자 배정 화면 대신).
- [데모 초기화]에서 `처음 상태 (계정만)` 또는 `검수 단계 (지금 데모)`를 고른다.

처음부터 해 보는 순서 (`start` 단계):
의뢰자 로그인 → 작품 등록 → 1화 원문 붙여넣기(`demo-data.json`의 40문장, 한 줄에 한 문장) → 담당자 기준 관리에서 용어 입력 후 [기준 확정]
→ 번역 화면 [AI 번역 시작] → 검수자 A·B·C 편집·제출 → 담당자 승인 3건 → 최종본 확정 → 의뢰자 진행 현황에서 최종본 [보기]
