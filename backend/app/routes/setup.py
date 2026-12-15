"""3단계: 작품 등록(+자동 배정), 화 등록, 기준 관리 (F-02, F-03 축소, F-04 축소)."""

import uuid
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.config import settings
from app.db import now
from app.domain import long_lines, normalize, split_lines
from app.errors import bad_request, conflict
from app.models import Episode, GuidelineDraft, GuidelineVersion, Segment, User, Work, WorkMember
from app.security import DB, CurrentUser, require_role
from app.services import add_event, check_work, get_or_404, latest_guideline

router = APIRouter(prefix="/api/works", tags=["작품 등록·기준"])

GENRES = ("판타지", "로맨스", "무협", "현대", "기타")
EMPTY_GUIDELINE = {"terms": [], "style_note": "", "personas": [], "localization_note": ""}


# ── 작품 등록 + 자동 배정 (관리자 배정 화면 대신) ──
class WorkIn(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    genre: Literal[GENRES]  # type: ignore[valid-type]
    description: str = Field(default="", max_length=1000)
    materials: str = Field(default="", max_length=5000)


@router.post("", status_code=201)
def create_work(body: WorkIn, user: CurrentUser, db: DB):
    require_role(user, "CLIENT")
    if not body.title.strip():
        raise bad_request("제목을 입력해 주세요", {"title": "필수 입력입니다"})
    manager = db.scalar(select(User).where(User.role == "MANAGER").order_by(User.id).limit(1))
    reviewers = list(db.scalars(select(User).where(User.role == "REVIEWER").order_by(User.id).limit(settings.reviewers_per_work)))
    if not manager or len(reviewers) < settings.reviewers_per_work:
        raise conflict("배정할 담당자·검수자 계정이 부족합니다")
    at = now()
    work = Work(client_id=user.id, title=body.title.strip(), genre=body.genre, description=body.description,
                materials=body.materials, status="UNASSIGNED", created_at=at, updated_at=at)
    db.add(work)
    db.flush()
    add_event(db, work, "WORK_CREATED", actor=user, at=at)
    # shortcut: 관리자 배정(SCR-04) 대신 시드된 담당자 1명 + 검수자 N명을 가입 순서대로 자동 배정. 배정 화면을 만들면 제거
    db.add(WorkMember(work_id=work.id, user_id=manager.id, member_role="MANAGER", assigned_at=at))
    for label, r in zip("ABCDE", reviewers):
        db.add(WorkMember(work_id=work.id, user_id=r.id, member_role="REVIEWER", reviewer_label=label, assigned_at=at))
    db.add(GuidelineDraft(work_id=work.id, content=EMPTY_GUIDELINE, updated_at=at))
    work.reviewer_count, work.status = len(reviewers), "SETUP"
    add_event(db, work, "WORK_ASSIGNED", at=at, count=len(reviewers))
    db.commit()
    return {"id": work.id}


# ── 화 등록 (BR-04, BR-05) ──
class SourceIn(BaseModel):
    title: str = Field(default="", max_length=100)
    source_text: str


def _check_source(text: str) -> list[str]:
    lines = split_lines(text)
    if not lines:
        raise bad_request("원문을 입력해 주세요", {"source_text": "필수 입력입니다"})
    if len(text) > settings.episode_max_chars:
        raise bad_request(f"원문은 {settings.episode_max_chars:,}자 이하여야 합니다 (현재 {len(text):,}자)")
    too_long = long_lines(lines, settings.line_max_chars)
    if too_long:
        n = too_long[0]
        raise bad_request(f"{n}번째 줄이 {settings.line_max_chars}자를 넘습니다 (현재 {len(lines[n - 1])}자)", {"lines": too_long})
    return lines


@router.post("/{work_id}/episodes/preview")
def preview_episode(work_id: int, body: SourceIn, user: CurrentUser, db: DB):
    """분할 미리보기 (저장 안 함). 오류도 400 대신 목록으로 돌려 화면에 표시한다."""
    check_work(db, user, get_or_404(db, Work, work_id), client=True)
    lines = split_lines(body.source_text)
    return {
        "count": len(lines), "chars": len(body.source_text), "max_chars": settings.episode_max_chars,
        "line_max_chars": settings.line_max_chars,
        "lines": [{"no": i + 1, "head": line[:40], "length": len(line), "too_long": len(line) > settings.line_max_chars}
                  for i, line in enumerate(lines)],
    }


@router.post("/{work_id}/episodes", status_code=201)
def add_episode(work_id: int, body: SourceIn, user: CurrentUser, db: DB):
    work = get_or_404(db, Work, work_id)
    check_work(db, user, work, client=True)
    lines = _check_source(body.source_text)
    at = now()
    number = (db.scalar(select(func.max(Episode.number)).where(Episode.work_id == work.id)) or 0) + 1
    ep = Episode(work_id=work.id, number=number, title=body.title.strip(), status="PENDING", status_changed_at=at, created_at=at)
    db.add(ep)
    db.flush()
    db.add_all(Segment(episode_id=ep.id, position=i + 1, source_text=t) for i, t in enumerate(lines))
    if work.status == "COMPLETED":  # 완료된 작품에 화 추가 → 진행 중
        work.status = "IN_PROGRESS"
    work.updated_at = at
    add_event(db, work, "EPISODE_ADDED", episode=ep, actor=user, at=at, ep=number)
    db.commit()
    return {"id": ep.id, "number": number, "segment_count": len(lines)}


# ── 기준 관리 축소판 (용어집만) ──
class TermIn(BaseModel):
    key: str | None = None
    source: str = Field(max_length=50)
    target: str = Field(max_length=100)
    forbidden: list[str] = Field(default_factory=list, max_length=10)


class PersonaIn(BaseModel):
    name: str = Field(max_length=50)
    voice: str = Field(max_length=300)


class DraftIn(BaseModel):
    terms: list[TermIn]
    # 문체 지침 (발표 피드백 반영): 보내지 않으면 기존 값을 유지한다
    style_note: str | None = Field(default=None, max_length=1000)
    personas: list[PersonaIn] | None = Field(default=None, max_length=20)


def _manager_work(db, user, work_id: int) -> Work:
    work = get_or_404(db, Work, work_id)
    check_work(db, user, work, manager=True)
    return work


@router.get("/{work_id}/guideline/draft")
def get_draft(work_id: int, user: CurrentUser, db: DB):
    work = _manager_work(db, user, work_id)
    draft = db.get(GuidelineDraft, work.id)
    gv = latest_guideline(db, work.id)
    return {"content": draft.content if draft else EMPTY_GUIDELINE, "updated_at": draft.updated_at if draft else None,
            "latest_version_no": gv.version_no if gv else None, "confirmed_at": gv.confirmed_at if gv else None,
            # 의뢰자가 등록한 작품 소개·자료: 문체 지침을 쓸 때 참고
            "work": {"description": work.description, "materials": work.materials}}


def _clean_terms(terms: list[TermIn]) -> list[dict]:
    out = []
    for t in terms:
        forbidden = [f.strip() for f in t.forbidden if f.strip()]
        if any(len(f) > 100 for f in forbidden):
            raise bad_request("금지 표현은 100자 이하여야 합니다")
        out.append({"key": t.key or uuid.uuid4().hex, "source": t.source.strip(), "target": t.target.strip(),
                    "meaning": "", "forbidden": forbidden, "note": ""})
    return out


@router.put("/{work_id}/guideline/draft")
def save_draft(work_id: int, body: DraftIn, user: CurrentUser, db: DB):
    work = _manager_work(db, user, work_id)
    draft = db.get(GuidelineDraft, work.id) or GuidelineDraft(work_id=work.id, content=EMPTY_GUIDELINE)
    content = {**draft.content, "terms": _clean_terms(body.terms)}
    if body.style_note is not None:
        content["style_note"] = body.style_note.strip()
    if body.personas is not None:  # 이름·말투가 모두 빈 줄은 버린다
        content["personas"] = [{"name": x.name.strip(), "voice": x.voice.strip()} for x in body.personas if x.name.strip() or x.voice.strip()]
    draft.content = content
    draft.updated_at = now()
    db.add(draft)
    db.commit()
    return {"updated_at": draft.updated_at}


def _style(content: dict) -> tuple:
    return content.get("style_note", ""), content.get("personas", [])


def _summary(prev: dict, cur: dict) -> dict:
    """용어는 고정 키로 짝을 지어 추가·수정·삭제 수 (F-04 처리 5). 문체 지침은 바뀌었는지만 기록."""
    p = {t["key"]: t for t in prev.get("terms", [])}
    c = {t["key"]: t for t in cur.get("terms", [])}
    return {"added": len(c.keys() - p.keys()), "deleted": len(p.keys() - c.keys()),
            "modified": sum(1 for k in c.keys() & p.keys() if c[k] != p[k]),
            "style_changed": _style(prev) != _style(cur)}


@router.post("/{work_id}/guideline/versions", status_code=201)
def confirm(work_id: int, user: CurrentUser, db: DB):
    """초안을 새 버전으로 확정 (추가 전용). 첫 확정이면 작품 진행 중."""
    work = _manager_work(db, user, work_id)
    draft = db.get(GuidelineDraft, work.id)
    terms = draft.content.get("terms", []) if draft else []
    if not terms:
        raise bad_request("용어를 1개 이상 등록해야 확정할 수 있습니다")
    blank = [i + 1 for i, t in enumerate(terms) if not t["source"] or not t["target"]]
    if blank:
        raise bad_request(f"원문 용어와 정해진 번역을 모두 입력해 주세요: {', '.join(map(str, blank))}번째 줄", {"terms": blank})
    seen: set[str] = set()
    for t in terms:
        if t["source"] in seen:
            raise bad_request(f"이미 등록된 원문 용어입니다: {t['source']}")
        seen.add(t["source"])
        if normalize(t["target"]).lower() in {normalize(f).lower() for f in t["forbidden"]}:
            raise bad_request(f"정해진 번역이 금지 표현 목록에 있습니다: {t['source']}")
    nameless = [i + 1 for i, x in enumerate(draft.content.get("personas", [])) if not x["name"]]
    if nameless:
        raise bad_request(f"인물 이름을 입력해 주세요: 인물별 말투 {', '.join(map(str, nameless))}번째 줄", {"personas": nameless})
    prev = latest_guideline(db, work.id)
    summary = _summary(prev.content if prev else {}, draft.content)
    if prev and not any(summary.values()):
        raise bad_request("변경 사항이 없습니다")
    at = now()
    gv = GuidelineVersion(work_id=work.id, version_no=(prev.version_no if prev else 0) + 1, content=draft.content,
                          summary=summary, confirmed_by=user.id, confirmed_at=at)
    db.add(gv)
    if work.status == "SETUP":
        work.status = "IN_PROGRESS"
    work.updated_at = at
    add_event(db, work, "GUIDELINE_CONFIRMED", actor=user, at=at, version=gv.version_no)
    db.commit()
    return {"version_no": gv.version_no, "summary": summary}
