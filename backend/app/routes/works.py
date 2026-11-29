from fastapi import APIRouter
from sqlalchemy import select

from app.errors import not_found
from app.models import Episode, Event, Final, GuidelineVersion, Segment, Task, User, Work, WorkMember
from app.security import DB, CurrentUser
from app.services import check_work, demo_data, get_or_404

router = APIRouter(prefix="/api", tags=["작품"])


def _visible_works(db, user: User) -> list[Work]:
    q = select(Work).order_by(Work.id)
    if user.role == "CLIENT":
        q = q.where(Work.client_id == user.id)
    elif user.role in ("MANAGER", "REVIEWER"):
        q = q.join(WorkMember, WorkMember.work_id == Work.id).where(WorkMember.user_id == user.id)
    return list(db.scalars(q))


def episode_rows(db, ep: Episode, *, with_names: bool) -> dict:
    tasks = list(db.scalars(select(Task).where(Task.episode_id == ep.id).order_by(Task.reviewer_label)))
    return {
        "id": ep.id, "number": ep.number, "title": ep.title, "status": ep.status, "status_changed_at": ep.status_changed_at,
        "segment_count": len(db.scalars(select(Segment.id).where(Segment.episode_id == ep.id)).all()),
        "approved": sum(t.status == "APPROVED" for t in tasks),
        "finalized": db.scalar(select(Final.id).where(Final.episode_id == ep.id)) is not None,
        "tasks": [{"label": t.reviewer_label, "status": t.status, "updated_at": t.updated_at,
                   **({"task_id": t.id, "name": db.get(User, t.reviewer_id).name} if with_names else {})} for t in tasks],
    }


@router.get("/works")
def list_works(user: CurrentUser, db: DB):
    out = []
    for w in _visible_works(db, user):
        eps = list(db.scalars(select(Episode).where(Episode.work_id == w.id)))
        row = {"id": w.id, "title": w.title, "genre": w.genre, "status": w.status, "updated_at": w.updated_at,
               "episode_count": len(eps), "finalized_count": sum(e.status == "FINALIZED" for e in eps)}
        if user.role == "MANAGER":  # 담당자 홈 (SCR-11)
            ep_ids = [e.id for e in eps]
            row["pending_reviews"] = len(db.scalars(select(Task.id).where(Task.episode_id.in_(ep_ids), Task.status == "SUBMITTED")).all())
            row["approved_episodes"] = sum(e.status in ("APPROVED_ALL", "FINALIZED") for e in eps)
        out.append(row)
    return out


@router.get("/works/{work_id}")
def get_work(work_id: int, user: CurrentUser, db: DB):
    """역할별 응답: 검수자 실명·작업 ID·모델명은 담당자·관리자에게만 (fs.md 2-3, BR-07)."""
    work = get_or_404(db, Work, work_id)
    check_work(db, user, work, client=True, manager=True, reviewer=True, admin=True)
    staff = user.role in ("MANAGER", "ADMIN")
    members = list(db.scalars(select(WorkMember).where(WorkMember.work_id == work.id)))
    eps = db.scalars(select(Episode).where(Episode.work_id == work.id).order_by(Episode.number))
    gv = db.scalar(select(GuidelineVersion.version_no).where(GuidelineVersion.work_id == work.id)
                   .order_by(GuidelineVersion.version_no.desc()).limit(1))
    return {
        "id": work.id, "title": work.title, "genre": work.genre, "description": work.description, "status": work.status,
        "updated_at": work.updated_at, "reviewer_count": work.reviewer_count, "assigned": bool(members),
        "latest_guideline_version": gv,
        **({"model_labels": demo_data()["modelLabels"]} if staff else {}),
        "reviewers": [{"label": m.reviewer_label, **({"name": db.get(User, m.user_id).name} if staff else {})}
                      for m in sorted(members, key=lambda m: m.reviewer_label or "") if m.member_role == "REVIEWER"],
        "episodes": [episode_rows(db, e, with_names=staff) for e in eps],
    }


@router.get("/works/{work_id}/timeline")
def timeline(work_id: int, user: CurrentUser, db: DB):
    work = get_or_404(db, Work, work_id)
    check_work(db, user, work, client=True, manager=True, admin=True)
    q = select(Event).where(Event.work_id == work.id).order_by(Event.created_at, Event.id)
    if user.role == "CLIENT":
        q = q.where(Event.client_visible)
    return [{"type": e.type, "at": e.created_at, **e.payload} for e in db.scalars(q)]


@router.get("/works/{work_id}/guideline/versions/{no}")
def guideline_version(work_id: int, no: str, user: CurrentUser, db: DB):
    """확정 기준 열람 (C 본인·M·R 배정·AD). no = 'latest' 또는 버전 번호."""
    work = get_or_404(db, Work, work_id)
    check_work(db, user, work, client=True, manager=True, reviewer=True, admin=True)
    q = select(GuidelineVersion).where(GuidelineVersion.work_id == work.id)
    if no == "latest":
        q = q.order_by(GuidelineVersion.version_no.desc()).limit(1)
    elif no.isdigit():
        q = q.where(GuidelineVersion.version_no == int(no))
    else:
        raise not_found()
    gv = db.scalar(q)
    if not gv:
        raise not_found()
    return {"version_no": gv.version_no, "content": gv.content, "confirmed_at": gv.confirmed_at}

