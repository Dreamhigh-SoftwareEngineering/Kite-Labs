import { Fragment, useState } from 'react'
import { Check, ClipboardCheck, Diff, History, Undo2 } from 'lucide-react'
import { confirmGold, decide, modelLabel, useManagerReview, workInfo, type Label } from '@/api'
import { fmtTime } from '@/labels'
import { attempt, Chip, ConfirmDialog, ErrorText, GUTTER, Panel, Rail, RailSection, ScreenBar, SegNo, Sep, StatusBadge, ToggleChip, WordDiff } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'

type Filter = 'changed' | 'violations' | 'gold' | null

export default function Scr09Review({ initialLabel = 'B' }: { initialLabel?: Label }) {
  const [label, setLabel] = useState<Label>(initialLabel)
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
  const doDecide = async () => {
    const err = await attempt(() => decide(label, dialog!, dialog === 'REJECTED' ? reason : undefined))
    setError(err)
    setDialog(null)
    if (!err) setReason('')
  }
  const goldStatus = !sub || sub.gold.length === 0 ? '미출제'
    : v.goldPending > 0 ? `AI 판정 완료 · 확정 대기 ${v.goldPending}` : '최종 판정 확정'

  return (
    <div>
      <ScreenBar title={`${workInfo.title} · ${workInfo.episodeNo}화 · 제출본 검토`}>
        <div role="group" aria-label="검수자" className="flex self-stretch">
          {v.reviewers.map((r) => (
            <button key={r.label} onClick={() => { setLabel(r.label); setOpenGold(null); setError(null) }} aria-pressed={label === r.label}
              className={`border-b-2 px-3 ${label === r.label ? 'border-mark' : 'border-transparent hover:bg-muted'}`}>
              <StatusBadge status={r.status} prefix={`검수자 ${r.label} · ${r.name}`} />
            </button>
          ))}
        </div>
      </ScreenBar>

      {!sub ? (
        <div className="px-8 py-6"><p className="border-y p-8 text-center text-muted-foreground">검수자 {label}의 제출본이 아직 없습니다.</p></div>
      ) : (
        <div className="grid grid-cols-12">
          <div className="col-span-9 space-y-4 px-8 py-6">
            {/* 요약 줄 */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b pb-3 text-xs">
              <Chip>제출본 {sub.no}</Chip>
              <span className="text-muted-foreground">{fmtTime(sub.at)}</span>
              <Chip>기준 v{workInfo.guidelineVersion}</Chip>
              <Sep />
              <span className="tabular-nums">변경 문장 <b>{sub.changed}</b> / {sub.items.length}</span>
              <span className="tabular-nums">
                번역안 선택 A {Math.round((sub.choiceA / sub.items.length) * 100)}% / B {Math.round((sub.choiceB / sub.items.length) * 100)}%
                <span className="text-muted-foreground"> (참고 정보 — 품질 점수가 아닙니다)</span>
              </span>
              <Chip tone={sub.violations ? 'reject' : 'ok'}>용어 위반 {sub.violations}건</Chip>
              <Chip tone="verify">Gold: {goldStatus}</Chip>
            </div>

            {/* 차이 목록 */}
            <Panel icon={Diff} title="문장 비교" right={
              ([['changed', '변경된 문장만'], ['violations', '용어 위반만'], ['gold', '검증 문장']] as const).map(([f, t]) => (
                <ToggleChip key={f} pressed={filter === f} onClick={() => setFilter(filter === f ? null : f)}>{t}</ToggleChip>
              ))
            }>
              <Table className="table-fixed">
                <TableHeader>
                  <TableRow>
                    <TableHead className={GUTTER}>순번</TableHead><TableHead>원문</TableHead>
                    <TableHead>AI 원안 <span className="font-normal">· 번역안 A {modelLabel('A')} / B {modelLabel('B')}</span></TableHead>
                    <TableHead>제출본</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <Fragment key={r.key}>
                      <TableRow className={r.changed ? 'shadow-[inset_2px_0_0_var(--color-human)]' : ''}>
                        <TableCell className={GUTTER}><SegNo n={r.no} /></TableCell>
                        <TableCell className="space-y-1">
                          {r.gold && (
                            <button className="block" onClick={() => setOpenGold(openGold === r.key ? null : r.key)} aria-expanded={openGold === r.key}>
                              <Chip tone="verify">검증 문장</Chip>
                            </button>
                          )}
                          <p className="font-src">{r.source}</p>
                        </TableCell>
                        <TableCell>
                          <p className="font-tgt"><span className="mr-2 font-sans text-xs font-semibold text-muted-foreground" title={`번역안 ${r.choice}`}>{r.choice}</span>{r.aiText}</p>
                        </TableCell>
                        <TableCell className="space-y-1">
                          {(r.changed || r.violations.length > 0) && (
                            <div className="flex gap-1">
                              {r.changed && <Chip tone="human">수정됨</Chip>}
                              {r.violations.length > 0 && <Chip tone="reject">용어 위반 {r.violations.length}건</Chip>}
                            </div>
                          )}
                          <p><WordDiff from={r.aiText} to={r.text} /></p>
                        </TableCell>
                      </TableRow>
                      {r.gold && openGold === r.key && (
                        <TableRow className="bg-verify/5 hover:bg-verify/5">
                          <TableCell colSpan={4} className="p-4">
                            <dl className="grid grid-cols-[140px_1fr] gap-x-4 gap-y-2">
                              <dt className="text-muted-foreground">원문</dt><dd className="font-src">{r.gold.item.source}</dd>
                              <dt className="text-muted-foreground">오류 삽입 번역</dt><dd className="font-tgt">A: {r.gold.item.errorA}<br />B: {r.gold.item.errorB}</dd>
                              <dt className="text-muted-foreground">기준 번역</dt><dd className="font-tgt">{r.gold.item.reference}</dd>
                              <dt className="text-muted-foreground">확인할 오류</dt><dd>{r.gold.item.errorDescription} ({r.gold.item.errorType})</dd>
                              <dt className="text-muted-foreground">검수자 문장</dt><dd className="font-tgt">{r.text}</dd>
                              <dt className="text-muted-foreground">AI 판정</dt>
                              <dd>
                                <b>{r.gold.record.auto.verdict}</b> · 방식 {r.gold.record.auto.method}
                                <ul className="list-disc pl-5 text-muted-foreground">{r.gold.record.auto.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
                              </dd>
                              <dt className="text-muted-foreground">최종 판정</dt>
                              <dd className="flex flex-wrap items-center gap-2">
                                <b>{r.gold.record.final ?? '미확정'}</b>
                                <Button size="sm" variant="outline" onClick={() => confirmGold(label, r.key, '교정됨')}>교정됨으로 확정</Button>
                                <Button size="sm" variant="outline" onClick={() => confirmGold(label, r.key, '미교정')}>미교정으로 확정</Button>
                              </dd>
                            </dl>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  ))}
                  {rows.length === 0 && <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">해당하는 문장이 없습니다.</TableCell></TableRow>}
                </TableBody>
              </Table>
            </Panel>
          </div>

          <Rail icon={ClipboardCheck} title="검토">
            <RailSection icon={ClipboardCheck} title="검토 결정">
              {v.status === 'SUBMITTED' ? (
                <div className="space-y-2">
                  <label htmlFor="reason" className="text-xs font-medium">반려 사유</label>
                  <Textarea id="reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="반려할 때만 입력 (5–500자)" />
                  <p className="text-right text-[11px] text-muted-foreground tabular-nums">{reasonLen} / 500</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="outline" className="text-reject hover:text-reject" disabled={reasonLen < 5} onClick={() => setDialog('REJECTED')}><Undo2 />반려</Button>
                    <Button onClick={() => setDialog('APPROVED')}><Check />승인</Button>
                  </div>
                </div>
              ) : v.lastDecision ? (
                <StatusBadge status={v.status} prefix={fmtTime(v.lastDecision.at)} />
              ) : (
                <p className="text-xs text-muted-foreground">검토할 제출본이 없습니다.</p>
              )}
              <ErrorText msg={error} />
            </RailSection>

            <RailSection icon={History} title="이전 반려 사유">
              {v.rejections.length === 0 ? <p className="text-xs text-muted-foreground">없음</p> : (
                <ul className="divide-y border-y">
                  {v.rejections.map((d) => (
                    <li key={d.at} className="py-2 text-xs">
                      <div className="mb-1 text-[11px] text-muted-foreground">제출본 {d.no} · {fmtTime(d.at)}</div>
                      {d.reason}
                    </li>
                  ))}
                </ul>
              )}
            </RailSection>
          </Rail>
        </div>
      )}

      <ConfirmDialog open={dialog === 'APPROVED'} title="승인" body="승인하면 이 제출본은 변경할 수 없습니다."
        confirmLabel="승인" onCancel={() => setDialog(null)} onConfirm={doDecide} />
      <ConfirmDialog open={dialog === 'REJECTED'} title="반려" body="반려하면 검수자에게 사유가 전달되고 다시 편집할 수 있게 됩니다."
        confirmLabel="반려" onCancel={() => setDialog(null)} onConfirm={doDecide} />
    </div>
  )
}
