import { useState } from 'react'
import { FileCheck2, History, LayoutList } from 'lucide-react'
import { useClientWork, workInfo } from '@/api'
import { eventText, fmtTime } from '@/labels'
import { Panel, ScreenBar, StatusBadge } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

// 의뢰자 화면: 번역 텍스트(확정본 제외)·반려 사유·검수자 실명 없음
export default function Scr03Work() {
  const w = useClientWork()
  return (
    <div>
      <ScreenBar title={workInfo.title}>
        <span className="text-muted-foreground">{workInfo.genre}</span>
        <StatusBadge status={w.workStatus} />
        <span className="text-xs text-muted-foreground">작업자 배정 완료 · 검수자 {w.tasks.length}명</span>
      </ScreenBar>
      <Scr03Progress />
    </div>
  )
}

// 진행 현황 (화 × 검수자 상태, 최종본, 타임라인). server 모드 SCR-03에서는 [진행 현황] 탭
export function Scr03Progress() {
  const w = useClientWork()
  const [showFinal, setShowFinal] = useState(false)
  const approved = w.tasks.filter((t) => t.status === 'APPROVED').length

  return (
    <div className="space-y-4 px-8 py-6">
      {/* 화 × 검수자 상태 표 */}
      <Panel icon={LayoutList} title="진행 현황">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>화</TableHead><TableHead>화 상태</TableHead>
              {w.tasks.map((t) => <TableHead key={t.label}>검수자 {t.label}</TableHead>)}
              <TableHead>검수 진행</TableHead><TableHead>최종본</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="font-medium">{workInfo.episodeNo}화</TableCell>
              <TableCell className="space-y-1"><StatusBadge status={w.episodeStatus} /><div className="text-[11px] text-muted-foreground">{fmtTime(w.episodeUpdatedAt)}</div></TableCell>
              {w.tasks.map((t) => (
                <TableCell key={t.label} className="space-y-1"><StatusBadge status={t.status} /><div className="text-[11px] text-muted-foreground">{fmtTime(t.updatedAt)}</div></TableCell>
              ))}
              <TableCell className="tabular-nums">승인 {approved}/{w.tasks.length}</TableCell>
              <TableCell>
                <Button size="sm" variant="outline" disabled={!w.final} onClick={() => setShowFinal(!showFinal)}>보기</Button>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </Panel>

      {w.final && showFinal && (
        <Panel icon={FileCheck2} title={`${workInfo.episodeNo}화 최종본`} right={
          <span className="text-xs text-muted-foreground">
            {fmtTime(w.final.at)} 확정 · 문장 {w.final.summary.total}개 · 검수자 승인본 채택 {w.final.summary.reviewer} · 담당자 수정 {w.final.summary.manager}
          </span>
        }>
          <ol className="list-decimal space-y-2 py-4 pr-6 pl-12 font-tgt text-read marker:text-xs marker:tabular-nums marker:text-muted-foreground">
            {w.final.lines.map((l, i) => <li key={i}>{l}</li>)}
          </ol>
        </Panel>
      )}

      {/* 타임라인 */}
      <Panel icon={History} title="진행 타임라인">
        {w.events.length === 0 ? <p className="p-4 text-muted-foreground">아직 기록된 진행 내역이 없습니다.</p> : (
          <ol className="p-4">
            {w.events.map((e, i) => (
              <li key={i} className="relative flex gap-4 border-l pb-4 pl-4 last:pb-0">
                <span className={`absolute top-1.5 -left-1 size-2 rounded-full ${i === 0 ? 'bg-brand' : 'bg-border'}`} />
                <time className="w-32 shrink-0 text-xs leading-5 text-muted-foreground tabular-nums">{fmtTime(e.at)}</time>
                <span>{eventText(e)}</span>
              </li>
            ))}
          </ol>
        )}
      </Panel>
    </div>
  )
}
