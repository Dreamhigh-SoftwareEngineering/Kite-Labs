# 기술 명세서 (tech-spec.md) — Kite Labs
 
> 버전: v1.0 (2026-11-23) · 기술 확인일: 2026-11-23
> 근거: `fs.md` v1.0 (기능), `srs.md` D-04 (기술 결정), `fr-review.md` R4
> 이 문서는 "어떻게 만드는가"를 정한다. 동작이 fs.md와 다르면 fs.md를 따르고 이 문서를 고친다.
 
---
 
## 0. 요약
 
- **구조**: React SPA + FastAPI REST API + PostgreSQL. 프론트엔드 빌드 결과를 FastAPI가 함께 서빙하는 **Docker 이미지 1개** + Docker Compose(app, db).
- **AI**: 번역 모델 A `claude-haiku-5-5`, 번역 모델 B `gpt-6-luna`(대체 `gpt-5.4-mini`), 판정 모델 `claude-sonnet-5-5`. 모두 JSON 스키마 구조화 출력 사용.
- **비동기 작업**: 별도 큐 없이 FastAPI BackgroundTasks + DB 상태 + 화면 폴링.
- **srs.md D-04 대비 변경**
| 항목 | srs.md D-04 | 이 문서 | 이유 |
|---|---|---|---|
| 번역 모델 B | GPT-5.4 mini | `gpt-6-luna` (대체: `gpt-5.4-mini`) | 더 최신·저가 (fr-review R4) |
| 비밀번호 해시 | bcrypt | bcrypt (라이브러리 pwdlib) | FastAPI 공식 문서 권장 라이브러리. 알고리즘은 NFR-05대로 유지 |
| 번역 출력 형식 | JSON 배열 | JSON 객체 `{"segments": [...]}` | 구조화 출력은 객체 루트가 안전 |
| 배포 | Compose + 클라우드 1곳 | 단일 이미지, Render 기본 / VM 대안 | URL 1개, CORS 없음 |
 
---
 
## 1. 기술 선택
 
| 영역 | 선택 | 이유 | 쓰지 않은 대안 |
|---|---|---|---|
| 언어 | Python 3.12 | 두 LLM SDK·FastAPI 안정 지원 (srs D-04) | 3.13 이상: 얻는 것 없음 |
| 웹 프레임워크 | FastAPI (최신 안정판) | OpenAPI 자동 생성 → 참조 매뉴얼·프론트 타입 생성. 팀 사용 경험 | Django: 범위 대비 무거움 |
| ORM·마이그레이션 | SQLAlchemy 2.x **동기** + Alembic | 동기 방식이 테스트·디버깅이 단순. 동시 사용자 수가 적음 | async SQLAlchemy: 이점보다 복잡도 큼 |
| DB 드라이버 | psycopg 3 | | |
| 설정 | pydantic-settings | `.env` → 타입 검증 | |
| 인증 | PyJWT + pwdlib(bcrypt) | FastAPI 공식 튜토리얼의 현재 조합 | python-jose, passlib: 쓰지 않음 |
| LLM SDK | `anthropic`, `openai` 공식 Python SDK | 구조화 출력 지원 | LangChain 등: 호출 2종에 불필요 |
| 차이 계산 | Python `difflib` | 서버에서 변경 여부와 하이라이트 구간을 함께 계산 → 기록과 화면 결과가 같다 | 프론트 diff 라이브러리: 서버 판정과 어긋날 수 있음 |
| 프론트엔드 | React 19 + TypeScript + Vite | srs D-04 | Next.js: SSR 불필요, 배포 복잡 |
| 라우팅·서버 상태 | React Router, TanStack Query | 폴링·재조회·캐시 무효화가 간단 | Redux: 불필요 |
| UI | shadcn/ui + Tailwind CSS v4, 아이콘 lucide | reference.md 2-5. 표·탭·대화상자·배지를 빨리 구성 | MUI: 업무툴 톤 맞추는 비용 |
| 글꼴 | Pretendard (UI), Noto Serif KR (원문), Source Serif 4 (번역문) | reference.md 2-5 | |
| API 타입 | openapi-typescript + openapi-fetch | FastAPI 스키마에서 TS 타입 자동 생성 → 프론트·백 불일치 방지 | 손으로 쓴 타입 |
| 테스트 | pytest, FastAPI TestClient, (P1) Playwright E2E 1개 | AC ID = 테스트 이름 | |
| 정적 검사 | ruff (lint·format), ESLint + Prettier | | |
| 실행 | 멀티 스테이지 Dockerfile 1개 + Compose | NFR-04 "`docker compose up` 한 번" | 프론트·백 분리 배포: URL 2개, CORS |
| 배포 | Render (Docker 웹 서비스 + Render Postgres) | HTTPS 자동, Git 연동 | VM + Caddy (14-3, 대안) |
| CI | GitHub Actions (ruff, pytest + postgres 서비스, 프론트 빌드) | 통합 시점 문제 조기 발견 | |
 
---
 
## 2. AI 모델 (2026-11-23 확인)
 
| 용도 | 환경변수 | 모델 ID | 출시 | 100만 토큰당 입력 / 출력 | 구조화 출력 |
|---|---|---|---|---|---|
| 번역 A | `MODEL_A` | `claude-haiku-5-5` | 2026-10-07 | $0.10 / $0.50 (프롬프트 10만 토큰 이하) | 지원 |
| 번역 B | `MODEL_B` | `gpt-6-luna` | 2026-09-22 | $0.10 / $0.50 | 지원 (구현 시작 시 strict 모드 확인) |
| 번역 B 대체 | — | `gpt-5.4-mini` | 2026-03-17 | $0.75 / $4.50 | 지원 |
| Gold 판정 | `MODEL_JUDGE` | `claude-sonnet-5-5` | — | $2 / $10 | 지원 |
 
**비용 추정**
- 화 1개(50문장, 원문 약 2,500자) 번역 1회 ≈ 입력 5천~8천 토큰, 출력 2천~3천 토큰 → 모델당 약 $0.002. 비교 번역까지 화당 약 $0.01.
- Gold 판정 1회 ≈ 입력 1.5천, 출력 300 토큰 → 약 $0.006.
- 개발·테스트 중 수백 번 호출해도 수 달러 수준이다. **관리 대상은 비용이 아니라 안정성**(재사용·데모 모드)이다.
- Haiku 5.5는 프롬프트가 10만 토큰을 넘으면 요금이 5배다. 화당 1만 자 제한이 있어 넘을 일은 없다.
**구현 시작 시 확인 (S0)**: 세 모델 ID가 팀 API 키로 호출되는지, `gpt-6-luna`가 strict JSON 스키마를 받는지 `scripts/smoke_llm.py`로 1회 확인한다.
 
---
 
## 3. 아키텍처
 
```
┌──────────────── 브라우저 (탭마다 다른 계정 가능) ────────────────┐
│  React SPA  ── fetch /api/* (Authorization: Bearer JWT) ──┐        │
└───────────────────────────────────────────────────────────│────────┘
                                                            ▼
┌──────────────────────── FastAPI 앱 (컨테이너 1개) ─────────────────────────┐
│ /, /assets/* → 프론트 정적 파일 (SPA 경로는 index.html)                     │
│ api/        라우터: 입력 검증, 인증·권한 의존성, 역할별 응답 스키마          │
│ services/   유스케이스: 상태 전이(행 잠금), 이벤트 기록, 트랜잭션 경계       │
│ domain/     순수 함수: 문장 분할, 용어 검사, 차이 계산, Gold 출제, 정규화    │
│ llm/        LLMClient 인터페이스 / Anthropic·OpenAI 어댑터 / Fake / 프롬프트 │
│ jobs/       백그라운드: 번역, Gold 판정, 시작 시 복구                        │
│ models/     SQLAlchemy 모델                                                  │
└──────────────┬──────────────────────────────────┬─────────────────────────┘
               ▼                                  ▼
        PostgreSQL 16                    Anthropic API / OpenAI API
```
 
- 의존 방향: `api → services → (domain, llm, models)`. `domain`은 DB·HTTP를 모른다 (단위 테스트 대상).
- 백그라운드 작업은 같은 프로세스의 스레드에서 돈다. 서버가 재시작되면 중단되므로 시작 시 복구(8-8)로 상태를 맞춘다.
---
 
## 4. 디렉터리 구조
 
```
kite-labs/
├─ CLAUDE.md                  # 코딩 에이전트 공통 규칙 (prompt.md S0)
├─ README.md
├─ Makefile                   # up, down, test, lint, seed, demo-reset, gen-api, ac-report
├─ Dockerfile                 # node 빌드 → python 런타임
├─ docker-compose.yml         # app, db (postgres:16)
├─ .env.example
├─ docs/                      # idea, srs, fs, tech-spec, prompt, standard, erd, test-report, 매뉴얼
├─ backend/
│  ├─ pyproject.toml
│  ├─ alembic/
│  ├─ app/
│  │  ├─ main.py              # 앱 생성, 라우터, 정적 파일, 시작 시 복구
│  │  ├─ config.py            # Settings (5장)
│  │  ├─ db.py                # 엔진·세션
│  │  ├─ models/              # 6장 테이블
│  │  ├─ schemas/             # 요청·응답 (역할별 응답 스키마 분리)
│  │  ├─ api/                 # auth, works, admin, guidelines, translations, gold, tasks, reviews, finals, dashboards
│  │  ├─ core/                # security.py, permissions.py, errors.py, events.py
│  │  ├─ services/
│  │  ├─ domain/              # segmenter.py, term_check.py, diffing.py, gold_assign.py, normalize.py
│  │  ├─ llm/                 # base.py, anthropic_client.py, openai_client.py, fake.py, prompts.py, schemas.py
│  │  └─ jobs/                # translate_job.py, judge_job.py, recovery.py
│  ├─ scripts/                # seed.py, demo_reset.py, export_ai_cache.py, import_ai_cache.py, smoke_llm.py, ac_report.py
│  └─ tests/                  # unit/, api/, conftest.py
├─ frontend/
│  ├─ package.json
│  └─ src/
│     ├─ api/                 # 생성된 타입, 클라이언트
│     ├─ auth/                # sessionStorage 토큰, 라우트 가드
│     ├─ components/          # ui/(shadcn), StatusBadge, DiffText, TermHighlight, ConfirmDialog, GuidelineViewer
│     ├─ pages/               # SCR-01 ~ SCR-11
│     ├─ labels.ts            # 역할·상태·오류 유형 한국어 라벨 (유일한 정의 위치)
│     └─ routes.tsx
└─ demo/                      # 팀 창작 데모 원고, 용어집, Gold, AI 결과 캐시 JSON
```
 
---
 
## 5. 설정·환경변수
 
| 키 | 기본값 | 설명 |
|---|---|---|
| `APP_ENV` | `dev` | `dev` / `prod`. `prod`에서는 데모 시드 차단 |
| `DATABASE_URL` | `postgresql+psycopg://kite:kite@db:5432/kite` | |
| `JWT_SECRET` | (필수) | 32바이트 이상 무작위 값 |
| `JWT_EXPIRES_HOURS` | 24 | |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | (필수, 데모 모드에서는 비워도 됨) | 저장소 커밋 금지 |
| `MODEL_A` / `MODEL_B` / `MODEL_JUDGE` | `claude-haiku-5-5` / `gpt-6-luna` / `claude-sonnet-5-5` | 모델 ID는 코드에 쓰지 않는다 |
| `MODEL_A_LABEL` / `MODEL_B_LABEL` | `Claude Haiku 5.5` / `GPT-6 Luna` | 담당자 화면 표시명 |
| `REVIEWERS_PER_WORK` | 3 | 1–5. 배정 시 작품에 저장되므로 이후 바꿔도 기존 작품은 그대로 |
| `GOLD_PER_TASK` | 1 | 0–3 |
| `EPISODE_MAX_CHARS` / `LINE_MAX_CHARS` / `EDIT_MAX_CHARS` | 10000 / 500 / 2000 | BR-05 |
| `AI_TIMEOUT_SEC` | 120 | 호출 1회 제한 시간 |
| `AI_AUTO_RETRY` | 1 | 0–2 |
| `DEMO_CACHE_ONLY` | false | true면 외부 AI 호출 0회 |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | (필수) | 시드 관리자 계정 |
| `DEMO_PASSWORD` | (데모 시 필수) | 데모 계정 6개 공통 비밀번호 (prompt.md S12) |
| `ALLOW_DEMO_SEED` | false | `APP_ENV=prod`에서도 데모 시드를 허용할지 (배포 데모 환경용) |
| `PORT` | 8000 | Render가 주입 |
 
---
 
## 6. 데이터 모델
 
`[A]` = 추가 전용. DB 트리거로 UPDATE·DELETE를 막는다 (NFR-01의 증거). 데모 초기화는 `TRUNCATE ... CASCADE`로 한다 (행 단위 트리거가 동작하지 않음).
 
| 테이블 | 주요 열 | 제약·비고 |
|---|---|---|
| `users` | id, email, password_hash, name, role(`CLIENT`/`MANAGER`/`REVIEWER`/`ADMIN`), created_at | email UNIQUE |
| `works` | id, client_id→users, title, genre, description, materials, status, reviewer_count, created_at, updated_at | reviewer_count는 배정 시 저장 |
| `work_members` | id, work_id, user_id, member_role(`MANAGER`/`REVIEWER`), reviewer_label(`A`..), assigned_at | UNIQUE(work_id, user_id), UNIQUE(work_id, reviewer_label). 배정 변경 시 교체 (BR-23 조건) |
| `episodes` | id, work_id, number, title, status, guideline_version_id(번역에 쓴 기준), status_changed_at, created_at | UNIQUE(work_id, number) |
| `segments` | id, episode_id, position, source_text | UNIQUE(episode_id, position). `PENDING`일 때만 통째로 교체 |
| `guideline_drafts` | work_id(PK), content JSONB, updated_by, updated_at | 작품당 1개, 수정 가능 |
| `guideline_versions` [A] | id, work_id, version_no, content JSONB, summary JSONB(added, modified, deleted), confirmed_by, confirmed_at | UNIQUE(work_id, version_no) |
| `translation_runs` [A] | id, episode_id, kind(`PRIMARY`/`BASELINE`), slot(`A`/`B`), model_id, prompt_version, guideline_version_id(NULL=기준 없음), attempt, status(`SUCCEEDED`/`FAILED`), output JSONB(`[{position, text}]`), error_type, error_message, input_tokens, output_tokens, latency_ms, created_at | 재사용 조회용 인덱스: (episode_id, kind, slot, model_id, prompt_version, guideline_version_id) WHERE status='SUCCEEDED'. 프롬프트 문구를 바꾸면 `PROMPT_VERSION`을 올려 예전 결과를 재사용하지 않게 한다 |
| `gold_items` | id, work_id, source_text, error_text_a, error_text_b(NULL), reference_text, error_description, error_type, is_active, created_by, created_at | 내용 수정 불가 (is_active만 변경) |
| `tasks` | id, episode_id, reviewer_id, reviewer_label, status, base_choice(`A`/`B`/NULL), gold_count, created_at, updated_at | UNIQUE(episode_id, reviewer_id) |
| `task_items` | id(UUID), task_id, position, kind(`SEGMENT`/`GOLD`), segment_id, gold_item_id, text_a, text_b | UNIQUE(task_id, position). 생성 후 변경 없음 |
| `task_drafts` | task_id(PK), content JSONB(`{base_choice, items:[{item_id, choice, text}]}`), saved_at | 마지막 1개만 (이력 아님) |
| `submissions` [A] | id, task_id, number, guideline_version_id, submitted_at, changed_count, total_count, term_violation_count, choice_a_count, choice_b_count | UNIQUE(task_id, number) |
| `submission_items` [A] | id, submission_id, task_item_id, choice, ai_text, submitted_text, changed | |
| `review_decisions` [A] | id, submission_id, decision(`APPROVE`/`REJECT`), reason, decided_by, decided_at | submission_id UNIQUE |
| `gold_judgments` [A] | id, submission_id, task_item_id, gold_item_id, method(`RULE`/`LLM`), verdict(`CORRECTED`/`NOT_CORRECTED`/`UNDETERMINED`), reasons JSONB, judge_model, text_hash, created_at | UNIQUE(submission_id, task_item_id). 행이 없으면 "판정 중". 재사용 조회: (gold_item_id, text_hash, judge_model) |
| `gold_final_verdicts` [A] | id, judgment_id, verdict, decided_by, decided_at | 판정별 가장 최근 행이 유효 |
| `finals` [A] | id, episode_id, base_submission_id, finalized_by, finalized_at, source_counts JSONB | episode_id UNIQUE |
| `final_segments` [A] | id, final_id, segment_id, text, source_type(`REVIEWER`/`MANAGER_EDIT`/`AI_MERGE`), source_submission_id, source_label | |
| `events` [A] | id, work_id, episode_id, type, actor_id, payload JSONB, client_visible, created_at | payload에 텍스트 본문 금지 (BR-25) |
 
**`guideline_versions.content` 구조**
 
```json
{
  "terms": [
    {"key": "uuid", "source": "영혼각인", "target": "Soul Mark",
     "meaning": "…", "forbidden": ["Spirit Seal", "Soul Imprint"], "note": "…"}
  ],
  "style_note": "…",
  "personas": [{"name": "강서준", "description": "반말, 짧은 문장"}],
  "localization_note": "…"
}
```
 
- ERD는 S2에서 `docs/erd.md`(Mermaid)로 생성해 설계 문서에 쓴다.
---
 
## 7. API
 
- 공통: 접두사 `/api`, JSON, `Authorization: Bearer <JWT>`, 오류 형식 fs.md 2-5. 목록은 데이터가 적어 페이지 나누기를 하지 않는다.
- 권한 열: C = 의뢰자, M = 담당자, R = 검수자, AD = 관리자. "(본인)" = 소유자, "(배정)" = 해당 작품에 배정된 사람.
### 7-1. 인증·공통
 
| 메서드 | 경로 | 권한 | 기능 | 설명 |
|---|---|---|---|---|
| GET | `/api/health` | 공개 | — | `{"status":"ok","db":"ok"}` |
| POST | `/api/auth/signup` | 공개 | F-01 | 역할 `ADMIN` 거부 |
| POST | `/api/auth/login` | 공개 | F-01 | `{access_token, user}` |
| GET | `/api/auth/me` | 로그인 | F-01 | |
 
### 7-2. 작품·화 (의뢰자 중심)
 
| 메서드 | 경로 | 권한 | 기능 | 설명 |
|---|---|---|---|---|
| GET | `/api/works` | C(본인), M(배정), AD | F-02, F-11 | 역할별 목록 |
| POST | `/api/works` | C | F-02 | |
| GET | `/api/works/{work_id}` | C(본인), M(배정), AD | F-02 | 역할별 응답 스키마 |
| POST | `/api/works/{work_id}/episodes/preview` | C(본인) | F-02 | 분할 미리보기 (저장 안 함) |
| POST | `/api/works/{work_id}/episodes` | C(본인) | F-02 | JSON `{title, source_text}` 또는 multipart `.txt` |
| PUT | `/api/episodes/{episode_id}/source` | C(본인) | F-02 | `PENDING`만 |
| GET | `/api/works/{work_id}/progress` | C(본인), M(배정), AD | F-11 | 화 × 검수자 상태 표 |
| GET | `/api/works/{work_id}/timeline` | C(본인), M(배정), AD | F-11 | 의뢰자는 `client_visible`만, 텍스트 없음 |
| GET | `/api/episodes/{episode_id}/status` | C(본인), M(배정), AD | F-05 | 폴링용 (상태, 모델별 진행) |
 
### 7-3. 관리자
 
| 메서드 | 경로 | 권한 | 기능 |
|---|---|---|---|
| GET | `/api/admin/summary` | AD | F-11 |
| GET | `/api/admin/users?role=` | AD | F-03 |
| PUT | `/api/admin/works/{work_id}/assignment` | AD | F-03 |
 
### 7-4. 기준 (담당자)
 
| 메서드 | 경로 | 권한 | 기능 |
|---|---|---|---|
| GET | `/api/works/{work_id}/guideline/draft` | M(배정) | F-04 |
| PUT | `/api/works/{work_id}/guideline/draft` | M(배정) | F-04 (초안 전체 교체) |
| POST | `/api/works/{work_id}/guideline/versions` | M(배정) | F-04 (확정) |
| GET | `/api/works/{work_id}/guideline/versions` | M(배정), AD | F-04 |
| GET | `/api/works/{work_id}/guideline/versions/{no}` | M(배정), AD, C(본인), R(배정) | F-04 (C·R은 확정본 열람) |
| GET | `/api/works/{work_id}/guideline/diff?from=&to=` | M(배정) | F-04 (P1 상세) |
 
### 7-5. 번역 (담당자)
 
| 메서드 | 경로 | 권한 | 기능 | 설명 |
|---|---|---|---|---|
| POST | `/api/episodes/{episode_id}/translation` | M(배정) | F-05 | `{guideline_version_no?}` → 202 |
| POST | `/api/episodes/{episode_id}/translation/retry` | M(배정) | F-05 | 실패 슬롯만 → 202 |
| POST | `/api/episodes/{episode_id}/baseline` | M(배정) | F-05 | 비교 번역 → 202 |
| GET | `/api/episodes/{episode_id}/translation` | M(배정) | F-05, F-06 | 번역안·비교용·용어 검사·비교 요약·용어별 집계·실행 기록 |
 
### 7-6. Gold (담당자)
 
| 메서드 | 경로 | 권한 | 기능 |
|---|---|---|---|
| GET / POST | `/api/works/{work_id}/gold-items` | M(배정) | F-10 |
| POST | `/api/gold-items/{gold_item_id}/deactivate` | M(배정) | F-10 |
| GET | `/api/works/{work_id}/gold-results` | M(배정) | F-10 (검수자별 교정률) |
| POST | `/api/gold-judgments/{judgment_id}/final` | M(배정) | F-10 (`{verdict}`) |
| POST | `/api/submissions/{submission_id}/gold/rejudge` | M(배정) | F-10 (빠진 판정만 실행) |
 
### 7-7. 검수자 작업
 
| 메서드 | 경로 | 권한 | 기능 | 설명 |
|---|---|---|---|---|
| GET | `/api/me/tasks` | R | F-11 | |
| GET | `/api/tasks/{task_id}` | R(본인) | F-07 | 항목(무작위 ID·순번·원문·text_a·text_b), 초안, 최근 결정·반려 사유, 기준 버전 번호. **모델명·Gold 여부 없음** |
| PUT | `/api/tasks/{task_id}/draft` | R(본인) | F-07 | |
| POST | `/api/tasks/{task_id}/check` | R(본인) | F-06 | 현재 편집 텍스트의 용어 검사 미리보기 (저장 안 함) |
| POST | `/api/tasks/{task_id}/submissions` | R(본인) | F-07 | |
| GET | `/api/tasks/{task_id}/submissions` | R(본인), M(배정) | F-12 | |
| GET | `/api/submissions/{submission_id}/compare?against=ai\|prev` | R(본인), M(배정) | F-12 | 역할별 응답 (Gold 표시는 M만) |
 
### 7-8. 담당자 검토·최종본
 
| 메서드 | 경로 | 권한 | 기능 |
|---|---|---|---|
| GET | `/api/manager/home` | M | F-11 |
| GET | `/api/episodes/{episode_id}/review-board` | M(배정) | F-08 (작업 N개 상태) |
| GET | `/api/tasks/{task_id}/review` | M(배정) | F-08, F-10, F-12 (최신 제출본 차이·위반·Gold·확정 대기 수) |
| POST | `/api/submissions/{submission_id}/decision` | M(배정) | F-08 (`{decision, reason}`) |
| GET | `/api/episodes/{episode_id}/final/draft` | M(배정) | F-09 (3인 비교, 불일치 표시) |
| POST | `/api/episodes/{episode_id}/final` | M(배정) | F-09 (`{base_submission_id, overrides:[{segment_id, source:"REVIEWER", label} \| {segment_id, source:"MANAGER_EDIT", text}]}`) |
| GET | `/api/episodes/{episode_id}/final` | C(본인), M(배정) | F-09, F-13 (C는 출처 요약만) |
| GET | `/api/episodes/{episode_id}/final.txt` | C(본인), M(배정) | F-13 |
 
---
 
## 8. AI 파이프라인
 
### 8-1. 인터페이스
 
```python
class LLMResult(BaseModel):
    data: dict            # 스키마에 맞게 파싱된 JSON
    input_tokens: int
    output_tokens: int
    latency_ms: int
 
class LLMClient(Protocol):
    def generate_json(self, *, model: str, system: str, user: str,
                      schema: dict, schema_name: str,
                      max_tokens: int, timeout: float) -> LLMResult: ...
```
 
- 공급사 선택: 모델 ID가 `claude-`로 시작하면 Anthropic 어댑터, 그 밖에는 OpenAI 어댑터.
- 예외는 3종으로 통일: `LLMTimeout`, `LLMApiError(status)`, `LLMFormatError`.
- `FakeLLMClient`: (모델, 호출 순번)별로 미리 정한 응답·예외를 돌려주고 호출 횟수를 기록한다. 테스트는 이것만 쓴다.
- 공급사 호출 방식 (파라미터 이름은 구현 시 각 SDK 문서로 확인)
  - Anthropic: Messages API + `output_config.format = {type: "json_schema", schema}`
  - OpenAI: Responses API + `text.format = {type: "json_schema", name, schema, strict: true}`
### 8-2. 번역 프롬프트
 
**시스템 지시 (기준 적용 `PRIMARY`)**
 
```
You are a professional literary translator localizing a Korean web novel into
natural, publishable English for North American web-novel readers.
 
Rules:
1. Translate every segment. Return exactly one output for each input id, in the
   same order. Never merge, split, skip, or add segments.
2. The glossary is mandatory. When a segment contains a glossary source term
   (including forms with Korean particles attached), use its approved English
   translation exactly (plural or possessive forms are allowed). Never use any of
   its forbidden expressions.
3. Follow the style notes, character voice rules, and localization direction.
4. Do not add translator notes or explanations.
5. Output JSON only, matching the provided schema.
```
 
**사용자 메시지**
 
```
<guideline version="v{N}">
{기준 버전 content JSON}
</guideline>
<segments>
[{"id": 1, "text": "…"}, {"id": 2, "text": "…"}]
</segments>
```
 
- **비교 번역 `BASELINE`**: 시스템 지시에서 2·3번 규칙을 빼고, `<guideline>` 블록 없이 보낸다.
- 원문은 태그 안의 데이터로만 다룬다 (원문 속 문장이 지시처럼 읽혀도 따르지 않게 하는 기본 방어).
**출력 스키마**
 
```json
{
  "type": "object",
  "properties": {
    "segments": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {"id": {"type": "integer"}, "text": {"type": "string"}},
        "required": ["id", "text"],
        "additionalProperties": false
      }
    }
  },
  "required": ["segments"],
  "additionalProperties": false
}
```
 
- `max_tokens`: 12,000 (1만 자 원문의 영어 번역이 들어갈 크기).
### 8-3. 검증과 재시도
 
1. 검증: id 집합 = {1..n}, 중복 없음, 앞뒤 공백 제거 후 빈 text 없음. 실패 → `LLMFormatError`.
2. 슬롯별로 최대 `1 + AI_AUTO_RETRY`회 시도. 시도마다 `translation_runs`에 1행(성공·실패 모두).
3. [재시도]는 성공 결과가 없는 슬롯만 다시 실행한다 (성공 슬롯은 재사용 조회로 건너뜀).
### 8-4. 실행 흐름 (번역)
 
```
요청 스레드: 화 행 잠금 → 상태 확인(PENDING/FAILED) → TRANSLATING, status_changed_at 기록 → 커밋 → 202
백그라운드:
  for 슬롯 in (A, B) 병렬 (ThreadPoolExecutor, 2개):
      재사용 조회 → 있으면 사용
      없고 DEMO_CACHE_ONLY → FAILED(CACHE_MISS) 기록
      없으면 → 호출·검증·재시도 → 결과 기록
  한 트랜잭션:
      화 행 잠금
      두 슬롯 성공 → 작업 N개 + 작업 항목(Gold 출제, 9-4) 생성 → 화 IN_REVIEW → 이벤트
      아니면     → 화 FAILED → 이벤트(내부용)
```
 
- 비교 번역(`BASELINE`)은 화 상태를 바꾸지 않고 결과만 기록한다.
 
### 8-5. Gold 판정
 
**시스템 지시**
 
```
You evaluate whether a reviewer corrected a deliberately inserted translation error.
Judge meaning, not wording. Return CORRECTED only if the reviewer's sentence fixes
the specific error described (for example: who performed the action, what is negated)
and introduces no new error of the same kind. Different wording or sentence structure
from the reference translation is acceptable.
Return NOT_CORRECTED if the described error remains or is replaced by another error
of the same kind. Return UNDETERMINED only if the reviewer's sentence is unrelated
to the source or unintelligible.
Write the reasons in Korean, 1 to 3 short sentences.
```
 
**사용자 메시지**: `<source>`, `<error_translation>`, `<reference_translation>`, `<error_description>`, `<reviewer_translation>` 태그로 전달.
 
**출력 스키마**: `{"verdict": "CORRECTED" | "NOT_CORRECTED" | "UNDETERMINED", "reasons": [string, 1–3개]}`
 
**흐름** (제출 커밋 후 백그라운드)
1. 제출본의 Gold 항목마다: 규칙 검사(정규화 후 오류 삽입 번역 A·B와 같으면 `RULE`·`NOT_CORRECTED`)
2. 아니면 재사용 조회 `(gold_item_id, text_hash, judge_model)` → 있으면 그 결과를 새 행으로 복사
3. 없으면 판정 모델 호출 (`DEMO_CACHE_ONLY`이면 호출하지 않고 `UNDETERMINED`)
4. 호출 실패 → `UNDETERMINED`, reasons = ["판정 모델 호출에 실패했습니다"]
### 8-6. 데모 모드와 캐시 내보내기
 
- `scripts/export_ai_cache.py --work "<제목>"`: 성공한 `translation_runs`와 `LLM` 판정을 `demo/ai_cache.json`으로 저장. 키 = (작품 제목, 화 번호, 종류, 슬롯, 모델 ID, 프롬프트 버전, 기준 버전 번호) / (Gold 원문, 제출 문장 해시, 판정 모델).
- `scripts/import_ai_cache.py`: 새 DB에 시드한 뒤 같은 키로 다시 넣는다. 이후 `DEMO_CACHE_ONLY=true`로 외부 호출 없이 시연.
- 데모 순서: 실제 API로 데모 데이터를 1회 만든다 → 내보내기 → 발표 환경에서 시드 + 가져오기.
### 8-7. 로그
 
- AI 호출마다: 모델 ID, 종류, 소요 시간, 토큰 수, 성공·오류 유형. **원문·번역 텍스트는 로그에 남기지 않는다.**
### 8-8. 시작 시 복구
 
- `TRANSLATING`이고 `status_changed_at`이 `AI_TIMEOUT_SEC × (AI_AUTO_RETRY + 1) + 60초`보다 오래된 화 → 결과 없는 슬롯에 `FAILED(INTERRUPTED)` 행 추가 → 화 `FAILED`.
- Gold 판정 행이 빠진 제출본 → 판정 작업 다시 등록.
---
 
## 9. 도메인 로직 (순수 함수, 단위 테스트 대상)
 
### 9-1. 문장 분할 `segmenter.split(text) -> list[str]`
- BOM 제거 → `\r\n`을 `\n`으로 → 줄 단위 → 앞뒤 공백 제거 → 빈 줄 제외.
- `validate(text)`: 전체 길이, 줄별 길이(`LINE_MAX_CHARS`) 검사 → 초과 줄 번호 목록 반환.
### 9-2. 용어 검사 `term_check.check(source, translation, terms) -> CheckResult`
 
```
1. 원문 용어 찾기: terms를 source 길이 내림차순 정렬
   for term: source에서 term.source가 나오는 모든 위치 중 이미 차지된 구간과 겹치지 않는 것 → 차지
   → 원문에 등장한 용어 집합 P
2. 정해진 번역 패턴: (?<![A-Za-z0-9]) + escape(target)의 공백을 \s+로 + (?:s|es|'s|’s)? + (?![A-Za-z0-9]), 대소문자 무시
3. for term in P: 번역에서 target 패턴 일치 → 일치 구간 기록, 없으면 MISSING
4. masked = 번역에서 모든 term(P에 속한 것)의 target 일치 구간을 같은 길이의 공백으로 바꾼 문자열
5. for term in P, for f in term.forbidden: masked에서 f 패턴(2와 같은 방식) 일치 → FORBIDDEN(구간)
6. 반환: violations[{type, term_key, source_term, expected, found, start, end}], matches[{term_key, found, start, end}]
```
 
- `aggregate(results)`: 번역 전체의 누락·금지 표현 수, 용어별 {정해진 번역 사용 수, 금지 표현별 수, 누락 수} (F-05 비교 요약·용어별 집계).
- 알려진 한계 (문서화): 원문 띄어쓰기 변형("영혼 각인"), 하이픈 변형("Soul-Mark")은 잡지 않는다.
### 9-3. 차이 계산 `diffing`
- `normalize(t)`: 앞뒤 공백 제거, 연속 공백 1개. `changed = normalize(a) != normalize(b)` (대소문자 구분).
- `word_diff(a, b)`: 단어·구두점 단위로 토큰화 → `difflib.SequenceMatcher` → `[{op: "equal"|"insert"|"delete", text}]`. 화면은 이 결과만 그린다.
- `disagreement(texts)`: 정규화한 텍스트 집합 크기 > 1.
### 9-4. Gold 출제 `gold_assign.pick(candidates, k, n_segments, seed)`
- 후보 필터(서비스 계층): 활성, 같은 검수자에게 출제 이력 없음, 원문이 화의 어떤 문장과도 정규화 후 같지 않음.
- `random.Random(seed)` 사용, seed = `f"{episode_id}:{reviewer_id}"` → 같은 입력이면 같은 결과 (테스트 재현).
- 위치: 0..n 사이에서 k개를 골라 삽입 후 순번 1..n+k로 다시 매긴다.
---
 
## 10. 권한 구현
 
- `get_current_user`: 토큰 검증 → 사용자 조회. 실패 시 401.
- `require_roles(*roles)`: 역할 검사. 실패 시 403.
- 자원 가드 (services에서 사용): `work_access(user, work_id, need)`, `episode_access(...)`, `task_access(...)`, `submission_access(...)`. 판정 규칙은 `permissions.py`에 srs.md 3장 표를 데이터로 둔다.
- 응답 스키마를 역할별로 나눈다: `ReviewerTaskOut`(모델·Gold 필드 없음), `ClientEpisodeOut`(번역 텍스트 없음), `ClientFinalOut`(출처 요약만).
- `tests/api/test_permissions.py`: (역할 × 엔드포인트 × 배정 여부) → 기대 상태 코드 표를 매개변수화. NFR-02의 증거로 테스트 보고서에 첨부.
---
 
## 11. 상태 전이와 동시성
 
- 모든 전이는 `services`의 전용 함수에서만 일어난다 (예: `start_translation`, `submit_task`, `decide`, `finalize_episode`).
- 함수 안에서: 대상 행 `SELECT … FOR UPDATE` → 현재 상태 확인 → 아니면 409 → 변경 → 같은 트랜잭션에서 이벤트 기록 → 커밋.
- 중복 클릭: 행 잠금 + `UNIQUE(task_id, number)`, `UNIQUE(submission_id)`로 막는다.
- "모두 승인" 확인은 승인 트랜잭션 안에서 화 행을 잠근 뒤 센다 (동시 승인 2건 경쟁 방지).
---
 
## 12. 프론트엔드
 
| 항목 | 방식 |
|---|---|
| 라우트·가드 | fs.md 5장 경로. 역할이 맞지 않는 경로는 403 화면 |
| 토큰 | **sessionStorage** → 탭마다 다른 계정으로 로그인 가능 (데모: 탭 6개에 의뢰자·관리자·담당자·검수자 A/B/C). 새 탭은 다시 로그인, 탭 복제 시 같은 계정 |
| 서버 상태 | TanStack Query. 변경 후 관련 쿼리 무효화. 폴링은 `refetchInterval` 3초, 완료되면 끔 (BR-20) |
| API 타입 | `make gen-api` → `/api/openapi.json`에서 타입 생성. 백엔드 스키마가 바뀌면 다시 생성 |
| 공통 컴포넌트 | `StatusBadge`(색+아이콘+글자), `DiffText`(서버 diff 결과), `TermHighlight`(서버 위반 구간), `ConfirmDialog`, `GuidelineViewer`, 토스트 |
| 편집기 | 항목별 로컬 상태, [임시 저장] 시 전체 전송. 화당 150문장 이하는 가상 스크롤 불필요 |
| 문구 | 모든 화면 문구는 한국어. 상태·역할·오류 유형 라벨은 `labels.ts` 한 곳 |
| HTML 삽입 | `dangerouslySetInnerHTML` 사용 금지 (하이라이트는 span 조합) |
 
---
 
## 13. 테스트
 
| 수준 | 대상 | 방법 |
|---|---|---|
| 단위 | `domain/*` | pytest, DB 없음 |
| API | 엔드포인트, 권한, 상태 전이 | TestClient + 테스트 DB(`kite_test`), 테스트마다 트랜잭션 롤백, `FakeLLMClient` 주입 |
| E2E (P1) | 데모 경로 1개 | Playwright, `DEMO_CACHE_ONLY=true` |
| 수동 | 실제 API가 필요한 AC-05-5, AC-10-5 | `scripts/smoke_llm.py`, 결과를 테스트 보고서에 기록 |
 
- 테스트 이름에 AC ID: `test_ac_05_2_model_b_short_output_fails_after_retry`.
- 파일: `tests/api/test_fr01_auth.py` … `test_fr14_merge.py`, `tests/unit/test_term_check.py`, `test_segmenter.py`, `test_diffing.py`, `test_gold_assign.py`, `tests/api/test_permissions.py`, `tests/api/test_append_only.py`.
- `scripts/ac_report.py`: pytest JUnit XML → `docs/test-report.md`의 "AC | 테스트 | 결과" 표 생성 (테스트 보고서·추적표 근거).
- CI: 푸시마다 ruff + pytest(postgres 서비스) + 프론트 빌드·lint.
---
 
## 14. 실행과 배포
 
### 14-1. 로컬
 
```bash
cp .env.example .env        # 키·비밀값 입력 (데모 모드는 AI 키 없이 가능)
docker compose up --build   # app: alembic upgrade head → uvicorn
docker compose exec app python -m scripts.seed --demo
# http://localhost:8000
```
 
- 개발 모드: `uvicorn --reload`(백엔드) + Vite 개발 서버(`/api` 프록시 → 8000).
- Dockerfile: `node:22` 단계에서 프론트 빌드 → `python:3.12-slim` 단계에서 백엔드 설치, 빌드 결과를 `/app/static`에 복사 → 시작 명령 `alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}`.
### 14-2. Render (기본)
 
1. 저장소 연결 → Docker 웹 서비스 생성, 환경변수 입력.
2. Render Postgres 생성 → `DATABASE_URL` 연결.
3. 시드: Render Shell에서 `python -m scripts.seed --demo` + `import_ai_cache`.
4. 주의
   - 무료 웹 서비스는 15분 동안 요청이 없으면 내려가고, 다시 켜지는 데 약 1분 걸린다 → **발표 10분 전 접속해 깨운다**. 불안하면 발표 주간만 유료 인스턴스로 바꾼다 (유료는 내려가지 않음).
   - 무료 Postgres는 만든 날로부터 30일 뒤 만료된다 → 생성일을 기록하고 발표일 이후로 만료되게 만든다.
   - 파일 시스템은 재시작 때 지워진다 → 업로드 파일은 DB에만 저장한다 (원문은 텍스트로 저장하므로 문제 없음).
### 14-3. VM (대안)
 
- 작은 VM 1대 + `docker compose up -d` + Caddy(자동 HTTPS) 리버스 프록시. 내려가는 문제가 없지만 도메인·서버 관리가 필요하다.
---
 
## 15. 보안
 
| 항목 | 조치 |
|---|---|
| 비밀값 | 환경변수로만. `.env`는 `.gitignore`, `.env.example`에는 값 없음 |
| 비밀번호 | pwdlib bcrypt 해시. 평문 로그 금지 |
| 토큰 | JWT HS256, 24시간, 비밀값 32바이트 이상 |
| 로그인 실패 | 계정 존재 여부를 드러내지 않는 공통 메시지 |
| 입력 크기 | 요청 본문 최대 200KB, 필드 길이 검사 (BR-05) |
| XSS | React 기본 이스케이프, HTML 삽입 금지 |
| 프롬프트 주입 | 원문은 태그 안 데이터, 출력은 스키마 검증, 도구 호출 없음 |
| 데모 시드 | `APP_ENV=prod`에서 데모 계정 생성 차단. 배포 데모 환경은 `ALLOW_DEMO_SEED=true`로만 허용 |
| 전송 | 배포 환경 HTTPS (Render 자동) |
 
---
 
## 16. 향후 확장 연결점 (설계 문서 "향후 확장" 장의 근거)
 
| 원 자료 기능 | 이 구조에서 붙는 위치 |
|---|---|
| KB·TM·RAG (벡터 DB) | `llm/prompts.py`의 입력 구성 단계에 검색 결과 블록 추가. TM 원천 = `final_segments` |
| GraphRAG·그래프 DB | 별도 검색 서비스, 같은 입력 구성 단계에 연결 |
| MQM 오류 유형·심각도 | `domain/term_check` → `quality_check` 모듈로 확장, 위반에 심각도 필드 |
| Persona Guardrail | 기준의 `personas`를 입력으로 하는 LLM 검사 작업 추가 |
| AI 통합본·재검사 반복 (FR-14+) | SCR-10 "AI 통합안" 열, `merge_runs` 테이블 |
| EPUB·메타데이터 공급 | `finals` → 내보내기 모듈 |
| Data Provenance·정산 | `events` + `final_segments` 출처를 작품 식별자로 묶어 정산 기록과 연결 |
| 실시간 공동 열람 | 폴링 → SSE |
| 작업자 자동 매칭 | `work_members` 생성 로직 교체, Gold 교정률을 매칭 점수로 사용 |
 
---
 
## 출처 (기술 확인)
 
- GPT-5.4 mini: https://developers.openai.com/api/docs/models/gpt-5.4-mini
- GPT-6 Luna: https://www.developersdigest.tech/models/gpt-6-luna
- Claude Haiku 5.5 요금: https://techenclave.com/news/items/claude-haiku-5-5-launches-with-0-10-input-pricing-for-shorter-prompts
- Claude 구조화 출력: https://platform.claude.com/docs/en/build-with-claude/structured-outputs
- FastAPI 인증 튜토리얼 (PyJWT, pwdlib): https://fastapi.tiangolo.com/tutorial/security/oauth2-jwt/
- Render 무료 플랜: https://render.com/docs/free · https://render.com/changelog/free-postgresql-instances-now-expire-after-30-days-previously-90
 