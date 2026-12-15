// 데이터 접근은 이 파일로만 한다. 나중에 함수 본문을 서버 호출로 바꾼다.
import { useMemo } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import demo from '@/data/demo.json'
import { checkSentence, type Term, type Violation } from '@/lib/termCheck'
import { normalize } from '@/lib/diff'
import { judgeGold, randomSlot, type GoldItem, type GoldJudgement, type GoldVerdict } from '@/lib/gold'
import { GOLD_METHOD, GOLD_VERDICT, type DemoEvent, type EpisodeStatus, type TaskStatus, type WorkStatus } from '@/labels'

export type Label = 'A' | 'B' | 'C'
export interface Persona { name: string; voice: string }
export interface StyleGuide { style_note: string; personas: Persona[] }
export type Choice = 'A' | 'B'
export const LABELS: Label[] = ['A', 'B', 'C']

const glossary: Term[] = demo.glossary
const goldList: GoldItem[] = demo.gold
const segText = (list: { id: number; text: string }[], id: number) => list.find((x) => x.id === id)!.text
const segSource = (id: number) => segText(demo.segments, id)

// ── 저장 형태 (서버 테이블에 해당) ──
interface TaskItem { key: string; segId: number | null; goldId: string | null }
interface SubItem { key: string; choice: Choice; aiText: string; text: string; changed: boolean }
interface GoldRecord { key: string; goldId: string; auto: GoldJudgement; final: GoldVerdict | null }
interface Submission {
  no: number; at: string; items: SubItem[]; changed: number; violations: number
  choiceA: number; choiceB: number; gold: GoldRecord[]
}
interface Decision { no: number; at: string; result: 'APPROVED' | 'REJECTED'; reason?: string }
interface Draft { base: Choice; items: { choice: Choice; text: string }[]; savedAt: string }
interface Task {
  label: Label; status: TaskStatus; updatedAt: string; items: TaskItem[]
  draft: Draft | null; submissions: Submission[]; decisions: Decision[]
}
export type FinalSource = Label | 'MANAGER'
export interface FinalLine { segId: number; text: string; source: FinalSource; subNo?: number }
interface FinalDoc { at: string; base: Label; lines: FinalLine[] }
interface DemoState {
  episodeStatus: EpisodeStatus; episodeUpdatedAt: string
  tasks: Record<Label, Task>; events: DemoEvent[]; final: FinalDoc | null
}

const rid = () => Math.random().toString(36).slice(2, 10)
const now = () => new Date().toISOString()
const aiOf = (item: TaskItem, c: Choice) => {
  if (item.goldId) {
    const g = goldList.find((x) => x.id === item.goldId)!
    return c === 'A' ? g.errorA : g.errorB
  }
  return segText(c === 'A' ? demo.translations.primaryA : demo.translations.primaryB, item.segId!)
}
const sourceOf = (item: TaskItem) => (item.goldId ? goldList.find((x) => x.id === item.goldId)!.source : segSource(item.segId!))

function initialState(): DemoState {
  const events = demo.events as DemoEvent[]
  const segItems = (): TaskItem[] => demo.segments.map((s) => ({ key: rid(), segId: s.id, goldId: null }))
  const tasks = {} as Record<Label, Task>
  for (const r of demo.reviewers) {
    const label = r.label as Label
    const items = segItems()
    const subAt = events.find((e) => e.type === 'SUBMITTED' && e.reviewer === label)!.at
    const decAt = events.find((e) => e.type === 'APPROVED' && e.reviewer === label)!.at
    const sub = buildSubmission(1, subAt, items, r.items.map((x) => ({ choice: x.choice as Choice, text: x.text })))
    tasks[label] = { label, status: 'APPROVED', updatedAt: decAt, items, draft: null, submissions: [sub], decisions: [{ no: 1, at: decAt, result: 'APPROVED' }] }
  }
  // 검수자 B: Gold 1개를 무작위 위치에 섞는다 (A 자리 errorA, B 자리 errorB)
  const bItems = segItems()
  if (goldList.length) bItems.splice(randomSlot(bItems.length), 0, { key: rid(), segId: null, goldId: goldList[0].id })
  const startAt = events.find((e) => e.type === 'TRANSLATION_COMPLETED')!.at
  // fs.md 7장: 검수자 B는 작성 중. A·C 제출본과 같은 바탕(번역안 B)으로 시작해야 SCR-10 불일치가 10개 이하로 나온다
  tasks.B = {
    label: 'B', status: 'DRAFTING', updatedAt: startAt, items: bItems, submissions: [], decisions: [],
    draft: { base: 'B', items: bItems.map((it) => ({ choice: 'B', text: aiOf(it, 'B') })), savedAt: startAt },
  }
  return { episodeStatus: 'IN_REVIEW', episodeUpdatedAt: startAt, tasks, events, final: null }
}

function buildSubmission(no: number, at: string, items: TaskItem[], edits: { choice: Choice; text: string }[]): Submission {
  const subItems = items.map((it, i) => {
    const aiText = aiOf(it, edits[i].choice)
    return { key: it.key, choice: edits[i].choice, aiText, text: edits[i].text, changed: normalize(aiText) !== normalize(edits[i].text) }
  })
  const gold = items.flatMap((it, i) => {
    if (!it.goldId) return []
    const g = goldList.find((x) => x.id === it.goldId)!
    return [{ key: it.key, goldId: g.id, auto: judgeGold(g, edits[i].text), final: null }]
  })
  return {
    no, at, items: subItems, gold,
    changed: subItems.filter((x) => x.changed).length,
    violations: items.reduce((n, it, i) => n + checkSentence(sourceOf(it), edits[i].text, glossary).length, 0),
    choiceA: edits.filter((e) => e.choice === 'A').length,
    choiceB: edits.filter((e) => e.choice === 'B').length,
  }
}

const useStore = create<DemoState>()(persist(() => initialState(), { name: 'kite-demo' }))
// 역할별로 탭을 따로 열어도 같은 상태를 보도록, 다른 탭이 저장하면 다시 읽는다 (안 하면 오래된 탭이 덮어써 제출본이 사라짐)
window.addEventListener('storage', (e) => { if (e.key === 'kite-demo') void useStore.persist.rehydrate() })

function update(fn: (s: DemoState) => DemoState) {
  useStore.setState(fn(structuredClone(useStore.getState())), true)
}
const fail = (msg: string): never => { throw new Error(msg) }
const useState$ = () => useStore((s) => s)

// ── 공용 정보 ──
const localWorkInfo = {
  title: demo.work.title, genre: demo.work.genre, episodeNo: demo.episode.no,
  guidelineVersion: demo.guidelineVersion, segmentCount: demo.segments.length,
}
const localGetGlossary = () => glossary
const localGetStyleGuide = (): StyleGuide => ({ style_note: demo.styleGuide.styleNote, personas: demo.styleGuide.personas })

function localResetDemo() {
  localStorage.removeItem('kite-demo')
  useStore.setState(initialState(), true)
}

// ── 검수자 (SCR-08): 모델명·Gold 여부·원문 문장 ID 없음 ──
export interface ReviewerItem { key: string; no: number; source: string; aiA: string; aiB: string }
function useLocalReviewerTask(label: Label) {
  const s = useState$()
  return useMemo(() => {
    const t = s.tasks[label]
    const lastDec = t.decisions.at(-1) ?? null
    const sub = t.submissions.at(-1)
    return {
      status: t.status,
      items: t.items.map((it, i): ReviewerItem => ({ key: it.key, no: i + 1, source: sourceOf(it), aiA: aiOf(it, 'A'), aiB: aiOf(it, 'B') })),
      // 편집 시작 내용: 임시 저장본, 없으면 직전 제출본
      start: t.draft ?? (sub && { base: sub.items[0].choice, items: sub.items.map((x) => ({ choice: x.choice, text: x.text })) }),
      savedAt: t.draft?.savedAt ?? null,
      rejection: t.status === 'REJECTED' && lastDec?.result === 'REJECTED' ? { at: lastDec.at, reason: lastDec.reason! } : null,
      approvedAt: t.status === 'APPROVED' ? lastDec?.at ?? null : null,
    }
  }, [s, label])
}

function localSaveDraft(label: Label, base: Choice, items: { choice: Choice; text: string }[]) {
  update((s) => {
    const t = s.tasks[label]
    if (t.status === 'SUBMITTED' || t.status === 'APPROVED') fail('제출한 작업은 수정할 수 없습니다')
    t.draft = { base, items, savedAt: now() }
    t.status = 'DRAFTING'
    t.updatedAt = t.draft.savedAt
    return s
  })
}

function localSubmitTask(label: Label, base: Choice, items: { choice: Choice; text: string }[]) {
  update((s) => {
    const t = s.tasks[label]
    if (t.status === 'SUBMITTED' || t.status === 'APPROVED') fail('제출한 작업은 수정할 수 없습니다')
    const empty = items.flatMap((x, i) => (x.text.trim() ? [] : [i + 1]))
    if (empty.length) fail(`비어 있는 문장이 있습니다: ${empty.join(', ')}번`)
    const long = items.findIndex((x) => x.text.length > 2000)
    if (long >= 0) fail(`문장은 2,000자 이하여야 합니다: ${long + 1}번`)
    const at = now()
    const sub = buildSubmission(t.submissions.length + 1, at, t.items, items)
    t.submissions.push(sub)
    t.draft = { base, items, savedAt: at } // 반려 후 다시 편집할 때 직전 제출본으로 시작
    t.status = 'SUBMITTED'
    t.updatedAt = at
    s.events.push({ type: 'SUBMITTED', at, ep: localWorkInfo.episodeNo, reviewer: label, round: sub.no })
    return s
  })
}

// ── 담당자 (SCR-09) ──
const localReviewerName = (l: Label) => demo.reviewerNames[l]
const localModelLabel = (c: Choice) => demo.modelLabels[c]

function useLocalReviewerStatuses() {
  const s = useState$()
  return useMemo(() => LABELS.map((l) => ({ label: l, name: localReviewerName(l), status: s.tasks[l].status })), [s])
}

function useLocalManagerReview(label: Label) {
  const s = useState$()
  return useMemo(() => {
    const t = s.tasks[label]
    const sub = t.submissions.at(-1) ?? null
    const rows = sub ? t.items.map((it, i) => {
      const si = sub.items[i]
      const g = it.goldId ? goldList.find((x) => x.id === it.goldId)! : null
      return {
        key: it.key, no: i + 1, source: sourceOf(it), choice: si.choice, aiText: si.aiText, text: si.text, changed: si.changed,
        violations: checkSentence(sourceOf(it), si.text, glossary),
        gold: g && { item: g, record: sub.gold.find((r) => r.key === it.key)! },
      }
    }) : []
    return {
      status: t.status,
      reviewers: LABELS.map((l) => ({ label: l, name: localReviewerName(l), status: s.tasks[l].status })),
      submission: sub,
      rows,
      goldPending: sub ? sub.gold.filter((g) => !g.final).length : 0,
      rejections: t.decisions.filter((d) => d.result === 'REJECTED'),
      lastDecision: t.decisions.at(-1) ?? null,
    }
  }, [s, label])
}

function localConfirmGold(label: Label, key: string, verdict: GoldVerdict) {
  update((s) => {
    const rec = s.tasks[label].submissions.at(-1)?.gold.find((g) => g.key === key)
    if (!rec) fail('판정할 검증 문장이 없습니다')
    rec!.final = verdict
    return s
  })
}

function localDecide(label: Label, result: 'APPROVED' | 'REJECTED', reason?: string) {
  update((s) => {
    const t = s.tasks[label]
    if (t.status !== 'SUBMITTED') fail('검토할 제출본이 없습니다')
    if (result === 'REJECTED' && (!reason || reason.trim().length < 5 || reason.trim().length > 500))
      fail('반려 사유는 5자 이상 500자 이하로 입력해 주세요')
    const at = now()
    t.decisions.push({ no: t.submissions.at(-1)!.no, at, result, reason: reason?.trim() })
    t.status = result
    t.updatedAt = at
    s.events.push({ type: result, at, ep: localWorkInfo.episodeNo, reviewer: label })
    if (LABELS.every((l) => s.tasks[l].status === 'APPROVED')) {
      s.episodeStatus = 'APPROVED_ALL'
      s.episodeUpdatedAt = at
      s.events.push({ type: 'EPISODE_APPROVED_ALL', at, ep: localWorkInfo.episodeNo })
    }
    return s
  })
}

// ── 담당자 (SCR-10): 승인 제출본 3개, Gold 제외 ──
function useLocalFinalBoard() {
  const s = useState$()
  return useMemo(() => {
    const approved = LABELS.map((l) => {
      const t = s.tasks[l]
      const dec = [...t.decisions].reverse().find((d) => d.result === 'APPROVED')
      const sub = dec && t.submissions.find((x) => x.no === dec.no)
      const texts: Record<number, string> = {}
      if (sub) t.items.forEach((it, i) => { if (it.segId) texts[it.segId] = sub.items[i].text })
      return { label: l, subNo: sub?.no ?? null, texts }
    })
    return {
      episodeStatus: s.episodeStatus,
      approvedCount: LABELS.filter((l) => s.tasks[l].status === 'APPROVED').length,
      approved,
      rows: demo.segments.map((seg, i) => ({ segId: seg.id, no: i + 1, source: seg.text })),
      final: s.final,
    }
  }, [s])
}

function localFinalize(base: Label, lines: FinalLine[]) {
  update((s) => {
    if (s.final) fail('이미 확정된 화입니다')
    if (s.episodeStatus !== 'APPROVED_ALL') fail('모든 검수자가 승인해야 확정할 수 있습니다')
    const empty = lines.flatMap((l, i) => (l.text.trim() ? [] : [i + 1]))
    if (empty.length) fail(`비어 있는 문장이 있습니다: ${empty.join(', ')}번`)
    const at = now()
    s.final = { at, base, lines }
    s.episodeStatus = 'FINALIZED'
    s.episodeUpdatedAt = at
    s.events.push({ type: 'FINALIZED', at, ep: localWorkInfo.episodeNo })
    s.events.push({ type: 'WORK_COMPLETED', at }) // 데모 작품은 1화뿐
    return s
  })
}

// ── 담당자 (SCR-06): 번역 4개 ──
function localGetComparison() {
  const tr = demo.translations
  return {
    rows: demo.segments.map((seg, i) => ({
      segId: seg.id, no: i + 1, source: seg.text,
      primaryA: segText(tr.primaryA, seg.id), primaryB: segText(tr.primaryB, seg.id),
      baselineA: segText(tr.baselineA, seg.id), baselineB: segText(tr.baselineB, seg.id),
    })),
  }
}
const useLocalEpisodeStatus = () => useStore((s) => s.episodeStatus)

// ── 의뢰자 (SCR-03): 번역 텍스트(확정본 제외)·반려 사유·실명 없음 ──
function useLocalClientWork() {
  const s = useState$()
  return useMemo(() => {
    const f = s.final
    const count = (src: FinalSource) => f?.lines.filter((l) => l.source === src).length ?? 0
    return {
      workStatus: s.episodeStatus === 'FINALIZED' ? 'COMPLETED' as const : 'IN_PROGRESS' as const,
      episodeStatus: s.episodeStatus,
      episodeUpdatedAt: s.episodeUpdatedAt,
      tasks: LABELS.map((l) => ({ label: l, status: s.tasks[l].status, updatedAt: s.tasks[l].updatedAt })),
      events: [...s.events].reverse(),
      final: f && {
        at: f.at,
        lines: f.lines.map((l) => l.text),
        summary: { total: f.lines.length, reviewer: f.lines.length - count('MANAGER'), manager: count('MANAGER') },
      },
    }
  }, [s])
}

// ═══════════════ server 모드: 같은 함수 이름·반환 형태로 백엔드 API를 쓴다 ═══════════════
// 조회는 캐시 + Suspense (데이터가 올 때까지 화면 대신 로딩 표시), 쓰기 후에는 화면 데이터를 다시 불러온다.

export const API_MODE: 'local' | 'server' = import.meta.env.VITE_API_MODE === 'server' ? 'server' : 'local'
const SERVER = API_MODE === 'server'

// ── HTTP (토큰은 탭마다 따로: sessionStorage) ──
const TOKEN_KEY = 'kite-token'
const SESSION_ROLE_KEY = 'kite-token-role'

async function http<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const token = sessionStorage.getItem(TOKEN_KEY)
  let res: Response
  try {
    res = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error('서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.')
  }
  const data = await res.json().catch(() => null)
  if (res.status === 401 && path !== '/api/auth/login') {
    // 토큰 만료·무효: 지워 두면 다음 loginAs가 다시 로그인한다
    sessionStorage.removeItem(TOKEN_KEY)
    sessionStorage.removeItem(SESSION_ROLE_KEY)
  }
  if (!res.ok) throw new Error(data?.error?.message ?? `요청에 실패했습니다 (${res.status})`)
  return data as T
}

// ── 조회 캐시 ──
interface Entry { data?: unknown; error?: Error; promise: Promise<void>; fetch: () => Promise<unknown> }
const cache = new Map<string, Entry>()
const useTick = create(() => ({ n: 0 }))
const bump = () => useTick.setState((t) => ({ n: t.n + 1 }))

function run(e: Entry) {
  e.promise = e.fetch().then((d) => { e.data = d; e.error = undefined; bump() }, (err: Error) => { e.error = err; bump() })
  return e.promise
}
function entry(key: string, fetch: () => Promise<unknown>) {
  let e = cache.get(key)
  if (!e) {
    e = { fetch, promise: Promise.resolve() }
    cache.set(key, e)
    run(e)
  }
  return e
}
async function load<T>(key: string, fetch: () => Promise<T>): Promise<T> {
  const e = entry(key, fetch)
  if (e.data === undefined) await e.promise
  if (e.data === undefined) throw e.error
  return e.data as T
}
// 렌더 중 호출: 데이터가 없으면 Suspense로 기다린다
function read<T>(key: string, fetch: () => Promise<T>): T {
  const e = entry(key, fetch)
  if (e.data !== undefined) return e.data as T
  if (e.error) throw e.error
  throw e.promise
}
/** 화면 진입·쓰기 후: 보이던 데이터는 유지한 채 모두 다시 불러온다 */
export function refreshData() {
  return Promise.all([...cache.values()].map(run))
}
export function clearData() {
  cache.clear()
  bump()
}
const useLive = () => useTick((t) => t.n)

// ── 빠른 로그인: 역할 → 시드 계정 ──
const DEMO_EMAIL: Record<'CLIENT' | 'MANAGER' | Label, string> = {
  CLIENT: 'client@kitelabs.test', MANAGER: 'manager@kitelabs.test',
  A: 'reviewer.a@kitelabs.test', B: 'reviewer.b@kitelabs.test', C: 'reviewer.c@kitelabs.test',
}
export interface SessionUser { name: string; role: 'CLIENT' | 'MANAGER' | 'REVIEWER' | 'ADMIN'; email: string }
const USER_KEY = 'kite-user'
export const sessionUser = (): SessionUser | null => {
  const raw = sessionStorage.getItem(TOKEN_KEY) && sessionStorage.getItem(USER_KEY)
  return raw ? JSON.parse(raw) : null
}
/** SCR-01 로그인. tabRole = 빠른 로그인 탭 표시용 (이메일 로그인이면 없음) */
export async function login(email: string, password: string, tabRole?: string): Promise<SessionUser> {
  const r = await http<{ access_token: string; user: SessionUser }>('/api/auth/login', 'POST', { email: email.trim(), password })
  sessionStorage.setItem(TOKEN_KEY, r.access_token)
  sessionStorage.setItem(USER_KEY, JSON.stringify(r.user))
  if (tabRole) sessionStorage.setItem(SESSION_ROLE_KEY, tabRole)
  else sessionStorage.removeItem(SESSION_ROLE_KEY)
  selectWork()
  return r.user
}
export function logout() {
  for (const k of [TOKEN_KEY, USER_KEY, SESSION_ROLE_KEY]) sessionStorage.removeItem(k)
  selectWork()
}
/** 역할 탭 = 시드 계정 빠른 로그인 */
export async function loginAs(role: 'CLIENT' | 'MANAGER' | Label) {
  if (!SERVER) return
  if (sessionStorage.getItem(SESSION_ROLE_KEY) === role && sessionUser()) return
  await login(DEMO_EMAIL[role], import.meta.env.VITE_DEMO_PASSWORD ?? '', role)
}

// ── 서버 응답 형태 ──
interface EpisodeOut {
  id: number; number: number; title: string; status: EpisodeStatus; status_changed_at: string; segment_count: number; finalized: boolean
  tasks: { label: Label; status: TaskStatus; updated_at: string; task_id?: number; name?: string }[]
}
interface WorkOut {
  id: number; title: string; genre: string; status: WorkStatus; latest_guideline_version: number | null
  model_labels?: Record<Choice, string>; reviewers: { label: Label; name?: string }[]; episodes: EpisodeOut[]
}
interface TaskOut {
  task_id: number; status: TaskStatus; items: { id: string; no: number; source: string; text_a: string; text_b: string }[]
  draft: { base_choice: Choice; items: { item_id: string; choice: Choice; text: string }[]; saved_at: string } | null
  rejection: { at: string; reason: string } | null; approved_at: string | null
}
type VerdictCode = keyof typeof GOLD_VERDICT
interface ReviewOut {
  status: TaskStatus; reviewers: { task_id: number; label: Label; name: string; status: TaskStatus }[]
  submission: { id: number; number: number; at: string; changed: number; total: number; violations: number; choice_a: number; choice_b: number } | null
  rows: {
    item_id: string; no: number; source: string; choice: Choice; ai_text: string; text: string; changed: boolean; violations: Violation[]
    gold: null | {
      source: string; error_a: string; error_b: string; reference: string; error_description: string; error_type: string
      judgment: { id: number; method: keyof typeof GOLD_METHOD; verdict: VerdictCode; reasons: string[] } | null
      final: VerdictCode | null
    }
  }[]
  gold_pending: number; rejections: { number: number; at: string; reason: string }[]
  last_decision: { decision: 'APPROVE' | 'REJECT'; at: string } | null
}
interface FinalLineOut { segment_id: number; text: string; source_type: 'REVIEWER' | 'MANAGER_EDIT'; source_label: Label | null; submission_number: number | null }
interface FinalDraftOut {
  status: EpisodeStatus; approved_count: number
  approved: { label: Label; submission_number: number | null; texts: Record<string, string> }[]
  rows: { segment_id: number; no: number; source: string }[]
  final: { at: string; base_label: Label; lines: FinalLineOut[] } | null
}
interface TranslationOut {
  rows: { segment_id: number; no: number; source: string; primary_a: string; primary_b: string; baseline_a: string | null; baseline_b: string | null }[]
}

// ── 조회 ──
const serverWorkInfo: typeof localWorkInfo = { title: '', genre: '', episodeNo: 0, guidelineVersion: 0, segmentCount: 0 }
// 화면이 다루는 작품·화: 홈에서 고른 것, 고르지 않았으면 첫 작품의 마지막 화
const current: { workId?: number; episodeId?: number } = {}
export function selectWork(workId?: number, episodeId?: number) {
  current.workId = workId
  current.episodeId = episodeId
  clearData()
}
const fetchWork = async () => {
  const works = await http<{ id: number }[]>('/api/works')
  if (!works.length) throw new Error('표시할 작품이 없습니다. 홈에서 작품을 먼저 등록하거나 고르세요.')
  const w = await http<WorkOut>(`/api/works/${(works.find((x) => x.id === current.workId) ?? works[0]).id}`)
  const ep = w.episodes.find((e) => e.id === current.episodeId) ?? w.episodes.at(-1)
  Object.assign(serverWorkInfo, {
    title: w.title, genre: w.genre, episodeNo: ep?.number ?? 0,
    guidelineVersion: w.latest_guideline_version ?? 0, segmentCount: ep?.segment_count ?? 0,
  })
  return w
}
const readWork = () => read('work', fetchWork)
const loadWork = () => load('work', fetchWork)
const episodeOf = (w: WorkOut) => {
  const ep = w.episodes.find((e) => e.id === current.episodeId) ?? w.episodes.at(-1)
  if (!ep) throw new Error('등록된 화가 없습니다. 의뢰자가 화를 등록하면 여기에 표시됩니다.')
  return ep
}
const taskIdOf = async (label: Label) => {
  const t = episodeOf(await loadWork()).tasks.find((x) => x.label === label)
  if (!t?.task_id) throw new Error(`검수자 ${label}의 작업이 없습니다.`)
  return t.task_id
}
const fetchMyTask = async () => {
  const ep = episodeOf(await loadWork())
  const mine = (await http<{ task_id: number; episode_id: number }[]>('/api/me/tasks')).find((t) => t.episode_id === ep.id)
  if (!mine) throw new Error('배정된 작업이 없습니다.')
  return http<TaskOut>(`/api/tasks/${mine.task_id}`)
}
const fetchGlossary = async () =>
  (await http<{ content: { terms: Term[] } }>(`/api/works/${(await loadWork()).id}/guideline/versions/latest`)).content.terms
    .map((t) => ({ source: t.source, target: t.target, forbidden: t.forbidden }))
const fetchReview = (label: Label) => async () => http<ReviewOut>(`/api/tasks/${await taskIdOf(label)}/review`)
const fetchFinalDraft = async () => http<FinalDraftOut>(`/api/episodes/${episodeOf(await loadWork()).id}/final/draft`)

const serverGetGlossary = (): Term[] => read('glossary', fetchGlossary)
const serverGetStyleGuide = (): StyleGuide => read('style-guide', async () => {
  const c = (await http<{ content: Partial<StyleGuide> }>(`/api/works/${(await loadWork()).id}/guideline/versions/latest`)).content
  return { style_note: c.style_note ?? '', personas: c.personas ?? [] }
})

function useServerReviewerTask(_label: Label): ReturnType<typeof useLocalReviewerTask> {
  useLive()
  readWork()
  const t = read('task:mine', fetchMyTask)
  return {
    status: t.status,
    items: t.items.map((it) => ({ key: it.id, no: it.no, source: it.source, aiA: it.text_a, aiB: it.text_b })),
    start: t.draft ? { base: t.draft.base_choice, items: t.draft.items.map(({ choice, text }) => ({ choice, text })) } : undefined,
    savedAt: t.draft?.saved_at ?? null,
    rejection: t.rejection,
    approvedAt: t.approved_at,
  }
}

function useServerReviewerStatuses(): ReturnType<typeof useLocalReviewerStatuses> {
  useLive()
  return episodeOf(readWork()).tasks.map((t) => ({ label: t.label, name: t.name ?? '', status: t.status }))
}

function useServerManagerReview(label: Label): ReturnType<typeof useLocalManagerReview> {
  useLive()
  readWork()
  const v = read(`review:${label}`, fetchReview(label))
  const s = v.submission
  const gold: GoldRecord[] = v.rows.flatMap((r) => r.gold?.judgment ? [{
    key: r.item_id, goldId: '',
    auto: { verdict: GOLD_VERDICT[r.gold.judgment.verdict], method: GOLD_METHOD[r.gold.judgment.method], reasons: r.gold.judgment.reasons },
    final: r.gold.final ? GOLD_VERDICT[r.gold.final] : null,
  }] : [])
  return {
    status: v.status,
    reviewers: v.reviewers.map((r) => ({ label: r.label, name: r.name, status: r.status })),
    submission: s && {
      no: s.number, at: s.at, changed: s.changed, violations: s.violations, choiceA: s.choice_a, choiceB: s.choice_b, gold,
      items: v.rows.map((r) => ({ key: r.item_id, choice: r.choice, aiText: r.ai_text, text: r.text, changed: r.changed })),
    },
    rows: v.rows.map((r) => ({
      key: r.item_id, no: r.no, source: r.source, choice: r.choice, aiText: r.ai_text, text: r.text, changed: r.changed,
      violations: r.violations,
      gold: r.gold && {
        item: { id: '', source: r.gold.source, errorA: r.gold.error_a, errorB: r.gold.error_b, reference: r.gold.reference,
          errorDescription: r.gold.error_description, errorType: r.gold.error_type, demoReviewerText: '', demoVerdict: { verdict: '', reasons: [] } },
        record: gold.find((g) => g.key === r.item_id)
          ?? { key: r.item_id, goldId: '', auto: { verdict: '판정 불가', method: 'AI', reasons: ['판정 중입니다'] }, final: null },
      },
    })),
    goldPending: v.gold_pending,
    rejections: v.rejections.map((d) => ({ no: d.number, at: d.at, result: 'REJECTED' as const, reason: d.reason })),
    lastDecision: v.last_decision && {
      no: s?.number ?? 0, at: v.last_decision.at, result: v.last_decision.decision === 'APPROVE' ? 'APPROVED' as const : 'REJECTED' as const,
    },
  }
}

function useServerFinalBoard(): ReturnType<typeof useLocalFinalBoard> {
  useLive()
  readWork()
  const b = read('final-draft', fetchFinalDraft)
  return {
    episodeStatus: b.status,
    approvedCount: b.approved_count,
    approved: b.approved.map((a) => ({ label: a.label, subNo: a.submission_number, texts: a.texts as unknown as Record<number, string> })),
    rows: b.rows.map((r) => ({ segId: r.segment_id, no: r.no, source: r.source })),
    final: b.final && {
      at: b.final.at, base: b.final.base_label,
      lines: b.final.lines.map((l): FinalLine => l.source_type === 'MANAGER_EDIT'
        ? { segId: l.segment_id, text: l.text, source: 'MANAGER' }
        : { segId: l.segment_id, text: l.text, source: l.source_label!, subNo: l.submission_number ?? undefined }),
    },
  }
}

function serverGetComparison(): ReturnType<typeof localGetComparison> {
  const t = read('translation', async () => http<TranslationOut>(`/api/episodes/${episodeOf(await loadWork()).id}/translation`))
  return {
    rows: t.rows.map((r) => ({
      segId: r.segment_id, no: r.no, source: r.source, primaryA: r.primary_a, primaryB: r.primary_b,
      baselineA: r.baseline_a ?? '', baselineB: r.baseline_b ?? '',
    })),
  }
}

const useServerEpisodeStatus = (): EpisodeStatus => {
  useLive()
  return episodeOf(readWork()).status
}

type ClientFinalOut = { at: string; lines: string[]; summary: { total: number; reviewer: number; manager: number } }
function useServerClientWork(): ReturnType<typeof useLocalClientWork> {
  useLive()
  const w = readWork()
  const ep = episodeOf(w)
  const events = read('timeline', async () => http<DemoEvent[]>(`/api/works/${(await loadWork()).id}/timeline`))
  const f = ep.finalized ? read('final:client', async () => http<ClientFinalOut>(`/api/episodes/${ep.id}/final`)) : null
  return {
    workStatus: w.status === 'COMPLETED' ? 'COMPLETED' : 'IN_PROGRESS',
    episodeStatus: ep.status,
    episodeUpdatedAt: ep.status_changed_at,
    tasks: ep.tasks.map((t) => ({ label: t.label, status: t.status, updatedAt: t.updated_at })),
    events: [...events].reverse(),
    final: f,
  }
}

const cachedWork = () => cache.get('work')?.data as WorkOut | undefined
const serverReviewerName = (l: Label) => cachedWork()?.reviewers.find((r) => r.label === l)?.name ?? ''
const serverModelLabel = (c: Choice) => cachedWork()?.model_labels?.[c] ?? ''

// ── 쓰기: 성공·실패 모두 화면 데이터를 다시 불러온다 (409 → 최신 상태로) ──
async function write(fn: () => Promise<unknown>) {
  try {
    await fn()
  } finally {
    await refreshData()
  }
}
type Edit = { choice: Choice; text: string }
const editsBody = async (base: Choice, items: Edit[]) => {
  const t = await load('task:mine', fetchMyTask)
  return { base_choice: base, items: items.map((e, i) => ({ item_id: t.items[i].id, choice: e.choice, text: e.text })) }
}
const myTaskId = async () => (await load('task:mine', fetchMyTask)).task_id
const serverSaveDraft = (_l: Label, base: Choice, items: Edit[]) =>
  write(async () => http(`/api/tasks/${await myTaskId()}/draft`, 'PUT', await editsBody(base, items)))
const serverSubmitTask = (_l: Label, base: Choice, items: Edit[]) =>
  write(async () => http(`/api/tasks/${await myTaskId()}/submissions`, 'POST', await editsBody(base, items)))

const GOLD_CODE: Record<GoldVerdict, VerdictCode> = { 교정됨: 'CORRECTED', 미교정: 'NOT_CORRECTED', '판정 불가': 'UNDETERMINED' }
const serverConfirmGold = (label: Label, key: string, verdict: GoldVerdict) => write(async () => {
  const row = (await load(`review:${label}`, fetchReview(label))).rows.find((r) => r.item_id === key)
  if (!row?.gold?.judgment) throw new Error('판정할 검증 문장이 없습니다')
  return http(`/api/gold-judgments/${row.gold.judgment.id}/final`, 'POST', { verdict: GOLD_CODE[verdict] })
})
const serverDecide = (label: Label, result: 'APPROVED' | 'REJECTED', reason?: string) => write(async () => {
  const sub = (await load(`review:${label}`, fetchReview(label))).submission
  if (!sub) throw new Error('검토할 제출본이 없습니다')
  return http(`/api/submissions/${sub.id}/decision`, 'POST', { decision: result === 'APPROVED' ? 'APPROVE' : 'REJECT', reason })
})
const serverFinalize = (base: Label, lines: FinalLine[]) => write(async () =>
  http(`/api/episodes/${episodeOf(await loadWork()).id}/final`, 'POST', {
    base_label: base,
    lines: lines.map((l) => l.source === 'MANAGER'
      ? { segment_id: l.segId, source: 'MANAGER_EDIT', text: l.text }
      : { segment_id: l.segId, source: 'REVIEWER', label: l.source }),
  }))
/** 데모 초기화: review = 검수 단계 (지금 데모), start = 계정만 (작품 없음) */
export const resetServer = async (stage: 'review' | 'start') => {
  await http('/api/demo/reset', 'POST', { stage })
  selectWork()
}
const serverResetDemo = () => resetServer('review')

// ═══════════════ 모드 전환: 화면은 아래 이름만 쓴다 ═══════════════
type Write<A extends unknown[]> = (...args: A) => void | Promise<void>
export const workInfo = SERVER ? serverWorkInfo : localWorkInfo

/** 데모 전용: 검수자 A·C의 준비된 수정. 데모 작품(원문 40문장 모두 일치)일 때만, 항목 순서대로. Gold 항목은 null (손대지 않음) */
export function demoEdits(label: Label, sources: string[]): ({ choice: Choice; text: string } | null)[] | null {
  const r = demo.reviewers.find((x) => x.label === label)
  if (!r) return null
  const bySource = new Map(demo.segments.map((s) => [normalize(s.text), r.items.find((x) => x.id === s.id)!]))
  const out = sources.map((src) => bySource.get(normalize(src)) ?? null)
  if (out.filter(Boolean).length !== demo.segments.length) return null
  return out.map((x) => x && { choice: x.choice as Choice, text: x.text })
}
export const getGlossary = SERVER ? serverGetGlossary : localGetGlossary
/** 확정된 문체 지침 (문체·어조, 인물별 말투). 검수 편집 화면의 참조용 */
export const getStyleGuide = SERVER ? serverGetStyleGuide : localGetStyleGuide
export const resetDemo: Write<[]> = SERVER ? serverResetDemo : localResetDemo
export const useReviewerTask = SERVER ? useServerReviewerTask : useLocalReviewerTask
export const saveDraft: Write<[Label, Choice, Edit[]]> = SERVER ? serverSaveDraft : localSaveDraft
export const submitTask: Write<[Label, Choice, Edit[]]> = SERVER ? serverSubmitTask : localSubmitTask
export const reviewerName = SERVER ? serverReviewerName : localReviewerName
export const modelLabel = SERVER ? serverModelLabel : localModelLabel
export const useReviewerStatuses = SERVER ? useServerReviewerStatuses : useLocalReviewerStatuses
export const useManagerReview = SERVER ? useServerManagerReview : useLocalManagerReview
export const confirmGold: Write<[Label, string, GoldVerdict]> = SERVER ? serverConfirmGold : localConfirmGold
export const decide: Write<[Label, 'APPROVED' | 'REJECTED', string?]> = SERVER ? serverDecide : localDecide
export const useFinalBoard = SERVER ? useServerFinalBoard : useLocalFinalBoard
export const finalize: Write<[Label, FinalLine[]]> = SERVER ? serverFinalize : localFinalize
export const getComparison = SERVER ? serverGetComparison : localGetComparison
export const useEpisodeStatus = SERVER ? useServerEpisodeStatus : useLocalEpisodeStatus
export const useClientWork = SERVER ? useServerClientWork : useLocalClientWork

// ═══════════════ 3단계 화면 (server 모드 전용) ═══════════════
export interface WorkRow {
  id: number; title: string; genre: string; status: WorkStatus; updated_at: string
  episode_count: number; finalized_count: number; pending_reviews?: number; approved_episodes?: number
}
export type WorkDetail = WorkOut & { description: string; assigned: boolean; reviewer_count: number | null; updated_at: string }
export interface MyTaskRow {
  task_id: number; work_id: number; episode_id: number; work_title: string; episode_no: number; label: Label
  status: TaskStatus; has_rejection: boolean; updated_at: string
}
export interface EpisodePreview {
  count: number; chars: number; max_chars: number; line_max_chars: number
  lines: { no: number; head: string; length: number; too_long: boolean }[]
}
export interface DraftTerm { key?: string; source: string; target: string; forbidden: string[] }
export interface GuidelineDraftView extends StyleGuide {
  terms: DraftTerm[]; updated_at: string | null; latest_version_no: number | null; confirmed_at: string | null
  description: string; materials: string // 의뢰자가 등록한 작품 소개·자료 (참고용)
}
export interface TranslationState {
  status: EpisodeStatus; baseline_status: 'NONE' | 'RUNNING' | 'DONE' | 'FAILED'; guideline_version_no: number | null; status_changed_at: string
  runs: { kind: 'PRIMARY' | 'BASELINE'; slot: Choice; model: string; status: 'SUCCEEDED' | 'FAILED'; error_type: string | null; at: string }[]
}

export function useWorks(): WorkRow[] {
  useLive()
  return read('works', () => http<WorkRow[]>('/api/works'))
}
/** 지금 고른 작품 (화가 없어도 된다) */
export function useWorkDetail(): WorkDetail {
  useLive()
  return readWork() as WorkDetail
}
export function useMyTasks(): MyTaskRow[] {
  useLive()
  return read('my-tasks', () => http<MyTaskRow[]>('/api/me/tasks'))
}
export function useGuidelineDraft(): GuidelineDraftView {
  useLive()
  const d = read('guideline-draft', async () => http<{
    content: { terms: DraftTerm[] } & Partial<StyleGuide>; updated_at: string | null; latest_version_no: number | null; confirmed_at: string | null
    work?: { description: string; materials: string }
  }>(`/api/works/${(await loadWork()).id}/guideline/draft`))
  return {
    terms: d.content.terms, style_note: d.content.style_note ?? '', personas: d.content.personas ?? [],
    updated_at: d.updated_at, latest_version_no: d.latest_version_no, confirmed_at: d.confirmed_at,
    description: d.work?.description ?? '', materials: d.work?.materials ?? '',
  }
}
export function useTranslationState(): TranslationState {
  useLive()
  readWork()
  return read('translation', async () => http<TranslationOut & TranslationState>(`/api/episodes/${episodeOf(await loadWork()).id}/translation`))
}

export const createWork = (input: { title: string; genre: string; description: string; materials: string }) =>
  write(() => http('/api/works', 'POST', input))
export const previewEpisode = async (sourceText: string) =>
  http<EpisodePreview>(`/api/works/${(await loadWork()).id}/episodes/preview`, 'POST', { source_text: sourceText })
export const addEpisode = (title: string, sourceText: string) =>
  write(async () => http(`/api/works/${(await loadWork()).id}/episodes`, 'POST', { title, source_text: sourceText }))
export const saveGuidelineDraft = (terms: DraftTerm[], style: StyleGuide) =>
  write(async () => http(`/api/works/${(await loadWork()).id}/guideline/draft`, 'PUT', { terms, ...style }))
export const confirmGuideline = (terms: DraftTerm[], style: StyleGuide) => write(async () => {
  const id = (await loadWork()).id
  await http(`/api/works/${id}/guideline/draft`, 'PUT', { terms, ...style })
  return http(`/api/works/${id}/guideline/versions`, 'POST')
})
export const startTranslation = () => write(async () => http(`/api/episodes/${episodeOf(await loadWork()).id}/translation`, 'POST'))
export const startBaseline = () => write(async () => http(`/api/episodes/${episodeOf(await loadWork()).id}/baseline`, 'POST'))
