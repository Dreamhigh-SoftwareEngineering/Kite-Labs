from dataclasses import asdict
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import select

from app import services as sv
from app.domain import check_sentence, terms_from
from app.errors import bad_request
from app.models import (Episode, GoldFinalVerdict, GoldItem, GoldJudgment, GuidelineVersion, ReviewDecision, Submission,
                        SubmissionItem, Task, TaskDraft, User, Work)
from app.security import DB, CurrentUser, require_role

router = APIRouter(prefix="/api", tags=["작업·검토"])


def _terms(db, ep: Episode):
    gv = db.get(GuidelineVersion, ep.guideline_version_id) if ep.guideline_version_id else None
    return gv, terms_from(gv.content) if gv else []


def _decisions(db, task_id: int) -> list[tuple[Submission, ReviewDecision]]:
    return list(db.execute(select(Submission, ReviewDecision).join(ReviewDecision, ReviewDecision.submission_id == Submission.id)
                           .where(Submission.task_id == task_id).order_by(ReviewDecision.decided_at)))


# ── 검수자 (F-07, F-11) ──
@router.get("/me/tasks")
def my_tasks(user: CurrentUser, db: DB):
    require_role(user, "REVIEWER")
    order = {"REJECTED": 0, "NOT_STARTED": 1, "DRAFTING": 1, "SUBMITTED": 2, "APPROVED": 3}
    rows = db.execute(select(Task, Episode, Work).join(Episode, Episode.id == Task.episode_id).join(Work, Work.id == Episode.work_id)
                      .where(Task.reviewer_id == user.id))
    out = [{"task_id": t.id, "work_id": w.id, "episode_id": e.id, "work_title": w.title, "episode_no": e.number, "label": t.reviewer_label, "status": t.status,
            "has_rejection": t.status == "REJECTED", "updated_at": t.updated_at} for t, e, w in rows]
    return sorted(out, key=lambda r: (order[r["status"]], r["updated_at"]))


@router.get("/tasks/{task_id}")
def reviewer_task(task_id: int, user: CurrentUser, db: DB):
    """검수자용: 무작위 항목 ID와 순번만. 원문 문장 ID·Gold 여부·모델명 없음 (BR-07, BR-14)."""
    task, ep, work = sv.task_for(db, user, task_id, reviewer=True)
    gv, _ = _terms(db, ep)
    items = sv.task_items(db, task.id)
    draft = db.get(TaskDraft, task.id)
    decs = _decisions(db, task.id)
    last = decs[-1] if decs else None
    return {
        "task_id": task.id, "work_id": work.id, "work_title": work.title, "episode_no": ep.number, "label": task.reviewer_label,
        "status": task.status, "updated_at": task.updated_at,
        "guideline_version_no": gv.version_no if gv else None, "terms": gv.content["terms"] if gv else [],
        "style_note": gv.content.get("style_note", "") if gv else "", "personas": gv.content.get("personas", []) if gv else [],
        "items": [{"id": it.id, "no": it.position, "source": sv.source_of(db, it), "text_a": it.text_a, "text_b": it.text_b}
                  for it in items],
        "draft": {**draft.content, "saved_at": draft.saved_at} if draft else None,
        "rejection": {"at": last[1].decided_at, "reason": last[1].reason}
                     if task.status == "REJECTED" and last and last[1].decision == "REJECT" else None,
        "approved_at": last[1].decided_at if task.status == "APPROVED" and last else None,
    }


class EditItem(BaseModel):
    item_id: str
    choice: Literal["A", "B"]
    text: str


class EditsIn(BaseModel):
    base_choice: Literal["A", "B"] | None = None
    items: list[EditItem]


@router.put("/tasks/{task_id}/draft")
def save_draft(task_id: int, body: EditsIn, user: CurrentUser, db: DB):
    d = sv.save_draft(db, user, task_id, body.base_choice, [i.model_dump() for i in body.items])
    return {"saved_at": d.saved_at}


@router.post("/tasks/{task_id}/check")
def check(task_id: int, body: EditsIn, user: CurrentUser, db: DB):
    """현재 편집 텍스트의 용어 검사 (저장 안 함)."""
    task, ep, _ = sv.task_for(db, user, task_id, reviewer=True)
    _, terms = _terms(db, ep)
    items = sv.task_items(db, task.id)
    if len(body.items) != len(items):
        raise bad_request("작업 항목이 맞지 않습니다. 화면을 새로고침해 주세요")
    return [[asdict(v) for v in check_sentence(sv.source_of(db, it), e.text, terms)] for it, e in zip(items, body.items)]


@router.post("/tasks/{task_id}/submissions", status_code=201)
def submit(task_id: int, body: EditsIn, user: CurrentUser, db: DB):
    sub = sv.submit(db, user, task_id, body.base_choice, [i.model_dump() for i in body.items])
    return {"submission_id": sub.id, "number": sub.number, "term_violation_count": sub.term_violation_count}


# ── 담당자 검토 (F-08, F-10) ──
@router.get("/tasks/{task_id}/review")
def review(task_id: int, user: CurrentUser, db: DB):
    task, ep, work = sv.task_for(db, user, task_id, manager=True)
    _, terms = _terms(db, ep)
    sub = sv.last_submission(db, task.id)
    board = db.scalars(select(Task).where(Task.episode_id == ep.id).order_by(Task.reviewer_label))
    decs = _decisions(db, task.id)
    rows, pending = [], 0
    if sub:
        sitems = {si.task_item_id: si for si in db.scalars(select(SubmissionItem).where(SubmissionItem.submission_id == sub.id))}
        judgments = {j.task_item_id: j for j in db.scalars(select(GoldJudgment).where(GoldJudgment.submission_id == sub.id))}
        for it in sv.task_items(db, task.id):
            si, src = sitems[it.id], sv.source_of(db, it)
            gold = None
            if it.gold_item_id:
                g, j = db.get(GoldItem, it.gold_item_id), judgments.get(it.id)
                final = j and db.scalar(select(GoldFinalVerdict.verdict).where(GoldFinalVerdict.judgment_id == j.id)
                                        .order_by(GoldFinalVerdict.id.desc()).limit(1))
                pending += not final
                gold = {"source": g.source_text, "error_a": g.error_text_a, "error_b": g.error_text_b or g.error_text_a,
                        "reference": g.reference_text, "error_description": g.error_description, "error_type": g.error_type,
                        "judgment": j and {"id": j.id, "method": j.method, "verdict": j.verdict, "reasons": j.reasons},
                        "final": final or None}
            rows.append({"item_id": it.id, "no": it.position, "source": src, "choice": si.choice, "ai_text": si.ai_text,
                         "text": si.submitted_text, "changed": si.changed,
                         "violations": [asdict(v) for v in check_sentence(src, si.submitted_text, terms)], "gold": gold})
    return {
        "task_id": task.id, "episode_id": ep.id, "work_title": work.title, "episode_no": ep.number,
        "label": task.reviewer_label, "status": task.status,
        "model_labels": sv.demo_data()["modelLabels"],
        "reviewers": [{"task_id": t.id, "label": t.reviewer_label, "name": db.get(User, t.reviewer_id).name, "status": t.status}
                      for t in board],
        "submission": sub and {"id": sub.id, "number": sub.number, "at": sub.submitted_at, "changed": sub.changed_count,
                               "total": sub.total_count, "violations": sub.term_violation_count,
                               "choice_a": sub.choice_a_count, "choice_b": sub.choice_b_count},
        "rows": rows, "gold_pending": pending,
        "rejections": [{"number": s.number, "at": d.decided_at, "reason": d.reason} for s, d in decs if d.decision == "REJECT"],
        "last_decision": decs and {"decision": decs[-1][1].decision, "at": decs[-1][1].decided_at} or None,
    }


class DecisionIn(BaseModel):
    decision: Literal["APPROVE", "REJECT"]
    reason: str | None = None


@router.post("/submissions/{submission_id}/decision", status_code=201)
def decision(submission_id: int, body: DecisionIn, user: CurrentUser, db: DB):
    sv.decide(db, user, submission_id, body.decision, body.reason)
    return {"ok": True}


class GoldFinalIn(BaseModel):
    verdict: Literal["CORRECTED", "NOT_CORRECTED"]


@router.post("/gold-judgments/{judgment_id}/final", status_code=201)
def gold_final(judgment_id: int, body: GoldFinalIn, user: CurrentUser, db: DB):
    j = sv.get_or_404(db, GoldJudgment, judgment_id)
    sub = db.get(Submission, j.submission_id)
    sv.task_for(db, user, sub.task_id, manager=True)
    db.add(GoldFinalVerdict(judgment_id=j.id, verdict=body.verdict, decided_by=user.id))
    db.commit()
    return {"ok": True}
