import { useState } from 'react'
import { useClientWork, workInfo } from '@/api'
import { eventText, fmtTime } from '@/labels'
import { StatusBadge } from '@/components/common'
import { Button } from '@/components/ui/button'

// 의뢰자 화면: 번역 텍스트(확정본 제외)·반려 사유·검수자 실명 없음
export default function Scr03Work() {
  const w = useClientWork()
  const [showFinal, setShowFinal] = useState(false)
  const approved = w.tasks.filter((t) => t.status === 'APPROVED').length

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">{workInfo.title}</h1>
        <span className="text-sm text-ink/60">{workInfo.genre}</span>
        <StatusBadge status={w.workStatus} />
        <span className="text-sm text-ink/60">작업자 배정 완료 · 검수자 {w.tasks.length}명</span>
      </div>

      {/* 화 × 검수자 상태 표 */}
      <section className="rounded-lg border bg-white p-4">
        <h2 className="mb-2 font-semibold">진행 현황</h2>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-ink/60">
            <tr>
              <th className="py-1">화</th><th>화 상태</th>
              {w.tasks.map((t) => <th key={t.label}>검수자 {t.label}</th>)}
              <th>검수 진행</th><th>최종본</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-t align-top">
              <td className="py-2">{workInfo.episodeNo}화</td>
              <td className="py-2"><StatusBadge status={w.episodeStatus} /><div className="text-xs text-ink/50">{fmtTime(w.episodeUpdatedAt)}</div></td>
              {w.tasks.map((t) => (
                <td key={t.label} className="py-2"><StatusBadge status={t.status} /><div className="text-xs text-ink/50">{fmtTime(t.updatedAt)}</div></td>
              ))}
              <td className="py-2">승인 {approved}/{w.tasks.length}</td>
              <td className="py-2">
                <Button size="sm" variant="outline" disabled={!w.final} onClick={() => setShowFinal(!showFinal)}>보기</Button>
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      {w.final && showFinal && (
        <section className="rounded-lg border bg-white p-4">
          <h2 className="font-semibold">{workInfo.episodeNo}화 최종본</h2>
          <p className="mb-3 text-sm text-ink/60">
            {fmtTime(w.final.at)} 확정 · 문장 {w.final.summary.total}개 · 검수자 승인본 채택 {w.final.summary.reviewer} · 담당자 수정 {w.final.summary.manager}
          </p>
          <ol className="list-decimal space-y-1 pl-6 font-tgt">
            {w.final.lines.map((l, i) => <li key={i}>{l}</li>)}
          </ol>
        </section>
      )}

      {/* 타임라인 */}
      <section className="rounded-lg border bg-white p-4">
        <h2 className="mb-2 font-semibold">진행 타임라인</h2>
        {w.events.length === 0 ? <p className="text-sm text-ink/50">아직 기록된 진행 내역이 없습니다.</p> : (
          <ol className="space-y-1.5 text-sm">
            {w.events.map((e, i) => (
              <li key={i} className="flex gap-3">
                <time className="shrink-0 text-ink/50">{fmtTime(e.at)}</time>
                <span>{eventText(e)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  )
}
