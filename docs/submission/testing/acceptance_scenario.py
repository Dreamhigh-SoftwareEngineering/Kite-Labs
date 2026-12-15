"""인수 시나리오 AT-01~AT-05. 실행 중인 서버(localhost:8000, DEMO_PASSWORD=demo-pass-1, ALLOW_DEMO_RESET=true)에 요청한다.
사용법: backend/.venv/bin/python docs/submission/testing/acceptance_scenario.py 결과.json src/data/demo-data.json
주의: 시작할 때 데모 데이터를 처음 상태로 초기화한다."""
import json, statistics, sys, time
import httpx
BASE, PW, OUT, DATA = "http://localhost:8000", "demo-pass-1", sys.argv[1], json.load(open(sys.argv[2], encoding="utf8"))
c = httpx.Client(base_url=BASE, timeout=30)
EMAIL = {"CLIENT": "client", "MANAGER": "manager", "ADMIN": "admin", "A": "reviewer.a", "B": "reviewer.b", "C": "reviewer.c"}
def auth(who):
    r = c.post("/api/auth/login", json={"email": EMAIL[who] + "@kitelabs.test", "password": PW}); r.raise_for_status()
    return {"Authorization": "Bearer " + r.json()["access_token"]}
results = []
def check(at, cid, desc, expected, actual, ok):
    results.append({"at": at, "id": cid, "desc": desc, "expected": expected, "actual": str(actual), "ok": bool(ok)})
    print(("PASS" if ok else "FAIL"), cid, desc, "|", actual)

cl = auth("CLIENT"); c.post("/api/demo/reset", json={"stage": "start"}, headers=cl)
cl, m = auth("CLIENT"), auth("MANAGER"); rv = {k: auth(k) for k in "ABC"}
# ── AT-01 ──
r = c.post("/api/auth/login", json={"email": "client@kitelabs.test", "password": "wrong-pass"})
check("AT-01", "TC-01", "틀린 비밀번호로 로그인", "401", r.status_code, r.status_code == 401)
r = c.get("/api/works"); check("AT-01", "TC-02", "토큰 없이 작품 목록 요청", "401", r.status_code, r.status_code == 401)
r = c.post("/api/works", json={"title": "", "genre": "판타지"}, headers=cl)
check("AT-01", "TC-03", "제목 없이 작품 등록", "400", r.status_code, r.status_code in (400, 422))
r = c.post("/api/works", json={"title": "등외 감정관", "genre": "판타지"}, headers=cl); wid = r.json()["id"]
w = c.get(f"/api/works/{wid}", headers=m).json()
labels = [x["label"] for x in w["reviewers"]]
check("AT-01", "TC-04", "작품 등록 시 담당자 1명·검수자 3명 자동 배정", "상태 SETUP, 검수자 A·B·C", f"{w['status']}, {labels}", r.status_code == 201 and w["status"] == "SETUP" and labels == ["A", "B", "C"])
source = "\n".join(s["text"] for s in DATA["segments"])
pv = c.post(f"/api/works/{wid}/episodes/preview", json={"source_text": source}, headers=cl).json()
check("AT-01", "TC-05", "1화 원문 분할 미리보기", "문장 40개", pv["count"], pv["count"] == 40)
r = c.post(f"/api/works/{wid}/episodes", json={"source_text": "첫 줄\n" + "가" * 501}, headers=cl)
check("AT-01", "TC-06", "한 줄 500자 초과 원문 등록 (EX-01)", "400, 2번째 줄 표시", f"{r.status_code}, {r.json()['error'].get('fields')}", r.status_code == 400 and r.json()["error"]["fields"]["lines"] == [2])
r = c.post(f"/api/works/{wid}/episodes", json={"source_text": "가" * 400 + "\n" + ("나" * 400 + "\n") * 25}, headers=cl)
check("AT-01", "TC-07", "화 원문 10,000자 초과 등록 (EX-01)", "400", r.status_code, r.status_code == 400)
r = c.post(f"/api/works/{wid}/episodes", json={"title": "되돌려 드립니다", "source_text": source}, headers=cl); ep = r.json()
check("AT-01", "TC-08", "1화 원문 등록", "201, 문장 40개", f"{r.status_code}, {ep.get('segment_count')}", r.status_code == 201 and ep["segment_count"] == 40)
r = c.post("/api/works", json={"title": "x", "genre": "판타지"}, headers=rv["B"])
check("AT-01", "TC-09", "검수자 계정으로 작품 등록", "403", r.status_code, r.status_code == 403)
# ── AT-02 ──
eid = ep["id"]
r = c.post(f"/api/episodes/{eid}/translation", headers=m)
check("AT-02", "TC-10", "기준 확정 전 번역 시작 (EX-02)", "409", r.status_code, r.status_code == 409)
terms = [{"source": t["source"], "target": t["target"], "forbidden": t["forbidden"]} for t in DATA["glossary"]]
STYLE = DATA["styleGuide"]
c.put(f"/api/works/{wid}/guideline/draft", json={"terms": terms, "style_note": STYLE["styleNote"], "personas": STYLE["personas"]}, headers=m)
r = c.post(f"/api/works/{wid}/guideline/versions", headers=m); st = c.get(f"/api/works/{wid}", headers=cl).json()["status"]
check("AT-02", "TC-11", f"용어집 {len(terms)}개 확정", "201, 기준 v1, 작품 IN_PROGRESS", f"{r.status_code}, v{r.json().get('version_no')}, {st}", r.status_code == 201 and r.json()["version_no"] == 1 and st == "IN_PROGRESS")
gc = c.get(f"/api/works/{wid}/guideline/versions/latest", headers=m).json()["content"]
check("AT-02", "TC-42", "문체 지침(문체·어조, 인물별 말투)이 확정 기준에 포함", "문체·어조 있음, 인물 3명", f"문체·어조 {len(gc['style_note'])}자, 인물 {len(gc['personas'])}명", bool(gc["style_note"]) and len(gc["personas"]) == 3)
r = c.put(f"/api/works/{wid}/guideline/draft", json={"terms": terms, "style_note": "가" * 1001}, headers=m)
check("AT-02", "TC-43", "문체·어조 1,000자 초과 저장", "400", r.status_code, r.status_code == 400)
t0 = time.time(); r = c.post(f"/api/episodes/{eid}/translation", headers=m); first = time.time() - t0
s1 = c.get(f"/api/episodes/{eid}/status", headers=m).json()
check("AT-02", "TC-12", "번역 시작 직후 상태 표시 (NFR-02)", "202, TRANSLATING", f"{r.status_code}, {s1.get('status')}, 응답 {first*1000:.0f}ms", r.status_code == 202 and s1.get("status") == "TRANSLATING")
r = c.post(f"/api/episodes/{eid}/translation", headers=m)
check("AT-02", "TC-13", "번역 중인 화에 번역 다시 시작 (EX-02)", "409", r.status_code, r.status_code == 409)
while time.time() - t0 < 120:
    if c.get(f"/api/episodes/{eid}/status", headers=m).json().get("status") != "TRANSLATING": break
    time.sleep(0.25)
took = time.time() - t0
tr = c.get(f"/api/episodes/{eid}/translation", headers=m).json()
tasks = c.get(f"/api/works/{wid}", headers=m).json()["episodes"][0]["tasks"]
check("AT-02", "TC-14", "번역 완료 (NFR-02: 120초 이내)", "IN_REVIEW, 검수 작업 3개", f"{tr['status']}, 작업 {len(tasks)}개, {took:.1f}초", tr["status"] == "IN_REVIEW" and len(tasks) == 3 and took < 120)
c.post(f"/api/episodes/{eid}/baseline", headers=m)
for _ in range(60):
    tr = c.get(f"/api/episodes/{eid}/translation", headers=m).json()
    if tr["baseline_status"] != "RUNNING": break
    time.sleep(0.25)
check("AT-02", "TC-15", "용어집 미적용 비교 번역", "DONE, 문장별 비교 번역 존재", f"{tr['baseline_status']}", tr["baseline_status"] == "DONE" and bool(tr["rows"][0].get("baseline_a")))
r = c.post("/api/works", json={"title": "캐시 없는 작품", "genre": "기타"}, headers=cl); w2 = r.json()["id"]
e2 = c.post(f"/api/works/{w2}/episodes", json={"source_text": "저장된 번역이 없는 문장입니다."}, headers=cl).json()["id"]
c.put(f"/api/works/{w2}/guideline/draft", json={"terms": terms[:1]}, headers=m); c.post(f"/api/works/{w2}/guideline/versions", headers=m)
c.post(f"/api/episodes/{e2}/translation", headers=m)
for _ in range(60):
    s2 = c.get(f"/api/episodes/{e2}/status", headers=m).json().get("status")
    if s2 != "TRANSLATING": break
    time.sleep(0.25)
tl = c.get(f"/api/works/{w2}/timeline", headers=cl).text
r = c.post(f"/api/episodes/{e2}/translation", headers=m)
check("AT-02", "TC-16", "저장 결과가 없는 원고 번역 (EX-03)", "FAILED, 의뢰자 진행 현황에 실패 미표시, 재시도 202", f"{s2}, 실패 표시 {'TRANSLATION_FAILED' in tl}, 재시도 {r.status_code}", s2 == "FAILED" and "TRANSLATION_FAILED" not in tl and r.status_code == 202)
# ── AT-03 ──
tid = {t["label"]: t["task_id"] for t in tasks}
tb = c.get(f"/api/tasks/{tid['B']}", headers=rv["B"]).json(); raw = json.dumps(tb, ensure_ascii=False)
hidden = not any(k in raw for k in ("Claude", "Gemini", "model", "gold", "Gold"))
check("AT-03", "TC-17", "검수자 응답에 모델명·검증 문장 여부 없음", "없음, 항목 41개", f"노출 없음 {hidden}, 항목 {len(tb['items'])}개", hidden and len(tb["items"]) == 41)
check("AT-03", "TC-44", "검수자 작업 응답에 확정된 문체 지침 표시", "문체·어조와 인물 3명", f"문체·어조 {len(tb['style_note'])}자, 인물 {[x['name'] for x in tb['personas']]}", tb["style_note"] == STYLE["styleNote"] and len(tb["personas"]) == 3)
r = c.get(f"/api/tasks/{tid['A']}", headers=rv["B"])
check("AT-03", "TC-18", "다른 검수자의 작업 열기 (EX-05)", "403", r.status_code, r.status_code == 403)
items = tb["items"]; mk = lambda its: {"base_choice": "B", "items": [{"item_id": i["id"], "choice": "B", "text": i["text_b"]} for i in its]}
ed = mk(items); ed["items"][2]["text"] = ed["items"][2]["text"] + " (edited)"
r = c.put(f"/api/tasks/{tid['B']}/draft", json=ed, headers=rv["B"]); back = c.get(f"/api/tasks/{tid['B']}", headers=rv["B"]).json()
check("AT-03", "TC-19", "임시 저장 후 다시 열기 (NFR-04)", "작성 중, 저장한 문장 복원", f"{back['status']}, 복원 {back['draft']['items'][2]['text'].endswith('(edited)')}", back["status"] == "DRAFTING" and back["draft"]["items"][2]["text"].endswith("(edited)"))
bad = json.loads(json.dumps(ed)); bad["items"][5]["text"] = "  "
r = c.post(f"/api/tasks/{tid['B']}/submissions", json=bad, headers=rv["B"])
check("AT-03", "TC-20", "빈 문장이 있는 검수본 제출", "400, 6번 문장 표시", f"{r.status_code}, {r.json()['error'].get('fields')}", r.status_code == 400 and r.json()["error"]["fields"]["items"] == [6])
bad2 = json.loads(json.dumps(ed)); bad2["items"] = bad2["items"][:-1]
r = c.post(f"/api/tasks/{tid['B']}/submissions", json=bad2, headers=rv["B"])
check("AT-03", "TC-21", "작업 항목이 맞지 않는 제출 (EX-04)", "400", r.status_code, r.status_code == 400)
r = c.post(f"/api/tasks/{tid['B']}/check", json=ed, headers=rv["B"])
check("AT-03", "TC-22", "편집 중 용어 검사 실행", "200", r.status_code, r.status_code == 200)
r = c.post(f"/api/tasks/{tid['B']}/submissions", json=ed, headers=rv["B"]); sub1 = r.json()
check("AT-03", "TC-23", "검수자 B 검수본 제출", "201", r.status_code, r.status_code == 201)
r = c.put(f"/api/tasks/{tid['B']}/draft", json=ed, headers=rv["B"])
check("AT-03", "TC-24", "제출한 작업 수정 (EX-02)", "409", r.status_code, r.status_code == 409)
rvw = c.get(f"/api/tasks/{tid['B']}/review", headers=m).json()
gold = [x for x in rvw["rows"] if x.get("gold")]; changed = sum(1 for x in rvw["rows"] if x.get("changed"))
j = gold[0]["gold"]["judgment"] if gold else {}
check("AT-03", "TC-25", "담당자 검토 화면: 변경 문장·검증 문장 판정", "변경 1문장, 검증 문장 1개 미교정(규칙)", f"변경 {changed}, 검증 {len(gold)}개 {j.get('verdict')}({j.get('method')})", changed == 1 and len(gold) == 1 and j.get("verdict") == "NOT_CORRECTED")
r = c.post(f"/api/gold-judgments/{j['id']}/final", json={"verdict": "NOT_CORRECTED"}, headers=m)
check("AT-03", "TC-26", "담당자 검증 문장 최종 판정 확정", "201", r.status_code, r.status_code == 201)
r = c.post(f"/api/submissions/{sub1['submission_id']}/decision", json={"decision": "REJECT", "reason": "짧음"}, headers=m)
check("AT-03", "TC-27", "반려 사유 5자 미만", "400", r.status_code, r.status_code == 400)
r = c.post(f"/api/submissions/{sub1['submission_id']}/decision", json={"decision": "REJECT", "reason": "3번 문장 어조를 다시 확인해 주세요"}, headers=m)
tb2 = c.get(f"/api/tasks/{tid['B']}", headers=rv["B"]).json(); tlc = c.get(f"/api/works/{wid}/timeline", headers=cl).text
check("AT-03", "TC-28", "반려: 검수자에게 사유 전달, 의뢰자에게 사유 비공개", "REJECTED, 사유 전달, 의뢰자 미노출", f"{tb2['status']}, 전달 {bool(tb2.get('rejection'))}, 의뢰자 노출 {'어조' in tlc}", r.status_code == 201 and tb2["status"] == "REJECTED" and tb2["rejection"]["reason"].startswith("3번") and "어조" not in tlc)
ed2 = {"base_choice": tb2["draft"]["base_choice"], "items": tb2["draft"]["items"]}; ed2["items"][2]["text"] = items[2]["text_b"] + " (revised)"
r = c.post(f"/api/tasks/{tid['B']}/submissions", json=ed2, headers=rv["B"]); sub2 = r.json()
num = [e.get("round") for e in c.get(f"/api/works/{wid}/timeline", headers=cl).json() if e["type"] == "SUBMITTED"]
check("AT-03", "TC-29", "반려 후 재제출, 이전 제출본 보존 (NFR-04)", "201, 제출 1·2회차 기록", f"{r.status_code}, 회차 {num}", r.status_code == 201 and num == [1, 2])
subs = {"B": sub2}
for k in "AC":
    its = c.get(f"/api/tasks/{tid[k]}", headers=rv[k]).json()["items"]
    subs[k] = c.post(f"/api/tasks/{tid[k]}/submissions", json=mk(its), headers=rv[k]).json()
r = c.post(f"/api/episodes/{eid}/final", json={"base_label": "B", "lines": []}, headers=m)
check("AT-03", "TC-30", "전원 승인 전 최종본 확정 (EX-02)", "409", r.status_code, r.status_code == 409)
codes = [c.post(f"/api/submissions/{subs[k]['submission_id']}/decision", json={"decision": "APPROVE"}, headers=m).status_code for k in "ABC"]
est = c.get(f"/api/works/{wid}", headers=m).json()["episodes"][0]["status"]
check("AT-03", "TC-31", "검수자 3명 모두 승인", "화 APPROVED_ALL", f"{codes}, {est}", codes == [201] * 3 and est == "APPROVED_ALL")
r = c.post(f"/api/submissions/{subs['A']['submission_id']}/decision", json={"decision": "REJECT", "reason": "다시 결정해 봅니다"}, headers=m)
check("AT-03", "TC-32", "승인된 제출본에 다시 결정", "409", r.status_code, r.status_code == 409)
# ── AT-04 ──
board = c.get(f"/api/episodes/{eid}/final/draft", headers=m).json(); dis = sum(1 for x in board["rows"] if x["disagree"])
check("AT-04", "TC-33", "3인 비교: 의견이 갈린 문장 표시", "불일치 1문장 (B가 수정한 3번)", f"불일치 {dis}문장", dis == 1 and board["rows"][2]["disagree"])
lines = [{"segment_id": x["segment_id"], "source": "REVIEWER", "label": "A"} for x in board["rows"]]
r = c.post(f"/api/episodes/{eid}/final", json={"base_label": "A", "lines": lines[:-1]}, headers=m)
check("AT-04", "TC-34", "문장이 빠진 최종본 확정", "400", r.status_code, r.status_code == 400)
lines[2] = {"segment_id": board["rows"][2]["segment_id"], "source": "REVIEWER", "label": "B"}
lines[1] = {"segment_id": board["rows"][1]["segment_id"], "source": "MANAGER_EDIT", "text": "Edited by manager."}
r = c.post(f"/api/episodes/{eid}/final", json={"base_label": "A", "lines": lines}, headers=m)
fin = c.get(f"/api/episodes/{eid}/final", headers=cl).json(); wst = c.get(f"/api/works/{wid}", headers=cl).json()["status"]
check("AT-04", "TC-35", "문장별 채택 후 최종본 확정", "201, 문장 40개(검수자 39·담당자 1), 작품 COMPLETED", f"{r.status_code}, {fin.get('summary')}, {wst}", r.status_code == 201 and fin["summary"] == {"total": 40, "reviewer": 39, "manager": 1} and wst == "COMPLETED")
check("AT-04", "TC-36", "의뢰자 최종본: 출처는 요약만, 검증 문장 없음", "항목 at·summary·lines, 문장 40개", f"{sorted(fin)}, {len(fin['lines'])}개", set(fin) == {"at", "summary", "lines"} and len(fin["lines"]) == 40)
r = c.post(f"/api/episodes/{eid}/final", json={"base_label": "A", "lines": lines}, headers=m)
check("AT-04", "TC-37", "확정한 화를 다시 확정", "409", r.status_code, r.status_code == 409)
cw = c.get(f"/api/works/{wid}", headers=cl).text; ctl = c.get(f"/api/works/{wid}/timeline", headers=cl).text
names = [n for n in ("김하늘", "이도윤", "박서연") if n in cw + ctl]
check("AT-04", "TC-38", "의뢰자 화면 응답에 검수자 실명 없음", "없음", names or "없음", not names)
codes = [c.get(f"/api/tasks/{tid['B']}", headers=cl).status_code, c.get(f"/api/tasks/{tid['B']}/review", headers=rv["B"]).status_code, c.get(f"/api/episodes/{eid}/final/draft", headers=cl).status_code, c.put(f"/api/works/{wid}/guideline/draft", json={"terms": []}, headers=cl).status_code]
check("AT-04", "TC-39", "권한 없는 역할의 작업·검토·최종본 초안·기준 접근 (EX-05, NFR-03)", "모두 403", codes, codes == [403] * 4)
types = [e["type"] for e in c.get(f"/api/works/{wid}/timeline", headers=cl).json()]
check("AT-04", "TC-40", "진행 현황에 전 과정 기록", "등록→배정→기준→번역→제출→승인→확정→완료", " → ".join(dict.fromkeys(types)), types[0] == "WORK_CREATED" and types[-2:] == ["FINALIZED", "WORK_COMPLETED"])
# ── AT-05: 응답 시간 ──
perf = {}
for name, path, h in (("작품 목록", "/api/works", cl), ("작품 상세", f"/api/works/{wid}", cl), ("진행 현황", f"/api/works/{wid}/timeline", cl), ("검수 작업", f"/api/tasks/{tid['B']}", rv["B"]), ("제출본 검토", f"/api/tasks/{tid['B']}/review", m), ("번역안 비교", f"/api/episodes/{eid}/translation", m), ("최종본", f"/api/episodes/{eid}/final", cl)):
    ts = []
    for _ in range(50):
        t = time.perf_counter(); c.get(path, headers=h); ts.append((time.perf_counter() - t) * 1000)
    ts.sort(); perf[name] = {"avg": round(statistics.mean(ts), 1), "p95": round(ts[47], 1), "max": round(ts[-1], 1)}
worst = max(v["p95"] for v in perf.values())
check("AT-05", "TC-41", "조회 응답 시간 (NFR-01: 2초 이내, 각 50회)", "95백분위 2,000ms 이하", f"가장 느린 조회 95백분위 {worst}ms", worst < 2000)
json.dump({"results": results, "perf": perf, "translation_sec": round(took, 1)}, open(OUT, "w", encoding="utf8"), ensure_ascii=False, indent=1)
print(sum(r["ok"] for r in results), "/", len(results), "passed"); print(perf)
