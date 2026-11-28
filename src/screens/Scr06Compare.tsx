import { useMemo, useState } from 'react'
import { getComparison, getGlossary, modelLabel, useEpisodeStatus, workInfo } from '@/api'
import { checkSentence, termStats, type Violation } from '@/lib/termCheck'
import { HighlightedText, StatusBadge } from '@/components/common'
import { Button } from '@/components/ui/button'

type Key = 'primaryA' | 'primaryB' | 'baselineA' | 'baselineB'
const COLS: { key: Key; name: string; version: string; baseline: boolean }[] = [
  { key: 'primaryA', name: `번역안 A · ${modelLabel('A')}`, version: `v${workInfo.guidelineVersion}`, baseline: false },
  { key: 'primaryB', name: `번역안 B · ${modelLabel('B')}`, version: `v${workInfo.guidelineVersion}`, baseline: false },
  { key: 'baselineA', name: `비교용 A · ${modelLabel('A')}`, version: '없음', baseline: true },
  { key: 'baselineB', name: `비교용 B · ${modelLabel('B')}`, version: '없음', baseline: true },
]

export default function Scr06Compare() {
  const status = useEpisodeStatus()
  const glossary = getGlossary()
  const [showBaseline, setShowBaseline] = useState(false)
  const [onlyViolations, setOnlyViolations] = useState(false)

  const { rows, viol, stats } = useMemo(() => {
    const { rows } = getComparison()
    const viol = rows.map((r) => Object.fromEntries(COLS.map((c) => [c.key, checkSentence(r.source, r[c.key], glossary)])) as Record<Key, Violation[]>)
    const stats = Object.fromEntries(COLS.map((c) => [c.key, termStats(rows.map((r) => ({ source: r.source, text: r[c.key] })), glossary)]))
    return { rows, viol, stats }
  }, [glossary])

  const cols = COLS.filter((c) => showBaseline || !c.baseline)
  const count = (k: Key, t: Violation['type']) => viol.reduce((n, v) => n + v[k].filter((x) => x.type === t).length, 0)
  const shownRows = rows.map((r, i) => ({ r, v: viol[i] })).filter(({ v }) => !onlyViolations || cols.some((c) => v[c.key].length > 0))

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-semibold">{workInfo.title} · {workInfo.episodeNo}화 · 번역안 비교</h1>
        <span className="text-sm text-ink/60">문장 {workInfo.segmentCount}개</span>
        <StatusBadge status={status} />
      </div>

      {/* 비교 요약 카드 */}
      <section className="rounded-lg border bg-white p-4">
        <h2 className="mb-2 font-semibold">비교 요약</h2>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-ink/60">
            <tr><th className="py-1">번역</th><th>기준 버전</th><th>누락</th><th>금지 표현</th><th>합계</th></tr>
          </thead>
          <tbody>
            {COLS.map((c) => {
              const m = count(c.key, 'MISSING')
              const f = count(c.key, 'FORBIDDEN')
              return (
                <tr key={c.key} className="border-t">
                  <td className="py-1.5">{c.name}</td>
                  <td>{c.version}</td>
                  <td className={m ? 'text-verify' : ''}>{m}</td>
                  <td className={f ? 'text-reject' : ''}>{f}</td>
                  <td className={`font-semibold ${m + f ? 'text-reject' : 'text-ok'}`}>{m + f}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>

      {/* 용어별 집계 */}
      <section className="rounded-lg border bg-white p-4">
        <h2 className="mb-2 font-semibold">용어별 집계</h2>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-ink/60">
            <tr><th className="py-1">원문 용어</th><th>정해진 번역</th><th>등장 문장</th>{COLS.map((c) => <th key={c.key}>{c.name}</th>)}</tr>
          </thead>
          <tbody>
            {glossary.map((g) => (
              <tr key={g.source} className="border-t align-top">
                <td className="py-1.5 font-src">{g.source}</td>
                <td className="font-tgt">{g.target}</td>
                <td>{stats.primaryA[g.source].appear}</td>
                {COLS.map((c) => {
                  const s = stats[c.key][g.source]
                  return (
                    <td key={c.key} className="text-xs">
                      <div className="text-ok">{g.target} {s.used}</div>
                      {Object.entries(s.forbidden).map(([e, n]) => <div key={e} className="text-reject">{e} {n}</div>)}
                      {s.missing > 0 && <div className="text-verify">누락 {s.missing}</div>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* 문장 비교 */}
      <section className="space-y-2">
        <div className="flex gap-2">
          <Button size="sm" variant={showBaseline ? 'default' : 'outline'} onClick={() => setShowBaseline(!showBaseline)}>비교용 보기</Button>
          <Button size="sm" variant={onlyViolations ? 'default' : 'outline'} onClick={() => setOnlyViolations(!onlyViolations)}>위반 있는 문장만</Button>
        </div>
        <table className="w-full table-fixed border-separate border-spacing-0 overflow-hidden rounded-lg border bg-white text-sm">
          <thead className="bg-muted text-left text-xs text-ink/70">
            <tr><th className="w-12 p-2">번호</th><th className="p-2">원문</th>{cols.map((c) => <th key={c.key} className="p-2">{c.name}</th>)}</tr>
          </thead>
          <tbody>
            {shownRows.map(({ r, v }) => (
              <tr key={r.segId} className="align-top">
                <td className="border-t p-2 text-ink/50">{r.no}</td>
                <td className="border-t p-2 font-src">{r.source}</td>
                {cols.map((c) => <td key={c.key} className="border-t p-2"><HighlightedText text={r[c.key]} violations={v[c.key]} /></td>)}
              </tr>
            ))}
            {shownRows.length === 0 && <tr><td colSpan={2 + cols.length} className="border-t p-4 text-center text-ink/50">위반 있는 문장이 없습니다.</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  )
}
