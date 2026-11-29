"""권한 검사·상태 전이·이벤트. 상태는 이 파일의 함수에서만 바꾼다 (fs.md 2-2)."""

import json
import random
import time
from functools import lru_cache

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import SessionLocal, now
from app.domain import check_sentence, judge_gold, normalize, terms_from
from app.errors import bad_request, conflict, forbidden, not_found
from app.models import (Episode, Event, Final, FinalSegment, GoldItem, GoldJudgment, GuidelineVersion, ReviewDecision, Segment,
                        Submission, SubmissionItem, Task, TaskDraft, TaskItem, TranslationRun, User, Work, WorkMember)


@lru_cache
def demo_data() -> dict:
    return json.loads(settings.demo_data_path.read_text(encoding="utf-8"))


# ── 접근 검사 (srs.md 3장, BR-01) ──
def get_or_404(db: Session, model, id_):
    obj = db.get(model, id_)
    if obj is None:
        raise not_found()
    return obj


def member_of(db: Session, work_id: int, user_id: int) -> WorkMember | None:
    return db.scalar(select(WorkMember).where(WorkMember.work_id == work_id, WorkMember.user_id == user_id))


def check_work(db: Session, user: User, work: Work, *, client=False, manager=False, reviewer=False, admin=False) -> None:
    """허용할 관계를 켠다. client=본인 작품, manager/reviewer=배정, admin=전체."""
    if client and user.role == "CLIENT" and work.client_id == user.id:
        return
    if admin and user.role == "ADMIN":
        return
    if (manager and user.role == "MANAGER") or (reviewer and user.role == "REVIEWER"):
        if member_of(db, work.id, user.id):
            return
    raise forbidden()


def episode_for(db: Session, user: User, episode_id: int, **need) -> tuple[Episode, Work]:
    ep = get_or_404(db, Episode, episode_id)
    work = db.get(Work, ep.work_id)
    check_work(db, user, work, **need)
    return ep, work


def task_for(db: Session, user: User, task_id: int, *, reviewer=False, manager=False) -> tuple[Task, Episode, Work]:
    task = get_or_404(db, Task, task_id)
    ep = db.get(Episode, task.episode_id)
    work = db.get(Work, ep.work_id)
    if reviewer and user.role == "REVIEWER" and task.reviewer_id == user.id:
        return task, ep, work
    if manager and user.role == "MANAGER" and member_of(db, work.id, user.id):
        return task, ep, work
    raise forbidden()


# ── 이벤트 (fs.md 6장, BR-25: 본문 텍스트 없음) ──
def add_event(db: Session, work: Work, type_: str, *, episode: Episode | None = None, actor: User | None = None,
              client_visible: bool = True, at=None, **payload) -> None:
    db.add(Event(work_id=work.id, episode_id=episode.id if episode else None, type=type_,
                 actor_id=actor.id if actor else None, payload=payload, client_visible=client_visible,
                 created_at=at or now()))


def set_episode_status(ep: Episode, status: str, at=None) -> None:
    ep.status = status
    ep.status_changed_at = at or now()


def latest_guideline(db: Session, work_id: int) -> GuidelineVersion | None:
    return db.scalar(select(GuidelineVersion).where(GuidelineVersion.work_id == work_id)
                     .order_by(GuidelineVersion.version_no.desc()).limit(1))


def segments_of(db: Session, episode_id: int) -> list[Segment]:
    return list(db.scalars(select(Segment).where(Segment.episode_id == episode_id).order_by(Segment.position)))


def reviewers_of(db: Session, work_id: int) -> list[WorkMember]:
    return list(db.scalars(select(WorkMember).where(WorkMember.work_id == work_id, WorkMember.member_role == "REVIEWER")
                           .order_by(WorkMember.reviewer_label)))


# ── 작업 생성 (F-05 처리 7, F-10 출제) ──
def create_task(db: Session, ep: Episode, m: WorkMember, segments: list[Segment], texts: dict[str, list[str]],
                golds: list[GoldItem], rng: random.Random, at=None) -> Task:
    task = Task(episode_id=ep.id, reviewer_id=m.user_id, reviewer_label=m.reviewer_label,
                created_at=at or now(), updated_at=at or now())
    db.add(task)
    db.flush()
    rows: list[dict] = [dict(kind="SEGMENT", segment_id=s.id, text_a=texts["A"][i], text_b=texts["B"][i])
                        for i, s in enumerate(segments)]
    for g in golds:  # 문장 사이 무작위 위치 (BR-11)
        rows.insert(rng.randint(0, len(rows)),
                    dict(kind="GOLD", gold_item_id=g.id, text_a=g.error_text_a, text_b=g.error_text_b or g.error_text_a))
    for pos, r in enumerate(rows, 1):
        db.add(TaskItem(task_id=task.id, position=pos, **r))
    return task


def gold_candidates(db: Session, work: Work, reviewer_id: int, segments: list[Segment]) -> list[GoldItem]:
    used = set(db.scalars(select(TaskItem.gold_item_id).join(Task, Task.id == TaskItem.task_id)
                          .where(Task.reviewer_id == reviewer_id, TaskItem.gold_item_id.is_not(None))))
    seg_texts = {normalize(s.source_text) for s in segments}
    return [g for g in db.scalars(select(GoldItem).where(GoldItem.work_id == work.id, GoldItem.is_active).order_by(GoldItem.id))
            if g.id not in used and normalize(g.source_text) not in seg_texts]


# ── 번역 (F-05): shortcut 데모 캐시만. 원문이 demo-data.json 1화와 같을 때만 성공 ──
def _demo_cache(segments: list[Segment]) -> dict | None:
    d = demo_data()
    if [normalize(s.source_text) for s in segments] != [normalize(x["text"]) for x in d["segments"]]:
        return None
    return {k: [x["text"] for x in v] for k, v in d["translations"].items()}


def demo_golds(work: Work) -> list[GoldItem]:
    return [GoldItem(work_id=work.id, source_text=g["source"], error_text_a=g["errorA"], error_text_b=g.get("errorB"),
                     reference_text=g["reference"], error_description=g["errorDescription"], error_type=g["errorType"],
                     demo_reviewer_text=g.get("demoReviewerText"), demo_verdict=g.get("demoVerdict")) for g in demo_data()["gold"]]


def ensure_demo_golds(db: Session, work: Work) -> None:
    """데모 작품에 Gold 문항이 없으면 demo-data.json의 문항을 등록한다 (SCR-07이 범위 밖이라 대신)."""
    if not db.scalar(select(func.count()).select_from(GoldItem).where(GoldItem.work_id == work.id)):
        db.add_all(demo_golds(work))
        db.flush()


def start_translation(db: Session, user: User, episode_id: int) -> None:
    ep, work = episode_for(db, user, episode_id, manager=True)
    if ep.status == "TRANSLATING":
        raise conflict("이미 번역 중입니다")
    if ep.status not in ("PENDING", "FAILED"):
        raise conflict("검수가 시작된 화는 다시 번역할 수 없습니다. 새 기준은 다음 화부터 적용됩니다")
    gv = latest_guideline(db, work.id)
    if not gv:
        raise conflict("확정된 기준 버전이 없습니다. 기준을 먼저 확정해 주세요")
    ep.guideline_version_id = gv.id
    set_episode_status(ep, "TRANSLATING")
    db.commit()


def run_translation(episode_id: int) -> None:
    time.sleep(settings.translate_delay_sec)
    with SessionLocal() as db:
        ep = db.get(Episode, episode_id)
        if ep is None or ep.status != "TRANSLATING":
            return
        work = db.get(Work, ep.work_id)
        segments = segments_of(db, ep.id)
        cache = _demo_cache(segments)
        labels = demo_data()["modelLabels"]
        for slot in ("A", "B"):
            ok = cache is not None
            db.add(TranslationRun(episode_id=ep.id, kind="PRIMARY", slot=slot, model_id=labels[slot],
                                  guideline_version_id=ep.guideline_version_id,
                                  status="SUCCEEDED" if ok else "FAILED",
                                  output=[{"position": i + 1, "text": t} for i, t in enumerate(cache[f"primary{slot}"])] if ok else None,
                                  error_type=None if ok else "CACHE_MISS"))
        if cache is None:
            set_episode_status(ep, "FAILED")
            add_event(db, work, "TRANSLATION_FAILED", episode=ep, client_visible=False, ep=ep.number)
        else:
            texts = {"A": cache["primaryA"], "B": cache["primaryB"]}
            rng = random.Random(f"{ep.id}")
            ensure_demo_golds(db, work)
            for i, m in enumerate(reviewers_of(db, work.id)):
                cands = gold_candidates(db, work, m.user_id, segments)
                # shortcut: 데모 캐시 화는 문항을 검수자 순서대로 돌려 낸다 (A→GS-01, B→GS-02, C→GS-01). 실번역을 붙이면 무작위만 남긴다
                golds = [cands[i % len(cands)]] if cands and settings.gold_per_task == 1 else                     rng.sample(cands, min(settings.gold_per_task, len(cands)))
                create_task(db, ep, m, segments, texts, golds, rng)
            set_episode_status(ep, "IN_REVIEW")
            add_event(db, work, "TRANSLATION_COMPLETED", episode=ep, ep=ep.number)
        db.commit()


def start_baseline(db: Session, user: User, episode_id: int) -> None:
    ep, _ = episode_for(db, user, episode_id, manager=True)
    if ep.baseline_status in ("RUNNING", "DONE"):
        raise conflict("비교용 번역이 이미 있습니다")
    ep.baseline_status = "RUNNING"
    db.commit()


def run_baseline(episode_id: int) -> None:
    time.sleep(settings.translate_delay_sec)
    with SessionLocal() as db:
        ep = db.get(Episode, episode_id)
        if ep is None or ep.baseline_status != "RUNNING":
            return
        cache = _demo_cache(segments_of(db, ep.id))
        labels = demo_data()["modelLabels"]
        for slot in ("A", "B"):
            ok = cache is not None
            db.add(TranslationRun(episode_id=ep.id, kind="BASELINE", slot=slot, model_id=labels[slot],
                                  guideline_version_id=None, status="SUCCEEDED" if ok else "FAILED",
                                  output=[{"position": i + 1, "text": t} for i, t in enumerate(cache[f"baseline{slot}"])] if ok else None,
                                  error_type=None if ok else "CACHE_MISS"))
        ep.baseline_status = "DONE" if cache else "FAILED"
        db.commit()


def recover_on_startup() -> None:
    """서버가 재시작되면 진행 중이던 번역은 중단된 것으로 본다 (AC-05-8). 데모 지연은 수 초뿐이라 시간 조건 없이 처리."""
    with SessionLocal() as db:
        for ep in db.scalars(select(Episode).where(Episode.status == "TRANSLATING")):
            for slot in ("A", "B"):
                db.add(TranslationRun(episode_id=ep.id, kind="PRIMARY", slot=slot, model_id="-", status="FAILED",
                                      guideline_version_id=ep.guideline_version_id, output=None, error_type="INTERRUPTED"))
            set_episode_status(ep, "FAILED")
        for ep in db.scalars(select(Episode).where(Episode.baseline_status == "RUNNING")):
            ep.baseline_status = "NONE"
        db.commit()


# ── 검수자 작업 (F-07) ──
def task_items(db: Session, task_id: int) -> list[TaskItem]:
    return list(db.scalars(select(TaskItem).where(TaskItem.task_id == task_id).order_by(TaskItem.position)))


def last_submission(db: Session, task_id: int) -> Submission | None:
    return db.scalar(select(Submission).where(Submission.task_id == task_id).order_by(Submission.number.desc()).limit(1))


def _validate_edits(items: list[TaskItem], base_choice: str | None, edits: list[dict]) -> None:
    if base_choice not in ("A", "B"):
        raise bad_request("기본 번역안을 먼저 선택해 주세요")
    if [e["item_id"] for e in edits] != [it.id for it in items]:
        raise bad_request("작업 항목이 맞지 않습니다. 화면을 새로고침해 주세요")
    if any(e["choice"] not in ("A", "B") for e in edits):
        raise bad_request("번역안은 A 또는 B여야 합니다")
    long = [i + 1 for i, e in enumerate(edits) if len(e["text"]) > settings.edit_max_chars]
    if long:
        raise bad_request(f"문장은 {settings.edit_max_chars:,}자 이하여야 합니다: {long[0]}번", {"items": long})


def save_draft(db: Session, user: User, task_id: int, base_choice: str | None, edits: list[dict]) -> TaskDraft:
    task, _, _ = task_for(db, user, task_id, reviewer=True)
    if task.status in ("SUBMITTED", "APPROVED"):
        raise conflict("제출한 작업은 수정할 수 없습니다")
    _validate_edits(task_items(db, task.id), base_choice, edits)
    draft = db.get(TaskDraft, task.id) or TaskDraft(task_id=task.id, content={})
    draft.content = {"base_choice": base_choice, "items": edits}
    draft.saved_at = now()
    db.add(draft)
    task.status = "DRAFTING"
    task.updated_at = draft.saved_at
    db.commit()
    return draft


def source_of(db: Session, it: TaskItem) -> str:
    return db.get(GoldItem, it.gold_item_id).source_text if it.gold_item_id else db.get(Segment, it.segment_id).source_text


def build_submission(db: Session, task: Task, ep: Episode, number: int, base_choice: str, edits: list[dict], at) -> Submission:
    """제출본 + 항목 + Gold 판정 기록. 시드도 같은 함수로 만든다."""
    items = task_items(db, task.id)
    gv = db.get(GuidelineVersion, ep.guideline_version_id) if ep.guideline_version_id else None
    terms = terms_from(gv.content) if gv else []
    rows = []
    for it, e in zip(items, edits):
        ai = it.text_a if e["choice"] == "A" else it.text_b
        rows.append((it, e, ai, normalize(ai) != normalize(e["text"])))
    sub = Submission(task_id=task.id, number=number, guideline_version_id=ep.guideline_version_id, base_choice=base_choice,
                     submitted_at=at, changed_count=sum(r[3] for r in rows), total_count=len(rows),
                     term_violation_count=sum(len(check_sentence(source_of(db, it), e["text"], terms)) for it, e, _, _ in rows),
                     choice_a_count=sum(e["choice"] == "A" for e in edits), choice_b_count=sum(e["choice"] == "B" for e in edits))
    db.add(sub)
    db.flush()
    for it, e, ai, changed in rows:
        db.add(SubmissionItem(submission_id=sub.id, task_item_id=it.id, choice=e["choice"], ai_text=ai,
                              submitted_text=e["text"], changed=changed))
        if it.gold_item_id:
            # shortcut: 판정이 규칙·저장 판정뿐이라 즉시 실행. 판정 모델을 붙이면 백그라운드로 옮긴다 (BR-15)
            g = db.get(GoldItem, it.gold_item_id)
            j = judge_gold(g.error_text_a, g.error_text_b, g.demo_reviewer_text, g.demo_verdict, e["text"])
            db.add(GoldJudgment(submission_id=sub.id, task_item_id=it.id, gold_item_id=g.id, created_at=at, **j))
    return sub


def submit(db: Session, user: User, task_id: int, base_choice: str | None, edits: list[dict]) -> Submission:
    task, ep, work = task_for(db, user, task_id, reviewer=True)
    if task.status in ("SUBMITTED", "APPROVED"):
        raise conflict("제출한 작업은 수정할 수 없습니다")
    _validate_edits(task_items(db, task.id), base_choice, edits)
    empty = [i + 1 for i, e in enumerate(edits) if not e["text"].strip()]
    if empty:
        raise bad_request(f"비어 있는 문장이 있습니다: {', '.join(map(str, empty))}번", {"items": empty})
    at = now()
    prev = last_submission(db, task.id)
    sub = build_submission(db, task, ep, (prev.number if prev else 0) + 1, base_choice, edits, at)
    # 반려 후 다시 편집할 때 직전 제출본으로 시작 (fs.md F-07 처리 4)
    draft = db.get(TaskDraft, task.id) or TaskDraft(task_id=task.id, content={})
    draft.content, draft.saved_at = {"base_choice": base_choice, "items": edits}, at
    db.add(draft)
    task.status, task.updated_at = "SUBMITTED", at
    add_event(db, work, "SUBMITTED", episode=ep, actor=user, at=at, ep=ep.number, reviewer=task.reviewer_label, round=sub.number)
    db.commit()
    return sub


# ── 승인·반려 (F-08) ──
def decide(db: Session, user: User, submission_id: int, decision: str, reason: str | None) -> None:
    sub = get_or_404(db, Submission, submission_id)
    task, ep, work = task_for(db, user, sub.task_id, manager=True)
    last = last_submission(db, task.id)
    if task.status != "SUBMITTED" or last.id != sub.id:
        raise conflict("검토할 제출본이 없습니다")
    reason = (reason or "").strip() or None
    if decision == "REJECT" and not (reason and 5 <= len(reason) <= 500):
        raise bad_request("반려 사유는 5자 이상 500자 이하로 입력해 주세요", {"reason": "5–500자"})
    at = now()
    db.add(ReviewDecision(submission_id=sub.id, decision=decision, reason=reason if decision == "REJECT" else None,
                          decided_by=user.id, decided_at=at))
    task.status, task.updated_at = ("APPROVED" if decision == "APPROVE" else "REJECTED"), at
    add_event(db, work, "APPROVED" if decision == "APPROVE" else "REJECTED", episode=ep, actor=user, at=at,
              ep=ep.number, reviewer=task.reviewer_label)
    db.flush()
    approved = db.scalar(select(func.count()).select_from(Task).where(Task.episode_id == ep.id, Task.status == "APPROVED"))
    if decision == "APPROVE" and approved == work.reviewer_count:  # BR-16
        set_episode_status(ep, "APPROVED_ALL", at)
        add_event(db, work, "EPISODE_APPROVED_ALL", episode=ep, at=at, ep=ep.number)
    db.commit()


# ── 최종본 (F-09) ──
def approved_submissions(db: Session, ep: Episode) -> dict[str, Submission]:
    """검수자 표시명 → 가장 최근 승인 제출본."""
    out: dict[str, Submission] = {}
    for task in db.scalars(select(Task).where(Task.episode_id == ep.id)):
        sub = db.scalar(select(Submission).join(ReviewDecision, ReviewDecision.submission_id == Submission.id)
                        .where(Submission.task_id == task.id, ReviewDecision.decision == "APPROVE")
                        .order_by(Submission.number.desc()).limit(1))
        if sub:
            out[task.reviewer_label] = sub
    return out


def segment_texts(db: Session, sub: Submission) -> dict[int, str]:
    """제출본의 문장별 텍스트 (Gold 항목 제외, BR-17)."""
    rows = db.execute(select(TaskItem.segment_id, SubmissionItem.submitted_text)
                      .join(TaskItem, TaskItem.id == SubmissionItem.task_item_id)
                      .where(SubmissionItem.submission_id == sub.id, TaskItem.segment_id.is_not(None)))
    return {seg_id: text for seg_id, text in rows}


def finalize(db: Session, user: User, episode_id: int, base_label: str, lines: list[dict]) -> None:
    ep, work = episode_for(db, user, episode_id, manager=True)
    if db.scalar(select(Final).where(Final.episode_id == ep.id)):
        raise conflict("이미 확정된 화입니다")
    if ep.status != "APPROVED_ALL":
        raise conflict("모든 검수자가 승인해야 확정할 수 있습니다")
    approved = approved_submissions(db, ep)
    if base_label not in approved:
        raise bad_request("승인된 제출본만 기준으로 선택할 수 있습니다")
    segments = segments_of(db, ep.id)
    by_seg = {ln["segment_id"]: ln for ln in lines}
    if set(by_seg) != {s.id for s in segments}:
        raise bad_request("모든 문장의 최종 번역을 지정해야 합니다")
    texts = {label: segment_texts(db, sub) for label, sub in approved.items()}
    resolved = []
    for s in segments:
        ln = by_seg[s.id]
        if ln["source"] == "MANAGER_EDIT":
            resolved.append((s, (ln.get("text") or "").strip(), "MANAGER_EDIT", None, None))
        elif ln.get("label") in approved:  # 검수자 채택: 텍스트는 서버의 승인본에서 가져온다
            resolved.append((s, texts[ln["label"]][s.id], "REVIEWER", ln["label"], approved[ln["label"]].id))
        else:
            raise bad_request("승인된 제출본만 채택할 수 있습니다")
    empty = [s.position for s, text, *_ in resolved if not text]
    if empty:
        raise bad_request(f"비어 있는 문장이 있습니다: {', '.join(map(str, empty))}번", {"lines": empty})
    if any(len(text) > settings.edit_max_chars for _, text, *_ in resolved):
        raise bad_request(f"문장은 {settings.edit_max_chars:,}자 이하여야 합니다")
    at = now()
    counts: dict[str, int] = {}
    for _, _, kind, label, _ in resolved:
        key = label or "MANAGER"
        counts[key] = counts.get(key, 0) + 1
    final = Final(episode_id=ep.id, base_label=base_label, finalized_by=user.id, finalized_at=at, source_counts=counts)
    db.add(final)
    db.flush()
    for s, text, kind, label, sub_id in resolved:
        db.add(FinalSegment(final_id=final.id, segment_id=s.id, text=text, source_type=kind,
                            source_label=label, source_submission_id=sub_id))
    set_episode_status(ep, "FINALIZED", at)
    add_event(db, work, "FINALIZED", episode=ep, actor=user, at=at, ep=ep.number)
    db.flush()
    if all(e.status == "FINALIZED" for e in db.scalars(select(Episode).where(Episode.work_id == work.id))):
        work.status, work.updated_at = "COMPLETED", at
        add_event(db, work, "WORK_COMPLETED", at=at)
    db.commit()
