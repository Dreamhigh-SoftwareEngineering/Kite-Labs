"""3단계: start 시드 → 작품 등록(자동 배정) → 화 등록 → 기준 확정 → 번역 → 3명 제출·승인 → 확정 → 의뢰자 최종본."""

import pytest

from app.seed import reset
from app.services import demo_data


@pytest.fixture
def fresh(client):
    reset("start")
    return client


def _work(c, h) -> int:
    r = c.post("/api/works", json={"title": "등외 감정관", "genre": "판타지"}, headers=h)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_full_flow_from_start(fresh, auth):
    c, client_h, m = fresh, auth("CLIENT"), auth("MANAGER")
    assert c.get("/api/works", headers=client_h).json() == []
    wid = _work(c, client_h)
    work = c.get(f"/api/works/{wid}", headers=m).json()
    assert work["status"] == "SETUP" and [r["label"] for r in work["reviewers"]] == ["A", "B", "C"]
    assert [e["type"] for e in c.get(f"/api/works/{wid}/timeline", headers=client_h).json()] == ["WORK_CREATED", "WORK_ASSIGNED"]

    source = "\n".join(s["text"] for s in demo_data()["segments"])
    pv = c.post(f"/api/works/{wid}/episodes/preview", json={"source_text": source}, headers=client_h).json()
    assert pv["count"] == 40 and not any(x["too_long"] for x in pv["lines"])
    ep = c.post(f"/api/works/{wid}/episodes", json={"title": "되돌려 드립니다", "source_text": source}, headers=client_h).json()
    assert ep["number"] == 1 and ep["segment_count"] == 40

    # 기준 확정 전 번역 → 409
    assert c.post(f"/api/episodes/{ep['id']}/translation", headers=m).status_code == 409
    terms = [{"source": t["source"], "target": t["target"], "forbidden": t["forbidden"]} for t in demo_data()["glossary"]]
    assert c.put(f"/api/works/{wid}/guideline/draft", json={"terms": terms}, headers=m).status_code == 200
    r = c.post(f"/api/works/{wid}/guideline/versions", headers=m)
    assert r.status_code == 201 and r.json()["version_no"] == 1
    assert c.post(f"/api/works/{wid}/guideline/versions", headers=m).json()["error"]["message"] == "변경 사항이 없습니다"
    assert c.get(f"/api/works/{wid}", headers=client_h).json()["status"] == "IN_PROGRESS"

    assert c.post(f"/api/episodes/{ep['id']}/translation", headers=m).status_code == 202
    assert c.post(f"/api/episodes/{ep['id']}/baseline", headers=m).status_code == 202
    tr = c.get(f"/api/episodes/{ep['id']}/translation", headers=m).json()
    assert tr["status"] == "IN_REVIEW" and tr["baseline_status"] == "DONE" and tr["rows"][0]["baseline_a"]

    for label in "ABC":
        h = auth(label)
        task = next(t for t in c.get("/api/me/tasks", headers=h).json() if t["episode_id"] == ep["id"])
        items = c.get(f"/api/tasks/{task['task_id']}", headers=h).json()["items"]
        assert len(items) == 41  # 데모 작품: 번역 완료 시 Gold 2문항 등록, 검수자마다 1문항 출제
        if label == "B":
            gs02 = demo_data()["gold"][1]
            assert any(i["source"] == gs02["source"] for i in items)
        edits = {"base_choice": "B", "items": [{"item_id": i["id"], "choice": "B", "text": i["text_b"]} for i in items]}
        sub = c.post(f"/api/tasks/{task['task_id']}/submissions", json=edits, headers=h).json()
        review = c.get(f"/api/tasks/{task['task_id']}/review", headers=m).json()
        assert sum(1 for r in review["rows"] if r["gold"] and r["gold"]["judgment"]) == 1
        assert c.post(f"/api/submissions/{sub['submission_id']}/decision", json={"decision": "APPROVE"}, headers=m).status_code == 201
    board = c.get(f"/api/episodes/{ep['id']}/final/draft", headers=m).json()
    assert board["status"] == "APPROVED_ALL" and not any(r["disagree"] for r in board["rows"])
    lines = [{"segment_id": r["segment_id"], "source": "REVIEWER", "label": "B"} for r in board["rows"]]
    assert c.post(f"/api/episodes/{ep['id']}/final", json={"base_label": "B", "lines": lines}, headers=m).status_code == 201
    final = c.get(f"/api/episodes/{ep['id']}/final", headers=client_h).json()
    assert final["summary"] == {"total": 40, "reviewer": 40, "manager": 0}
    assert c.get(f"/api/works/{wid}", headers=client_h).json()["status"] == "COMPLETED"


def test_episode_validation_and_permissions(fresh, auth):
    c, client_h = fresh, auth("CLIENT")
    assert c.post("/api/works", json={"title": "x", "genre": "판타지"}, headers=auth("B")).status_code == 403
    wid = _work(c, client_h)
    long = "가" * 501
    r = c.post(f"/api/works/{wid}/episodes", json={"source_text": f"첫 줄\n{long}"}, headers=client_h)
    assert r.status_code == 400 and r.json()["error"]["fields"]["lines"] == [2]  # AC-02-5
    assert c.post(f"/api/works/{wid}/episodes", json={"source_text": "  \n "}, headers=client_h).json()["error"]["message"] == "원문을 입력해 주세요"
    assert c.post(f"/api/works/{wid}/episodes", json={"source_text": "x"}, headers=auth("MANAGER")).status_code == 403
    assert c.put(f"/api/works/{wid}/guideline/draft", json={"terms": []}, headers=client_h).status_code == 403
    m = auth("MANAGER")
    dup = [{"source": "등외", "target": "Ungraded"}, {"source": "등외", "target": "Unranked"}]
    c.put(f"/api/works/{wid}/guideline/draft", json={"terms": dup}, headers=m)
    assert c.post(f"/api/works/{wid}/guideline/versions", headers=m).json()["error"]["message"] == "이미 등록된 원문 용어입니다: 등외"
    bad = [{"source": "등외", "target": "Ungraded", "forbidden": ["ungraded"]}]
    c.put(f"/api/works/{wid}/guideline/draft", json={"terms": bad}, headers=m)
    assert "금지 표현 목록에 있습니다" in c.post(f"/api/works/{wid}/guideline/versions", headers=m).json()["error"]["message"]


def test_style_guide_saved_confirmed_and_shown_to_reviewer(fresh, auth):
    """문체 지침(문체·어조, 인물별 말투): 초안 저장 → 확정 → 검수자 작업과 확정 기준에 표시."""
    c, client_h, m = fresh, auth("CLIENT"), auth("MANAGER")
    r = c.post("/api/works", json={"title": "등외 감정관", "genre": "판타지", "description": "소개", "materials": "인물 소개"}, headers=client_h)
    wid = r.json()["id"]
    source = "\n".join(s["text"] for s in demo_data()["segments"])
    ep = c.post(f"/api/works/{wid}/episodes", json={"source_text": source}, headers=client_h).json()
    terms = [{"source": t["source"], "target": t["target"], "forbidden": t["forbidden"]} for t in demo_data()["glossary"]]
    style = demo_data()["styleGuide"]
    # 이름 없는 인물 줄은 확정할 수 없다. 이름·말투가 모두 빈 줄은 저장할 때 버린다
    body = {"terms": terms, "style_note": "  " + style["styleNote"], "personas": style["personas"] + [{"name": "", "voice": "말투만"}, {"name": " ", "voice": ""}]}
    assert c.put(f"/api/works/{wid}/guideline/draft", json=body, headers=m).status_code == 200
    draft = c.get(f"/api/works/{wid}/guideline/draft", headers=m).json()
    assert len(draft["content"]["personas"]) == 4 and draft["work"] == {"description": "소개", "materials": "인물 소개"}
    r = c.post(f"/api/works/{wid}/guideline/versions", headers=m)
    assert r.status_code == 400 and r.json()["error"]["fields"]["personas"] == [4]
    body["personas"] = style["personas"]
    c.put(f"/api/works/{wid}/guideline/draft", json=body, headers=m)
    r = c.post(f"/api/works/{wid}/guideline/versions", headers=m)
    assert r.status_code == 201 and r.json()["summary"]["style_changed"] is True
    # 용어가 같아도 문체 지침만 바뀌면 새 버전이 된다. 문체 항목을 보내지 않으면 기존 값을 유지한다
    keyed = c.get(f"/api/works/{wid}/guideline/draft", headers=m).json()["content"]["terms"]
    c.put(f"/api/works/{wid}/guideline/draft", json={"terms": keyed}, headers=m)
    assert c.post(f"/api/works/{wid}/guideline/versions", headers=m).json()["error"]["message"] == "변경 사항이 없습니다"
    c.put(f"/api/works/{wid}/guideline/draft", json={"terms": keyed, "style_note": "새 문체 지침"}, headers=m)
    assert c.post(f"/api/works/{wid}/guideline/versions", headers=m).json()["version_no"] == 2
    assert c.put(f"/api/works/{wid}/guideline/draft", json={"terms": keyed, "style_note": "가" * 1001}, headers=m).status_code == 400
    assert c.put(f"/api/works/{wid}/guideline/draft", json={"terms": keyed, "style_note": "x"}, headers=client_h).status_code == 403

    assert c.post(f"/api/episodes/{ep['id']}/translation", headers=m).status_code == 202
    h = auth("B")
    task = next(t for t in c.get("/api/me/tasks", headers=h).json() if t["episode_id"] == ep["id"])
    got = c.get(f"/api/tasks/{task['task_id']}", headers=h).json()
    assert got["style_note"] == "새 문체 지침" and [x["name"] for x in got["personas"]] == ["강서하", "박춘복 반장", "도미란"]
    latest = c.get(f"/api/works/{wid}/guideline/versions/latest", headers=h).json()["content"]
    assert latest["style_note"] == "새 문체 지침"
