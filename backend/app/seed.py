"""데모 시드. start = 계정만 (작품 없음), review = 지금 데모와 같은 '검수 단계' (A·C 승인, B 작성 중).

원본: src/data/demo-data.json. 데모 전용이라 DB를 통째로 지우고 다시 만든다.
"""

import random
import re
import uuid
from datetime import datetime, timedelta, timezone

from app.config import settings
from app.db import Base, SessionLocal, engine
from app.models import (Episode, GoldItem, GuidelineDraft, GuidelineVersion, ReviewDecision, Segment, TaskDraft,
                        TranslationRun, User, Work, WorkMember)
from app.security import password_hash
from app.services import add_event, build_submission, create_task, demo_data, task_items

# (이메일, 이름, 역할, 검수자 표시명). 검수자 이름은 local 모드(demo.json reviewerNames)와 같다
ACCOUNTS = [
    ("client@kitelabs.test", "의뢰자", "CLIENT", None),
    ("admin@kitelabs.test", "관리자", "ADMIN", None),
    ("manager@kitelabs.test", "담당자", "MANAGER", None),
    ("reviewer.a@kitelabs.test", "김하늘", "REVIEWER", "A"),
    ("reviewer.b@kitelabs.test", "이도윤", "REVIEWER", "B"),
    ("reviewer.c@kitelabs.test", "박서연", "REVIEWER", "C"),
]
KST = timezone(timedelta(hours=9))  # 한국은 일광절약시간이 없다 (Windows에는 tzdata가 없음)


def _kst(s: str) -> datetime:
    return datetime.strptime(s, "%Y-%m-%d %H:%M").replace(tzinfo=KST)


def reset(stage: str) -> None:
    if stage not in ("start", "review"):
        raise ValueError("stage는 start 또는 review")
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        h = password_hash.hash(settings.demo_password)  # 6개 모두 같은 비밀번호라 한 번만 해시
        users = {}
        for email, name, role, label in ACCOUNTS:
            users[label or role] = User(email=email, name=name, role=role, password_hash=h)
            db.add(users[label or role])
        db.flush()
        if stage == "review":
            _seed_review(db, users)
        db.commit()


def _seed_review(db, users: dict[str, User]) -> None:
    d = demo_data()
    events = d["events"]
    at = lambda type_, label=None: _kst(next(  # noqa: E731
        e["at"] for e in events if e["type"] == type_ and (label is None or f"검수자 {label}" in e["text"])))
    manager = users["MANAGER"]

    work = Work(client_id=users["CLIENT"].id, title=d["work"]["title"], genre=d["work"]["genre"], status="IN_PROGRESS",
                reviewer_count=3, created_at=at("WORK_CREATED"), updated_at=at("TRANSLATION_COMPLETED"))
    db.add(work)
    db.flush()
    members = {"MANAGER": WorkMember(work_id=work.id, user_id=manager.id, member_role="MANAGER", assigned_at=at("WORK_ASSIGNED"))}
    for label in "ABC":
        members[label] = WorkMember(work_id=work.id, user_id=users[label].id, member_role="REVIEWER",
                                    reviewer_label=label, assigned_at=at("WORK_ASSIGNED"))
    db.add_all(members.values())

    content = {"terms": [{"key": uuid.uuid4().hex, "source": t["source"], "target": t["target"], "meaning": "",
                          "forbidden": t["forbidden"], "note": ""} for t in d["glossary"]],
               "style_note": "", "personas": [], "localization_note": ""}
    gv = GuidelineVersion(work_id=work.id, version_no=int(str(d["guidelineVersion"]).lstrip("v")), content=content,
                          summary={"added": len(content["terms"]), "modified": 0, "deleted": 0},
                          confirmed_by=manager.id, confirmed_at=at("GUIDELINE_CONFIRMED"))
    db.add_all([gv, GuidelineDraft(work_id=work.id, content=content, updated_at=at("GUIDELINE_CONFIRMED"))])
    db.flush()

    done = at("TRANSLATION_COMPLETED")
    ep = Episode(work_id=work.id, number=d["work"]["episode"], title=d["work"].get("episodeTitle", ""), status="IN_REVIEW",
                 guideline_version_id=gv.id, baseline_status="DONE", status_changed_at=done, created_at=at("EPISODE_ADDED"))
    db.add(ep)
    db.flush()
    segments = [Segment(episode_id=ep.id, position=i + 1, source_text=s["text"]) for i, s in enumerate(d["segments"])]
    db.add_all(segments)
    for key, (kind, slot) in {"primaryA": ("PRIMARY", "A"), "primaryB": ("PRIMARY", "B"),
                              "baselineA": ("BASELINE", "A"), "baselineB": ("BASELINE", "B")}.items():
        db.add(TranslationRun(episode_id=ep.id, kind=kind, slot=slot, model_id=d["modelLabels"][slot],
                              guideline_version_id=gv.id if kind == "PRIMARY" else None, status="SUCCEEDED",
                              output=[{"position": i + 1, "text": x["text"]} for i, x in enumerate(d["translations"][key])],
                              error_type=None, created_at=done))
    golds = [GoldItem(work_id=work.id, source_text=g["source"], error_text_a=g["errorA"], error_text_b=g.get("errorB"),
                      reference_text=g["reference"], error_description=g["errorDescription"], error_type=g["errorType"],
                      demo_reviewer_text=g.get("demoReviewerText"), demo_verdict=g.get("demoVerdict")) for g in d["gold"]]
    db.add_all(golds)
    db.flush()

    texts = {s: [x["text"] for x in d["translations"][f"primary{s}"]] for s in "AB"}
    rng = random.Random()
    # 검수자 A·C: 제출·승인 완료 (Gold 없이, local 데모와 같음)
    for r in d["reviewers"]:
        label = r["label"]
        task = create_task(db, ep, members[label], segments, texts, [], rng, at=done)
        db.flush()
        by_id = {x["id"]: x for x in r["items"]}
        edits = [{"item_id": it.id, "choice": by_id[seg.position]["choice"], "text": by_id[seg.position]["text"]}
                 for it, seg in zip(task_items(db, task.id), segments)]
        sub = build_submission(db, task, ep, 1, edits[0]["choice"], edits, at("SUBMITTED", label))
        db.flush()
        db.add(ReviewDecision(submission_id=sub.id, decision="APPROVE", decided_by=manager.id, decided_at=at("APPROVED", label)))
        task.status, task.updated_at = "APPROVED", at("APPROVED", label)
        db.add(TaskDraft(task_id=task.id, content={"base_choice": sub.base_choice, "items": edits}, saved_at=sub.submitted_at))
    # 검수자 B: Gold 1개를 무작위 위치에 섞고, 번역안 B로 채운 임시 저장본 (작성 중)
    task_b = create_task(db, ep, members["B"], segments, texts, golds[:1], rng, at=done)
    db.flush()
    task_b.status = "DRAFTING"
    db.add(TaskDraft(task_id=task_b.id, saved_at=done, content={
        "base_choice": "B", "items": [{"item_id": it.id, "choice": "B", "text": it.text_b} for it in task_items(db, task_b.id)]}))

    for e in events:  # 이벤트 문구는 프론트 labels.ts가 만든다: 여기서는 코드와 숫자만
        label = m.group(1) if (m := re.search(r"검수자 ([A-Z])", e["text"])) else None
        payload = {"WORK_ASSIGNED": {"count": 3}, "GUIDELINE_CONFIRMED": {"version": gv.version_no},
                   "WORK_CREATED": {}}.get(e["type"], {"ep": ep.number})
        if label:
            payload["reviewer"] = label
        if e["type"] == "SUBMITTED":
            payload["round"] = 1
        add_event(db, work, e["type"], episode=ep if "ep" in payload else None, at=_kst(e["at"]), **payload)
