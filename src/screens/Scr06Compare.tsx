import { useMemo, useState } from 'react'
import { Bookmark, ChartColumn, Columns3 } from 'lucide-react'
import { getComparison, getGlossary, modelLabel, useEpisodeStatus, useReviewerStatuses, workInfo, type Label } from '@/api'
import { checkSentence, termStats, type Violation } from '@/lib/termCheck'
import { Chip, GUTTER, HighlightedText, Panel, ScreenBar, SegNo, StatusBadge, ToggleChip } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

type Key = 'primaryA' | 'primaryB' | 'baselineA' | 'baselineB'
// 모델명·기준 버전은 데이터를 받은 뒤 정해진다 (server 모드)
const columns = (): { key: Key; name: string; version: string; baseline: boolean }[] => [
  { key: 'primaryA', name: `번역안 A · ${modelLabel('A')}`, version: `v${workInfo.guidelineVersion}`, baseline: false },
  { key: 'primaryB', name: `번역안 B · ${modelLabel('B')}`, version: `v${workInfo.guidelineVersion}`, baseline: false },
  { key: 'baselineA', name: `비교용 A · ${modelLabel('A')}`, version: '없음', baseline: true },
  { key: 'baselineB', name: `비교용 B · ${modelLabel('B')}`, version: '없음', baseline: true },
]

export default function Scr06Compare({ onReview }: { onReview: (l: Label) => void }) {
  const status = useEpisodeStatus()
  const reviewers = useReviewerStatuses()
  const glossary = getGlossary()
  const COLS = columns()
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
    <div>
      <ScreenBar title={`${workInfo.title} · ${workInfo.episodeNo}화 · 번역안 비교`} actions={
        <>
          <span className="text-xs text-muted-foreground">검수 현황</span>
          {reviewers.map((r) => (
            <span key={r.label} className="flex items-center gap-1">
              <StatusBadge status={r.status} prefix={`검수자 ${r.label} · ${r.name}`} />
              <Button size="xs" variant={r.status === 'SUBMITTED' ? 'default' : 'outline'} onClick={() => onReview(r.label)}>검토</Button>
            </span>
          ))}
        </>
      }>
        <span className="text-xs text-muted-foreground">문장 {workInfo.segmentCount}개</span>
        <StatusBadge status={status} />
      </ScreenBar>

      <div className="space-y-4 px-8 py-6">
        {/* 큰 숫자: 용어집 적용(번역안) vs 미적용(비교용) 위반 범위 */}
        <div className="flex gap-12 pt-2">
          {([['용어집 적용', false, 'text-ok'], ['용어집 미적용', true, 'text-reject']] as const).map(([t, b, cls]) => {
            const totals = COLS.filter((c) => c.baseline === b).map((c) => count(c.key, 'MISSING') + count(c.key, 'FORBIDDEN'))
            const lo = Math.min(...totals)
            const hi = Math.max(...totals)
            return (
              <div key={t}>
                <div className="text-xs text-muted-foreground">{t}</div>
                <div className={`text-2xl font-semibold tabular-nums ${cls}`}>{lo === hi ? lo : `${lo}~${hi}`}건</div>
              </div>
            )
          })}
        </div>

        {/* 비교 요약 */}
        <Panel icon={ChartColumn} title="비교 요약">
          <Table className="max-w-[720px]">
            <TableHeader>
              <TableRow><TableHead>번역</TableHead><TableHead>기준 버전</TableHead><TableHead>누락</TableHead><TableHead>금지 표현</TableHead><TableHead>합계</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {COLS.map((c) => {
                const m = count(c.key, 'MISSING')
                const f = count(c.key, 'FORBIDDEN')
                return (
                  <TableRow key={c.key}>
                    <TableCell className="font-medium">{c.name}</TableCell>
                    <TableCell><Chip>{c.version}</Chip></TableCell>
                    <TableCell className={`tabular-nums ${m ? 'text-verify' : ''}`}>{m}</TableCell>
                    <TableCell className={`tabular-nums ${f ? 'text-reject' : ''}`}>{f}</TableCell>
                    <TableCell><Chip tone={m + f ? 'reject' : 'ok'}>{m + f}</Chip></TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </Panel>

        {/* 용어별 집계 */}
        <Panel icon={Bookmark} title="용어별 집계">
          <Table>
            <TableHeader>
              <TableRow><TableHead>원문 용어</TableHead><TableHead>정해진 번역</TableHead><TableHead>등장 문장</TableHead>{COLS.map((c) => <TableHead key={c.key}>{c.name}</TableHead>)}</TableRow>
            </TableHeader>
            <TableBody>
              {glossary.map((g) => (
                <TableRow key={g.source}>
                  <TableCell className="font-src">{g.source}</TableCell>
                  <TableCell className="font-tgt">{g.target}</TableCell>
                  <TableCell className="tabular-nums">{stats.primaryA[g.source].appear}</TableCell>
                  {COLS.map((c) => {
                    const s = stats[c.key][g.source]
                    return (
                      <TableCell key={c.key} className="text-xs tabular-nums">
                        <div>{g.target} {s.used}</div>
                        {Object.entries(s.forbidden).map(([e, n]) => <div key={e} className="text-reject">{e} {n}</div>)}
                        {s.missing > 0 && <div className="text-reject">누락 {s.missing}</div>}
                      </TableCell>
                    )
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>

        {/* 문장 비교 */}
        <Panel icon={Columns3} title="문장 비교" right={
          <>
            <ToggleChip pressed={showBaseline} onClick={() => setShowBaseline(!showBaseline)}>비교용 보기</ToggleChip>
            <ToggleChip pressed={onlyViolations} onClick={() => setOnlyViolations(!onlyViolations)}>위반 있는 문장만</ToggleChip>
          </>
        }>
          <Table className="table-fixed">
            <TableHeader>
              <TableRow><TableHead className={GUTTER}>번호</TableHead><TableHead>원문</TableHead>{cols.map((c) => <TableHead key={c.key}>{c.name}</TableHead>)}</TableRow>
            </TableHeader>
            <TableBody>
              {shownRows.map(({ r, v }) => (
                <TableRow key={r.segId}>
                  <TableCell className={GUTTER}><SegNo n={r.no} /></TableCell>
                  <TableCell className="font-src">{r.source}</TableCell>
                  {cols.map((c) => <TableCell key={c.key}><HighlightedText text={r[c.key]} violations={v[c.key]} /></TableCell>)}
                </TableRow>
              ))}
              {shownRows.length === 0 && <TableRow><TableCell colSpan={2 + cols.length} className="py-8 text-center text-muted-foreground">위반 있는 문장이 없습니다.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </Panel>
      </div>
    </div>
  )
}
