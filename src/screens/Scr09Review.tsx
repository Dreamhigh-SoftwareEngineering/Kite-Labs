import { Fragment, useState } from 'react'
import { confirmGold, decide, modelLabel, useManagerReview, workInfo, type Label } from '@/api'
import { fmtTime } from '@/labels'
import { attempt, Chip, ConfirmDialog, ErrorText, StatusBadge, WordDiff } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

type Filter = 'changed' | 'violations' | 'gold' | null

export default function Scr09Review() {
  const [label, setLabel] = useState<Label>('B')
  const v = useManagerReview(label)
  const [filter, setFilter] = useState<Filter>(null)
  const [openGold, setOpenGold] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [dialog, setDialog] = useState<null | 'APPROVED' | 'REJECTED'>(null)
  const [error, setError] = useState<string | null>(null)
  const sub = v.submission

  const rows = v.rows.filter((r) =>
    filter === 'changed' ? r.changed : filter === 'violations' ? r.violations.length > 0 : filter === 'gold' ? !!r.gold : true)
  const reasonLen = reason.trim().length
  const doDecide = () => {
    const err = attempt(() => decide(label, dialog!, dialog === 'REJECTED' ? reason : undefined))
    setError(err)
    setDialog(null)
    if (!err) setReason('')
  }
  const goldStatus = !sub || sub.gold.length === 0 ? '미출제'
    : v.goldPending > 0 ? `AI 판정 완료 · 확정 대기 ${v.goldPending}` : '최종 판정 확정'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="text-lg font-semibold">{workInfo.title} · {workInfo.episodeNo}화 · 제출본 검토</h1>
        <div className="flex gap-2">
          {v.reviewers.map((r) => (
            <button key={r.label} onClick={() => { setLabel(r.label); setOpenGold(null); setError(null) }}
              className={`rounded-md ${label === r.label ? 'ring-2 ring-brand' : ''}`} aria-pressed={label === r.label}>
              <StatusBadge status={r.status} prefix={`검수자 ${r.label} · ${r.name}`} />
            </button>
          ))}
        </div>
      </div>

      {!sub ? (
        <p className="rounded-lg border bg-white p-8 text-ink/60">검수자 {label}의 제출본이 아직 없습니다.</p>
      ) : (
        <div className="grid grid-cols-[1fr_280px] gap-4">
          <div className="space-y-4">
            {/* 요약 줄 */}
            <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg border bg-white px-4 py-2 text-sm">
              <span>제출본 {sub.no}</span>
              <span>{fmtTime(sub.at)}</span>
              <span>기준 v{workInfo.guidelineVersion}</span>
              <span>변경 문장 {sub.changed} / {sub.items.length}</span>
              <span>
                번역안 선택 A {Math.round((sub.choiceA / sub.items.length) * 100)}% / B {Math.round((sub.choiceB / sub.items.length) * 100)}%
                <span className="text-ink/50"> (참고 정보 — 품질 점수가 아닙니다)</span>
              </span>
              <span className={sub.violations ? 'text-reject' : ''}>용어 위반 {sub.violations}건</span>
              <span className="text-verify">Gold: {goldStatus}</span>
            </div>

            <div className="flex gap-2">
              {([['changed', '변경된 문장만'], ['violations', '용어 위반만'], ['gold', '검증 문장']] as const).map(([f, t]) => (
                <Button key={f} size="sm" variant={filter === f ? 'default' : 'outline'} onClick={() => setFilter(filter === f ? null : f)}>{t}</Button>
              ))}
            </div>

            {/* 차이 목록 */}
            <table className="w-full table-fixed border-separate border-spacing-0 overflow-hidden rounded-lg border bg-white text-sm">
              <thead className="bg-muted text-left text-xs text-ink/70">
                <tr><th className="w-12 p-2">순번</th><th className="p-2">원문</th><th className="p-2">AI 원안</th><th className="p-2">제출본</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <Fragment key={r.key}>
                    <tr className="align-top">
                      <td className="border-t p-2 text-ink/50">
                        {r.no}
                        {r.gold && (
                          <button className="mt-1 block" onClick={() => setOpenGold(openGold === r.key ? null : r.key)} aria-expanded={openGold === r.key}>
                            <Chip className="bg-verify/15 text-verify">검증 문장</Chip>
                          </button>
                        )}
                      </td>
                      <td className="border-t p-2 font-src">{r.source}</td>
                      <td className="border-t p-2">
                        <Chip className="mr-1 bg-brand/10 text-brand">번역안 {r.choice} · {modelLabel(r.choice)}</Chip>
                        <span className="font-tgt">{r.aiText}</span>
                      </td>
                      <td className="border-t p-2">
                        {r.changed && <Chip className="mr-1 bg-ink/10 text-ink">수정됨</Chip>}
                        <WordDiff from={r.aiText} to={r.text} />
                        {r.violations.length > 0 && <div className="mt-1 text-xs text-reject">용어 위반 {r.violations.length}건</div>}
                      </td>
                    </tr>
                    {r.gold && openGold === r.key && (
                      <tr>
                        <td colSpan={4} className="border-t bg-verify/5 p-4">
                          <dl className="grid grid-cols-[140px_1fr] gap-x-4 gap-y-1.5">
                            <dt className="text-ink/60">원문</dt><dd className="font-src">{r.gold.item.source}</dd>
                            <dt className="text-ink/60">오류 삽입 번역</dt><dd className="font-tgt">A: {r.gold.item.errorA}<br />B: {r.gold.item.errorB}</dd>
                            <dt className="text-ink/60">기준 번역</dt><dd className="font-tgt">{r.gold.item.reference}</dd>
                            <dt className="text-ink/60">확인할 오류</dt><dd>{r.gold.item.errorDescription} ({r.gold.item.errorType})</dd>
                            <dt className="text-ink/60">검수자 문장</dt><dd className="font-tgt">{r.text}</dd>
                            <dt className="text-ink/60">AI 판정</dt>
                            <dd>
                              <b>{r.gold.record.auto.verdict}</b> · 방식 {r.gold.record.auto.method}
                              <ul className="list-disc pl-5 text-ink/70">{r.gold.record.auto.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
                            </dd>
                            <dt className="text-ink/60">최종 판정</dt>
                            <dd className="flex flex-wrap items-center gap-2">
                              <b>{r.gold.record.final ?? '미확정'}</b>
                              <Button size="sm" variant="outline" onClick={() => confirmGold(label, r.key, '교정됨')}>교정됨으로 확정</Button>
                              <Button size="sm" variant="outline" onClick={() => confirmGold(label, r.key, '미교정')}>미교정으로 확정</Button>
                            </dd>
                          </dl>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
                {rows.length === 0 && <tr><td colSpan={4} className="border-t p-4 text-center text-ink/50">해당하는 문장이 없습니다.</td></tr>}
              </tbody>
            </table>

            {/* 결정 영역 */}
            <div className="rounded-lg border bg-white p-4">
              {v.status === 'SUBMITTED' ? (
                <div className="space-y-2">
                  <label htmlFor="reason" className="text-sm font-medium">반려 사유</label>
                  <Textarea id="reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="반려할 때만 입력 (5–500자)" />
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-ink/50">{reasonLen} / 500</span>
                    <div className="ml-auto flex gap-2">
                      <Button variant="outline" className="border-reject text-reject" disabled={reasonLen < 5} onClick={() => setDialog('REJECTED')}>반려</Button>
                      <Button className="bg-ok hover:bg-ok/90" onClick={() => setDialog('APPROVED')}>승인</Button>
                    </div>
                  </div>
                </div>
              ) : v.lastDecision ? (
                <StatusBadge status={v.status} prefix={fmtTime(v.lastDecision.at)} />
              ) : (
                <p className="text-sm text-ink/60">검토할 제출본이 없습니다.</p>
              )}
              <ErrorText msg={error} />
            </div>
          </div>

          <aside className="h-fit rounded-lg border bg-white p-4 text-sm">
            <h2 className="mb-2 font-semibold">이전 반려 사유</h2>
            {v.rejections.length === 0 ? <p className="text-ink/50">없음</p> : (
              <ul className="space-y-2">
                {v.rejections.map((d) => (
                  <li key={d.at}><div className="text-xs text-ink/50">제출본 {d.no} · {fmtTime(d.at)}</div>{d.reason}</li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      )}

      <ConfirmDialog open={dialog === 'APPROVED'} title="승인" body="승인하면 이 제출본은 변경할 수 없습니다."
        confirmLabel="승인" onCancel={() => setDialog(null)} onConfirm={doDecide} />
      <ConfirmDialog open={dialog === 'REJECTED'} title="반려" body="반려하면 검수자에게 사유가 전달되고 다시 편집할 수 있게 됩니다."
        confirmLabel="반려" onCancel={() => setDialog(null)} onConfirm={doDecide} />
    </div>
  )
}
