"""테이블 (tech-spec 6장). [A] = 추가 전용: ORM으로 UPDATE·DELETE 하면 예외 (BR-03)."""

import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, String, UniqueConstraint, event
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, now


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(200), unique=True)
    password_hash: Mapped[str]
    name: Mapped[str] = mapped_column(String(20))
    role: Mapped[str]  # CLIENT / MANAGER / REVIEWER / ADMIN
    created_at: Mapped[datetime] = mapped_column(default=now)


class Work(Base):
    __tablename__ = "works"
    id: Mapped[int] = mapped_column(primary_key=True)
    client_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    title: Mapped[str] = mapped_column(String(100))
    genre: Mapped[str]
    description: Mapped[str] = mapped_column(default="")
    materials: Mapped[str] = mapped_column(default="")
    status: Mapped[str] = mapped_column(default="UNASSIGNED")  # UNASSIGNED / SETUP / IN_PROGRESS / COMPLETED
    reviewer_count: Mapped[int | None]
    created_at: Mapped[datetime] = mapped_column(default=now)
    updated_at: Mapped[datetime] = mapped_column(default=now)


class WorkMember(Base):
    __tablename__ = "work_members"
    __table_args__ = (UniqueConstraint("work_id", "user_id"), UniqueConstraint("work_id", "reviewer_label"))
    id: Mapped[int] = mapped_column(primary_key=True)
    work_id: Mapped[int] = mapped_column(ForeignKey("works.id"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    member_role: Mapped[str]  # MANAGER / REVIEWER
    reviewer_label: Mapped[str | None]
    assigned_at: Mapped[datetime] = mapped_column(default=now)


class Episode(Base):
    __tablename__ = "episodes"
    __table_args__ = (UniqueConstraint("work_id", "number"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    work_id: Mapped[int] = mapped_column(ForeignKey("works.id"))
    number: Mapped[int]
    title: Mapped[str] = mapped_column(default="")
    status: Mapped[str] = mapped_column(default="PENDING")  # PENDING / TRANSLATING / FAILED / IN_REVIEW / APPROVED_ALL / FINALIZED
    guideline_version_id: Mapped[int | None] = mapped_column(ForeignKey("guideline_versions.id"))
    baseline_status: Mapped[str] = mapped_column(default="NONE")  # NONE / RUNNING / DONE / FAILED
    status_changed_at: Mapped[datetime] = mapped_column(default=now)
    created_at: Mapped[datetime] = mapped_column(default=now)


class Segment(Base):
    __tablename__ = "segments"
    __table_args__ = (UniqueConstraint("episode_id", "position"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    episode_id: Mapped[int] = mapped_column(ForeignKey("episodes.id"))
    position: Mapped[int]
    source_text: Mapped[str]


class GuidelineDraft(Base):
    __tablename__ = "guideline_drafts"
    work_id: Mapped[int] = mapped_column(ForeignKey("works.id"), primary_key=True)
    content: Mapped[dict]
    updated_at: Mapped[datetime] = mapped_column(default=now)


class GuidelineVersion(Base):  # [A]
    __tablename__ = "guideline_versions"
    __table_args__ = (UniqueConstraint("work_id", "version_no"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    work_id: Mapped[int] = mapped_column(ForeignKey("works.id"))
    version_no: Mapped[int]
    content: Mapped[dict]
    summary: Mapped[dict]
    confirmed_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    confirmed_at: Mapped[datetime] = mapped_column(default=now)


class TranslationRun(Base):  # [A]
    __tablename__ = "translation_runs"
    id: Mapped[int] = mapped_column(primary_key=True)
    episode_id: Mapped[int] = mapped_column(ForeignKey("episodes.id"))
    kind: Mapped[str]  # PRIMARY / BASELINE
    slot: Mapped[str]  # A / B
    model_id: Mapped[str]
    guideline_version_id: Mapped[int | None] = mapped_column(ForeignKey("guideline_versions.id"))
    status: Mapped[str]  # SUCCEEDED / FAILED
    output: Mapped[list | None]  # [{position, text}]
    error_type: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(default=now)


class GoldItem(Base):
    __tablename__ = "gold_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    work_id: Mapped[int] = mapped_column(ForeignKey("works.id"))
    source_text: Mapped[str]
    error_text_a: Mapped[str]
    error_text_b: Mapped[str | None]
    reference_text: Mapped[str]
    error_description: Mapped[str]
    error_type: Mapped[str]
    # shortcut: LLM 판정 대신 저장된 데모 판정 (demo-data.json). 실제 판정 모델 연동 시 제거
    demo_reviewer_text: Mapped[str | None]
    demo_verdict: Mapped[dict | None]
    is_active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(default=now)


class Task(Base):
    __tablename__ = "tasks"
    __table_args__ = (UniqueConstraint("episode_id", "reviewer_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    episode_id: Mapped[int] = mapped_column(ForeignKey("episodes.id"))
    reviewer_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    reviewer_label: Mapped[str]
    status: Mapped[str] = mapped_column(default="NOT_STARTED")  # NOT_STARTED / DRAFTING / SUBMITTED / APPROVED / REJECTED
    created_at: Mapped[datetime] = mapped_column(default=now)
    updated_at: Mapped[datetime] = mapped_column(default=now)


class TaskItem(Base):
    __tablename__ = "task_items"
    __table_args__ = (UniqueConstraint("task_id", "position"),)
    id: Mapped[str] = mapped_column(primary_key=True, default=lambda: uuid.uuid4().hex)
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id"))
    position: Mapped[int]
    kind: Mapped[str]  # SEGMENT / GOLD
    segment_id: Mapped[int | None] = mapped_column(ForeignKey("segments.id"))
    gold_item_id: Mapped[int | None] = mapped_column(ForeignKey("gold_items.id"))
    text_a: Mapped[str]
    text_b: Mapped[str]


class TaskDraft(Base):
    __tablename__ = "task_drafts"
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id"), primary_key=True)
    content: Mapped[dict]  # {base_choice, items: [{item_id, choice, text}]}
    saved_at: Mapped[datetime] = mapped_column(default=now)


class Submission(Base):  # [A]
    __tablename__ = "submissions"
    __table_args__ = (UniqueConstraint("task_id", "number"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id"))
    number: Mapped[int]
    guideline_version_id: Mapped[int | None] = mapped_column(ForeignKey("guideline_versions.id"))
    base_choice: Mapped[str]
    submitted_at: Mapped[datetime] = mapped_column(default=now)
    changed_count: Mapped[int]
    total_count: Mapped[int]
    term_violation_count: Mapped[int]
    choice_a_count: Mapped[int]
    choice_b_count: Mapped[int]


class SubmissionItem(Base):  # [A]
    __tablename__ = "submission_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    submission_id: Mapped[int] = mapped_column(ForeignKey("submissions.id"))
    task_item_id: Mapped[str] = mapped_column(ForeignKey("task_items.id"))
    choice: Mapped[str]
    ai_text: Mapped[str]
    submitted_text: Mapped[str]
    changed: Mapped[bool]


class ReviewDecision(Base):  # [A]
    __tablename__ = "review_decisions"
    id: Mapped[int] = mapped_column(primary_key=True)
    submission_id: Mapped[int] = mapped_column(ForeignKey("submissions.id"), unique=True)
    decision: Mapped[str]  # APPROVE / REJECT
    reason: Mapped[str | None]
    decided_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    decided_at: Mapped[datetime] = mapped_column(default=now)


class GoldJudgment(Base):  # [A]
    __tablename__ = "gold_judgments"
    __table_args__ = (UniqueConstraint("submission_id", "task_item_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    submission_id: Mapped[int] = mapped_column(ForeignKey("submissions.id"))
    task_item_id: Mapped[str] = mapped_column(ForeignKey("task_items.id"))
    gold_item_id: Mapped[int] = mapped_column(ForeignKey("gold_items.id"))
    method: Mapped[str]  # RULE / LLM
    verdict: Mapped[str]  # CORRECTED / NOT_CORRECTED / UNDETERMINED
    reasons: Mapped[list]
    created_at: Mapped[datetime] = mapped_column(default=now)


class GoldFinalVerdict(Base):  # [A] 판정별 가장 최근 행이 유효
    __tablename__ = "gold_final_verdicts"
    id: Mapped[int] = mapped_column(primary_key=True)
    judgment_id: Mapped[int] = mapped_column(ForeignKey("gold_judgments.id"))
    verdict: Mapped[str]
    decided_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    decided_at: Mapped[datetime] = mapped_column(default=now)


class Final(Base):  # [A]
    __tablename__ = "finals"
    id: Mapped[int] = mapped_column(primary_key=True)
    episode_id: Mapped[int] = mapped_column(ForeignKey("episodes.id"), unique=True)
    base_label: Mapped[str]
    finalized_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    finalized_at: Mapped[datetime] = mapped_column(default=now)
    source_counts: Mapped[dict]


class FinalSegment(Base):  # [A]
    __tablename__ = "final_segments"
    id: Mapped[int] = mapped_column(primary_key=True)
    final_id: Mapped[int] = mapped_column(ForeignKey("finals.id"))
    segment_id: Mapped[int] = mapped_column(ForeignKey("segments.id"))
    text: Mapped[str]
    source_type: Mapped[str]  # REVIEWER / MANAGER_EDIT
    source_submission_id: Mapped[int | None] = mapped_column(ForeignKey("submissions.id"))
    source_label: Mapped[str | None]


class Event(Base):  # [A] payload에 원문·번역·반려 사유 금지 (BR-25)
    __tablename__ = "events"
    id: Mapped[int] = mapped_column(primary_key=True)
    work_id: Mapped[int] = mapped_column(ForeignKey("works.id"))
    episode_id: Mapped[int | None] = mapped_column(ForeignKey("episodes.id"))
    type: Mapped[str]
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    payload: Mapped[dict] = mapped_column(default=dict)
    client_visible: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(default=now)


APPEND_ONLY = (GuidelineVersion, TranslationRun, Submission, SubmissionItem, ReviewDecision,
               GoldJudgment, GoldFinalVerdict, Final, FinalSegment, Event)


def _block(mapper, connection, target):
    raise RuntimeError(f"{type(target).__name__}는 추가만 할 수 있습니다")


for _m in APPEND_ONLY:
    event.listen(_m, "before_update", _block)
    event.listen(_m, "before_delete", _block)
