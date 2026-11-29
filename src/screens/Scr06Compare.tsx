import { useEffect, useMemo, useState } from 'react'
import { Bookmark, ChartColumn, Columns3, Languages, Loader2, Play } from 'lucide-react'
import { API_MODE, getComparison, getGlossary, modelLabel, refreshData, startBaseline, startTranslation, useEpisodeStatus, useReviewerStatuses, useTranslationState, workInfo, type Label } from '@/api'
import { ERROR_TYPE } from '@/labels'
import { checkSentence, termStats, type Violation } from '@/lib/termCheck'
import { attempt, Chip, ErrorText, GUTTER, HighlightedText, Notice, Panel, ScreenBar, SegNo, StatusBadge, ToggleChip } from '@/components/common'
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

const SERVER = API_MODE === 'server'

export default function Scr06Compare(props: { onReview: (l: Label) => void }) {
  const status = useEpisodeStatus()
  // server 모드: 번역 전·중·실패에는 실행 영역만 (fs.md F-05)
  if (SERVER && (status === 'PENDING' || status === 'TRANSLATING' || status === 'FAILED')) return <Scr06Pending />
  return <Scr06Main {...props} />
}

function Scr06Main({ onReview }: { onReview: (l: Label) => void }) {
  const status = useEpisodeStatus()
  const reviewers = useReviewerStatuses()
  const glossary = getGlossary()
  // 비교용 번역은 [기준 미적용 비교 번역]을 실행해야 생긴다 (server 모드)
  const hasBaseline = getComparison().rows.some((r) => r.baselineA)
  const COLS = columns().filter((c) => !c.baseline || hasBaseline)
  const [showBaseline, setShowBaseline] = useState(false)
  const [onlyViolations, setOnlyViolations] = useState(false)

  const { rows, viol, stats } = useMemo(() => {
    const { rows } = getComparison()
    const viol = rows.map((r) => Object.fromEntries(COLS.map((c) => [c.key, checkSentence(r.source, r[c.key], glossary)])) as Record<Key, Violation[]>)
    const stats = Object.fromEntries(COLS.map((c) => [c.key, termStats(rows.map((r) => ({ source: r.source, text: r[c.key] })), glossary)]))
    return { rows, viol, stats }
  }, [glossary, hasBaseline]) // eslint-disable-line react-hooks/exhaustive-deps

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
        {SERVER && <TranslationControls />}
        {/* 큰 숫자: 용어집 적용(번역안) vs 미적용(비교용) 위반 범위 */}
        <div className="flex gap-12 pt-2">
          {([['용어집 적용', false, 'text-ok'], ['용어집 미적용', true, 'text-reject']] as const).filter(([, b]) => !b || hasBaseline).map(([t, b, cls]) => {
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
            {hasBaseline && <ToggleChip pressed={showBaseline} onClick={() => setShowBaseline(!showBaseline)}>비교용 보기</ToggleChip>}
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

// ── server 모드: 번역 실행 (fs.md F-05) ──
function Scr06Pending() {
  const status = useEpisodeStatus()
  return (
    <div>
      <ScreenBar title={`${workInfo.title} · ${workInfo.episodeNo}화 · 번역`}>
        <span className="text-xs text-muted-foreground">문장 {workInfo.segmentCount}개</span>
        <StatusBadge status={status} />
      </ScreenBar>
      <div className="space-y-4 px-8 py-6">
        <TranslationControls />
        {status === 'PENDING' && <p className="text-muted-foreground">아직 번역하지 않았습니다. 기준을 확정한 뒤 [AI 번역 시작]을 누르세요.</p>}
      </div>
    </div>
  )
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

function TranslationControls() {
  const t = useTranslationState()
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const busy = t.status === 'TRANSLATING' || t.baseline_status === 'RUNNING'
  // 진행 중에는 3초마다 상태 확인, 경과 시간은 1초마다 (BR-20)
  useEffect(() => {
    if (!busy) return
    const poll = setInterval(() => void refreshData(), 3000)
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => { clearInterval(poll); clearInterval(tick) }
  }, [busy])
  const hasGuideline = !!workInfo.guidelineVersion
  const canStart = t.status === 'PENDING' || t.status === 'FAILED'
  const failed = t.status === 'FAILED' ? t.runs.filter((r) => r.kind === 'PRIMARY' && r.status === 'FAILED') : []
  const run = async (fn: () => Promise<void>) => setError(await attempt(fn))

  return (
    <section aria-label="번역 실행" className="space-y-3 border-b pb-4">
      <div className="flex flex-wrap items-center gap-3">
        <Languages className="size-4 text-muted-foreground" aria-hidden />
        <span className="text-[13px] font-semibold">번역 실행</span>
        <Chip>{hasGuideline ? `기준 v${workInfo.guidelineVersion}` : '확정 기준 없음'}</Chip>
        {canStart && (
          <Button disabled={!hasGuideline} onClick={() => run(startTranslation)}>
            <Play />{t.status === 'FAILED' ? '재시도' : 'AI 번역 시작'}
          </Button>
        )}
        {canStart && !hasGuideline && <span className="text-xs text-verify">기준을 먼저 확정해 주세요</span>}
        {t.status === 'TRANSLATING' && (
          <span className="flex items-center gap-2 text-sm text-brand">
            <Loader2 className="size-4 animate-spin" aria-hidden />번역안 A·B 번역 중 · 경과 {mmss(now - new Date(t.status_changed_at).getTime())}
          </span>
        )}
        <span className="ml-auto flex items-center gap-2">
          {t.baseline_status === 'DONE' ? <Chip tone="ok">비교용 번역 있음</Chip>
            : t.baseline_status === 'RUNNING' ? <span className="flex items-center gap-2 text-sm text-brand"><Loader2 className="size-4 animate-spin" aria-hidden />비교 번역 중</span>
            : <Button variant="outline" onClick={() => run(startBaseline)}>기준 미적용 비교 번역</Button>}
        </span>
      </div>
      {t.baseline_status === 'FAILED' && <Notice tone="reject">비교 번역에 실패했습니다 · {ERROR_TYPE.CACHE_MISS}</Notice>}
      {failed.length > 0 && (
        <Notice tone="reject">
          번역 실패 · {[...new Set(failed.map((r) => `번역안 ${r.slot} (${r.model}): ${ERROR_TYPE[r.error_type ?? ''] ?? r.error_type}`))].join(' / ')}
        </Notice>
      )}
      <ErrorText msg={error} />
    </section>
  )
}
