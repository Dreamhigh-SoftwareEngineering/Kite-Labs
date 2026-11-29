// 데이터 접근은 이 파일로만 한다. 나중에 함수 본문을 서버 호출로 바꾼다.
import { useMemo } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import demo from '@/data/demo.json'
import { checkSentence, type Term } from '@/lib/termCheck'
import { normalize } from '@/lib/diff'
import { judgeGold, randomSlot, type GoldItem, type GoldJudgement, type GoldVerdict } from '@/lib/gold'
import type { DemoEvent, EpisodeStatus, TaskStatus } from '@/labels'

export type Label = 'A' | 'B' | 'C'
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
export const workInfo = {
  title: demo.work.title, genre: demo.work.genre, episodeNo: demo.episode.no,
  guidelineVersion: demo.guidelineVersion, segmentCount: demo.segments.length,
}
export const getGlossary = () => glossary

export function resetDemo() {
  localStorage.removeItem('kite-demo')
  useStore.setState(initialState(), true)
}

// ── 검수자 (SCR-08): 모델명·Gold 여부·원문 문장 ID 없음 ──
export interface ReviewerItem { key: string; no: number; source: string; aiA: string; aiB: string }
export function useReviewerTask(label: Label) {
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

export function saveDraft(label: Label, base: Choice, items: { choice: Choice; text: string }[]) {
  update((s) => {
    const t = s.tasks[label]
    if (t.status === 'SUBMITTED' || t.status === 'APPROVED') fail('제출한 작업은 수정할 수 없습니다')
    t.draft = { base, items, savedAt: now() }
    t.status = 'DRAFTING'
    t.updatedAt = t.draft.savedAt
    return s
  })
}

export function submitTask(label: Label, base: Choice, items: { choice: Choice; text: string }[]) {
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
    s.events.push({ type: 'SUBMITTED', at, ep: workInfo.episodeNo, reviewer: label, round: sub.no })
    return s
  })
}

// ── 담당자 (SCR-09) ──
export const reviewerName = (l: Label) => demo.reviewerNames[l]
export const modelLabel = (c: Choice) => demo.modelLabels[c]

export function useReviewerStatuses() {
  const s = useState$()
  return useMemo(() => LABELS.map((l) => ({ label: l, name: reviewerName(l), status: s.tasks[l].status })), [s])
}

export function useManagerReview(label: Label) {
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
      reviewers: LABELS.map((l) => ({ label: l, name: reviewerName(l), status: s.tasks[l].status })),
      submission: sub,
      rows,
      goldPending: sub ? sub.gold.filter((g) => !g.final).length : 0,
      rejections: t.decisions.filter((d) => d.result === 'REJECTED'),
      lastDecision: t.decisions.at(-1) ?? null,
    }
  }, [s, label])
}

export function confirmGold(label: Label, key: string, verdict: GoldVerdict) {
  update((s) => {
    const rec = s.tasks[label].submissions.at(-1)?.gold.find((g) => g.key === key)
    if (!rec) fail('판정할 검증 문장이 없습니다')
    rec!.final = verdict
    return s
  })
}

export function decide(label: Label, result: 'APPROVED' | 'REJECTED', reason?: string) {
  update((s) => {
    const t = s.tasks[label]
    if (t.status !== 'SUBMITTED') fail('검토할 제출본이 없습니다')
    if (result === 'REJECTED' && (!reason || reason.trim().length < 5 || reason.trim().length > 500))
      fail('반려 사유는 5자 이상 500자 이하로 입력해 주세요')
    const at = now()
    t.decisions.push({ no: t.submissions.at(-1)!.no, at, result, reason: reason?.trim() })
    t.status = result
    t.updatedAt = at
    s.events.push({ type: result, at, ep: workInfo.episodeNo, reviewer: label })
    if (LABELS.every((l) => s.tasks[l].status === 'APPROVED')) {
      s.episodeStatus = 'APPROVED_ALL'
      s.episodeUpdatedAt = at
      s.events.push({ type: 'EPISODE_APPROVED_ALL', at, ep: workInfo.episodeNo })
    }
    return s
  })
}

// ── 담당자 (SCR-10): 승인 제출본 3개, Gold 제외 ──
export function useFinalBoard() {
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

export function finalize(base: Label, lines: FinalLine[]) {
  update((s) => {
    if (s.final) fail('이미 확정된 화입니다')
    if (s.episodeStatus !== 'APPROVED_ALL') fail('모든 검수자가 승인해야 확정할 수 있습니다')
    const empty = lines.flatMap((l, i) => (l.text.trim() ? [] : [i + 1]))
    if (empty.length) fail(`비어 있는 문장이 있습니다: ${empty.join(', ')}번`)
    const at = now()
    s.final = { at, base, lines }
    s.episodeStatus = 'FINALIZED'
    s.episodeUpdatedAt = at
    s.events.push({ type: 'FINALIZED', at, ep: workInfo.episodeNo })
    s.events.push({ type: 'WORK_COMPLETED', at }) // 데모 작품은 1화뿐
    return s
  })
}

// ── 담당자 (SCR-06): 번역 4개 ──
export function getComparison() {
  const tr = demo.translations
  return {
    rows: demo.segments.map((seg, i) => ({
      segId: seg.id, no: i + 1, source: seg.text,
      primaryA: segText(tr.primaryA, seg.id), primaryB: segText(tr.primaryB, seg.id),
      baselineA: segText(tr.baselineA, seg.id), baselineB: segText(tr.baselineB, seg.id),
    })),
  }
}
export const useEpisodeStatus = () => useStore((s) => s.episodeStatus)

// ── 의뢰자 (SCR-03): 번역 텍스트(확정본 제외)·반려 사유·실명 없음 ──
export function useClientWork() {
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
