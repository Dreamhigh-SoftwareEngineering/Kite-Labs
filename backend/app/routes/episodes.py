from typing import Literal

from fastapi import APIRouter, BackgroundTasks
from pydantic import BaseModel
from sqlalchemy import select

from app import services as sv
from app.domain import is_disagree
from app.errors import conflict
from app.models import Final, FinalSegment, GuidelineVersion, Submission, Task, TranslationRun, User
from app.security import DB, CurrentUser
from app.services import episode_for

router = APIRouter(prefix="/api/episodes", tags=["화"])


@router.get("/{episode_id}/status")
def status(episode_id: int, user: CurrentUser, db: DB):
    """폴링용 (BR-20)."""
    ep, _ = episode_for(db, user, episode_id, client=True, manager=True, admin=True)
    return {"status": ep.status, "baseline_status": ep.baseline_status, "status_changed_at": ep.status_changed_at}


@router.post("/{episode_id}/translation", status_code=202)
def start_translation(episode_id: int, user: CurrentUser, db: DB, bg: BackgroundTasks):
    sv.start_translation(db, user, episode_id)
    bg.add_task(sv.run_translation, episode_id)
    return {"status": "TRANSLATING"}


@router.post("/{episode_id}/baseline", status_code=202)
def start_baseline(episode_id: int, user: CurrentUser, db: DB, bg: BackgroundTasks):
    sv.start_baseline(db, user, episode_id)
    bg.add_task(sv.run_baseline, episode_id)
    return {"baseline_status": "RUNNING"}


@router.get("/{episode_id}/translation")
def translation(episode_id: int, user: CurrentUser, db: DB):
    """담당자용: 번역안 A·B, 비교용 A·B, 기준 용어집, 실행 기록 (모델명 포함)."""
    ep, work = episode_for(db, user, episode_id, manager=True)
    runs = list(db.scalars(select(TranslationRun).where(TranslationRun.episode_id == ep.id).order_by(TranslationRun.id)))
    ok = {(r.kind, r.slot): {o["position"]: o["text"] for o in r.output} for r in runs if r.status == "SUCCEEDED"}
    gv = db.get(GuidelineVersion, ep.guideline_version_id) if ep.guideline_version_id else sv.latest_guideline(db, work.id)
    col = lambda kind, slot, pos: ok.get((kind, slot), {}).get(pos)  # noqa: E731
    return {
        "work_id": work.id, "work_title": work.title, "episode_id": ep.id, "episode_no": ep.number,
        "status": ep.status, "baseline_status": ep.baseline_status, "status_changed_at": ep.status_changed_at,
        "guideline_version_no": gv.version_no if gv else None, "terms": gv.content["terms"] if gv else [],
        "model_labels": sv.demo_data()["modelLabels"],
        "rows": [{"segment_id": s.id, "no": s.position, "source": s.source_text,
                  "primary_a": col("PRIMARY", "A", s.position), "primary_b": col("PRIMARY", "B", s.position),
                  "baseline_a": col("BASELINE", "A", s.position), "baseline_b": col("BASELINE", "B", s.position)}
                 for s in sv.segments_of(db, ep.id)],
        "runs": [{"kind": r.kind, "slot": r.slot, "model": r.model_id, "status": r.status, "error_type": r.error_type,
                  "at": r.created_at} for r in runs],
    }


@router.get("/{episode_id}/review-board")
def review_board(episode_id: int, user: CurrentUser, db: DB):
    ep, _ = episode_for(db, user, episode_id, manager=True)
    tasks = db.scalars(select(Task).where(Task.episode_id == ep.id).order_by(Task.reviewer_label))
    return [{"task_id": t.id, "label": t.reviewer_label, "name": db.get(User, t.reviewer_id).name, "status": t.status,
             "updated_at": t.updated_at} for t in tasks]


@router.get("/{episode_id}/final/draft")
def final_draft(episode_id: int, user: CurrentUser, db: DB):
    """3인 비교: 승인 제출본별 문장 텍스트 (Gold 제외), 불일치."""
    ep, work = episode_for(db, user, episode_id, manager=True)
    approved = sv.approved_submissions(db, ep)
    texts = {label: sv.segment_texts(db, sub) for label, sub in approved.items()}
    segments = sv.segments_of(db, ep.id)
    tasks = list(db.scalars(select(Task).where(Task.episode_id == ep.id).order_by(Task.reviewer_label)))
    members = sv.reviewers_of(db, work.id)  # 작업이 아직 없는 화도 검수자 칸은 있다
    ready = ep.status == "APPROVED_ALL"
    return {
        "work_title": work.title, "episode_no": ep.number, "status": ep.status,
        "approved_count": sum(t.status == "APPROVED" for t in tasks), "reviewer_count": work.reviewer_count,
        "approved": [{"label": m.reviewer_label, "name": db.get(User, m.user_id).name,
                      "submission_number": approved[m.reviewer_label].number if m.reviewer_label in approved else None,
                      "texts": {str(k): v for k, v in texts.get(m.reviewer_label, {}).items()}} for m in members],
        "rows": [{"segment_id": s.id, "no": s.position, "source": s.source_text,
                  "disagree": ready and is_disagree([texts[label].get(s.id, "") for label in texts])} for s in segments],
        "final": _final_out(db, ep.id, manager=True),
    }


class FinalLineIn(BaseModel):
    segment_id: int
    source: Literal["REVIEWER", "MANAGER_EDIT"]
    label: str | None = None
    text: str | None = None


class FinalIn(BaseModel):
    base_label: str
    lines: list[FinalLineIn]


@router.post("/{episode_id}/final", status_code=201)
def finalize(episode_id: int, body: FinalIn, user: CurrentUser, db: DB):
    sv.finalize(db, user, episode_id, body.base_label, [ln.model_dump() for ln in body.lines])
    return _final_out(db, episode_id, manager=True)


def _final_out(db, episode_id: int, *, manager: bool) -> dict | None:
    f = db.scalar(select(Final).where(Final.episode_id == episode_id))
    if not f:
        return None
    segs = {s.id: s.position for s in sv.segments_of(db, episode_id)}
    lines = sorted(db.scalars(select(FinalSegment).where(FinalSegment.final_id == f.id)), key=lambda x: segs[x.segment_id])
    manager_n = sum(ln.source_type == "MANAGER_EDIT" for ln in lines)
    out = {"at": f.finalized_at, "summary": {"total": len(lines), "reviewer": len(lines) - manager_n, "manager": manager_n}}
    if not manager:  # 의뢰자: 문장 텍스트 + 출처별 수만 (BR-19, AC-09-6)
        return {**out, "lines": [ln.text for ln in lines]}
    subs = {s.id: s.number for s in db.scalars(select(Submission).where(Submission.id.in_(
        [ln.source_submission_id for ln in lines if ln.source_submission_id])))}
    return {**out, "base_label": f.base_label,
            "lines": [{"segment_id": ln.segment_id, "text": ln.text, "source_type": ln.source_type,
                       "source_label": ln.source_label, "submission_number": subs.get(ln.source_submission_id)} for ln in lines]}


@router.get("/{episode_id}/final")
def get_final(episode_id: int, user: CurrentUser, db: DB):
    ep, _ = episode_for(db, user, episode_id, client=True, manager=True)
    out = _final_out(db, ep.id, manager=user.role == "MANAGER")
    if out is None:
        raise conflict("확정된 최종본이 없습니다")
    return out

