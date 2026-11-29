from sqlalchemy import select

from app.db import SessionLocal
from app.models import Episode, Segment
from app.services import demo_data


def _task_id(client, auth, label: str) -> int:
    work = client.get("/api/works", headers=auth("MANAGER")).json()[0]
    ep = client.get(f"/api/works/{work['id']}", headers=auth("MANAGER")).json()["episodes"][0]
    return next(t["task_id"] for t in ep["tasks"] if t["label"] == label)


def _edits(task: dict) -> dict:
    d = task["draft"]
    return {"base_choice": d["base_choice"], "items": d["items"]}


def _submit_b(client, auth) -> tuple[int, dict]:
    tid = _task_id(client, auth, "B")
    h = auth("B")
    r = client.post(f"/api/tasks/{tid}/submissions", json=_edits(client.get(f"/api/tasks/{tid}", headers=h).json()), headers=h)
    assert r.status_code == 201, r.text
    return tid, r.json()


# ── 인증 (F-01) ──
def test_login_wrong_password_401(client):
    r = client.post("/api/auth/login", json={"email": "manager@kitelabs.test", "password": "wrong-pass-1"})
    assert r.status_code == 401
    assert r.json() == {"error": {"code": "AUTH_FAILED", "message": "이메일 또는 비밀번호가 올바르지 않습니다"}}


def test_no_token_401(client):
    r = client.get("/api/works")
    assert r.status_code == 401 and r.json()["error"]["code"] == "AUTH_REQUIRED"


# ── 권한 (srs.md 3장) ──
def test_forbidden_roles_403(client, auth):
    tid = _task_id(client, auth, "B")
    assert client.get(f"/api/tasks/{tid}", headers=auth("A")).status_code == 403  # 다른 검수자의 작업
    assert client.get(f"/api/tasks/{tid}", headers=auth("CLIENT")).status_code == 403
    assert client.get(f"/api/tasks/{tid}/review", headers=auth("B")).status_code == 403  # 검수자가 검토 화면
    _, sub = _submit_b(client, auth)
    r = client.post(f"/api/submissions/{sub['submission_id']}/decision", json={"decision": "APPROVE"}, headers=auth("B"))
    assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN"
    # 검수자·의뢰자는 번역 결과(모델명 포함) 조회 불가
    work = client.get("/api/works", headers=auth("MANAGER")).json()[0]
    ep = client.get(f"/api/works/{work['id']}", headers=auth("MANAGER")).json()["episodes"][0]
    assert client.get(f"/api/episodes/{ep['id']}/translation", headers=auth("B")).status_code == 403
    assert client.get(f"/api/episodes/{ep['id']}/translation", headers=auth("CLIENT")).status_code == 403


def test_reviewer_response_hides_model_and_gold(client, auth):
    tid = _task_id(client, auth, "B")
    body = client.get(f"/api/tasks/{tid}", headers=auth("B")).text
    labels = demo_data()["modelLabels"]
    assert labels["A"] not in body and labels["B"] not in body
    assert "gold" not in body.lower() and "segment_id" not in body
    items = client.get(f"/api/tasks/{tid}", headers=auth("B")).json()["items"]
    assert [i["no"] for i in items] == list(range(1, len(items) + 1))  # AC-07-6
    assert len(items) == 41  # 문장 40 + 검증 문장 1


def test_reviewer_work_view_hides_names_and_models(client, auth):
    work = client.get("/api/works", headers=auth("B")).json()[0]
    body = client.get(f"/api/works/{work['id']}", headers=auth("B")).text
    labels = demo_data()["modelLabels"]
    assert "김하늘" not in body and "task_id" not in body and labels["A"] not in body


def test_client_view_hides_names(client, auth):
    work = client.get("/api/works", headers=auth("CLIENT")).json()[0]
    body = client.get(f"/api/works/{work['id']}", headers=auth("CLIENT")).text
    assert "김하늘" not in body and "이도윤" not in body and "task_id" not in body


# ── 상태 전이 ──
def test_edit_after_submit_409(client, auth):
    tid, _ = _submit_b(client, auth)
    h = auth("B")
    edits = _edits(client.get(f"/api/tasks/{tid}", headers=h).json())
    for r in (client.put(f"/api/tasks/{tid}/draft", json=edits, headers=h),
              client.post(f"/api/tasks/{tid}/submissions", json=edits, headers=h)):
        assert r.status_code == 409
        assert r.json()["error"] == {"code": "STATE_CONFLICT", "message": "제출한 작업은 수정할 수 없습니다"}


def test_three_approvals_make_episode_approved_all(client, auth):
    tid, sub = _submit_b(client, auth)
    m = auth("MANAGER")
    r = client.post(f"/api/submissions/{sub['submission_id']}/decision", json={"decision": "APPROVE"}, headers=m)
    assert r.status_code == 201
    review = client.get(f"/api/tasks/{tid}/review", headers=m).json()
    assert review["status"] == "APPROVED"
    work = client.get("/api/works", headers=m).json()[0]
    ep = client.get(f"/api/works/{work['id']}", headers=m).json()["episodes"][0]
    assert ep["status"] == "APPROVED_ALL"
    types = [e["type"] for e in client.get(f"/api/works/{work['id']}/timeline", headers=m).json()]
    assert types[-2:] == ["APPROVED", "EPISODE_APPROVED_ALL"]
    # 이미 결정한 제출본에 다시 결정 → 409
    again = client.post(f"/api/submissions/{sub['submission_id']}/decision", json={"decision": "APPROVE"}, headers=m)
    assert again.status_code == 409


def test_reject_needs_reason_and_reviewer_sees_it(client, auth):
    tid, sub = _submit_b(client, auth)
    m = auth("MANAGER")
    short = client.post(f"/api/submissions/{sub['submission_id']}/decision", json={"decision": "REJECT", "reason": "짧음"}, headers=m)
    assert short.status_code == 400
    client.post(f"/api/submissions/{sub['submission_id']}/decision", json={"decision": "REJECT", "reason": "3번 문장 어조 확인"}, headers=m)
    task = client.get(f"/api/tasks/{tid}", headers=auth("B")).json()
    assert task["status"] == "REJECTED" and task["rejection"]["reason"] == "3번 문장 어조 확인"
    work = client.get("/api/works", headers=auth("CLIENT")).json()[0]
    assert "어조" not in client.get(f"/api/works/{work['id']}/timeline", headers=auth("CLIENT")).text  # BR-25


def test_finalize_and_client_sees_summary_only(client, auth):
    _, sub = _submit_b(client, auth)
    m = auth("MANAGER")
    client.post(f"/api/submissions/{sub['submission_id']}/decision", json={"decision": "APPROVE"}, headers=m)
    work = client.get("/api/works", headers=m).json()[0]
    ep_id = client.get(f"/api/works/{work['id']}", headers=m).json()["episodes"][0]["id"]
    board = client.get(f"/api/episodes/{ep_id}/final/draft", headers=m).json()
    assert sum(r["disagree"] for r in board["rows"]) <= 10
    lines = [{"segment_id": r["segment_id"], "source": "REVIEWER", "label": "A"} for r in board["rows"]]
    lines[1] = {"segment_id": board["rows"][1]["segment_id"], "source": "MANAGER_EDIT", "text": "Edited by manager."}
    r = client.post(f"/api/episodes/{ep_id}/final", json={"base_label": "A", "lines": lines}, headers=m)
    assert r.status_code == 201, r.text
    final = client.get(f"/api/episodes/{ep_id}/final", headers=auth("CLIENT")).json()
    assert final["summary"] == {"total": 40, "reviewer": 39, "manager": 1}
    assert set(final) == {"at", "summary", "lines"} and final["lines"][1] == "Edited by manager."  # AC-09-6
    assert client.get(f"/api/works/{work['id']}", headers=m).json()["status"] == "COMPLETED"
    assert client.post(f"/api/episodes/{ep_id}/final", json={"base_label": "A", "lines": lines}, headers=m).status_code == 409


def test_gold_judgment_rule_and_manager_final(client, auth):
    tid, _ = _submit_b(client, auth)  # B 초안 그대로 = 오류 삽입 번역 B → 규칙 '미교정' (AC-10-7)
    m = auth("MANAGER")
    gold_row = next(r for r in client.get(f"/api/tasks/{tid}/review", headers=m).json()["rows"] if r["gold"])
    j = gold_row["gold"]["judgment"]
    assert (j["method"], j["verdict"]) == ("RULE", "NOT_CORRECTED")
    assert client.post(f"/api/gold-judgments/{j['id']}/final", json={"verdict": "NOT_CORRECTED"}, headers=m).status_code == 201
    review = client.get(f"/api/tasks/{tid}/review", headers=m).json()
    assert review["gold_pending"] == 0


# ── AI 번역 (데모 캐시) ──
def _new_episode(texts: list[str]) -> int:
    with SessionLocal() as db:
        ep1 = db.scalar(select(Episode))
        ep = Episode(work_id=ep1.work_id, number=2, status="PENDING")
        db.add(ep)
        db.flush()
        db.add_all(Segment(episode_id=ep.id, position=i + 1, source_text=t) for i, t in enumerate(texts))
        db.commit()
        return ep.id


def test_translation_uses_demo_cache(client, auth):
    ep_id = _new_episode([s["text"] for s in demo_data()["segments"]])
    m = auth("MANAGER")
    assert client.post(f"/api/episodes/{ep_id}/translation", headers=m).status_code == 202
    assert client.get(f"/api/episodes/{ep_id}/status", headers=m).json()["status"] == "IN_REVIEW"
    assert len(client.get(f"/api/episodes/{ep_id}/review-board", headers=m).json()) == 3
    assert client.post(f"/api/episodes/{ep_id}/translation", headers=m).status_code == 409


def test_translation_cache_miss_fails(client, auth):
    ep_id = _new_episode(["데모 캐시에 없는 원문입니다."])
    m = auth("MANAGER")
    client.post(f"/api/episodes/{ep_id}/translation", headers=m)
    assert client.get(f"/api/episodes/{ep_id}/status", headers=m).json()["status"] == "FAILED"
    runs = client.get(f"/api/episodes/{ep_id}/translation", headers=m).json()["runs"]
    assert {r["error_type"] for r in runs} == {"CACHE_MISS"}
