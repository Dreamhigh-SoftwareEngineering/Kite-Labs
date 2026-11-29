import { useState } from 'react'
import { Check, Columns3, FileCheck2, Lock, Pencil } from 'lucide-react'
import { finalize, reviewerName, useFinalBoard, workInfo, type FinalLine, type FinalSource, type Label } from '@/api'
import { fmtTime } from '@/labels'
import { isDisagree, normalize } from '@/lib/diff'
import { attempt, Chip, ConfirmDialog, ErrorText, GUTTER, Notice, Panel, ScreenBar, SegNo, Sep, StatusBadge, ToggleChip, WordDiff } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'

type Filter = 'all' | 'disagree' | 'manager'
type Pick = { source: FinalSource; text: string }

const sourceLabel = (s: FinalSource) => (s === 'MANAGER' ? '담당자 수정' : s)

export default function Scr10Final() {
  const b = useFinalBoard()
  const byLabel = Object.fromEntries(b.approved.map((a) => [a.label, a])) as Record<Label, (typeof b.approved)[number]>
  const [base, setBase] = useState<Label>('A')
  const initPicks = (l: Label) => Object.fromEntries(b.rows.map((r) => [r.segId, { source: l, text: byLabel[l].texts[r.segId] ?? '' }])) as Record<number, Pick>
  const [picks, setPicks] = useState<Record<number, Pick>>(() => initPicks('A'))
  const [editing, setEditing] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 확정 후에는 저장된 최종본을 읽기 전용으로 보여 준다
  if (b.final) {
    const f = b.final
    return (
      <div>
        <ScreenBar title={`${workInfo.title} · ${workInfo.episodeNo}화 · 최종본`}>
          <StatusBadge status="FINALIZED" />
          <span className="text-xs text-muted-foreground">{fmtTime(f.at)} · 기준 제출본: 검수자 {f.base}</span>
        </ScreenBar>
        <div className="px-8 py-6">
          <Panel icon={FileCheck2} title={`최종본 (${f.lines.length}문장)`}>
            <Table className="table-fixed">
              <TableHeader>
                <TableRow><TableHead className={GUTTER}>번호</TableHead><TableHead>원문</TableHead><TableHead>최종 번역</TableHead><TableHead className="w-48">출처</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {f.lines.map((l, i) => (
                  <TableRow key={l.segId}>
                    <TableCell className={GUTTER}><SegNo n={i + 1} /></TableCell>
                    <TableCell className="font-src">{b.rows[i].source}</TableCell>
                    <TableCell className="font-tgt">{l.text}</TableCell>
                    <TableCell>
                      <Chip tone={l.source === 'MANAGER' ? 'human' : 'brand'}>
                        {l.source === 'MANAGER' ? '담당자 수정' : `검수자 ${l.source} · 제출본 ${l.subNo}`}
                      </Chip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>
        </div>
      </div>
    )
  }

  const ready = b.episodeStatus === 'APPROVED_ALL'
  const rows = b.rows.map((r) => {
    const texts = Object.fromEntries(b.approved.map((a) => [a.label, a.texts[r.segId] ?? ''])) as Record<Label, string>
    return { ...r, texts, disagree: ready && isDisagree(Object.values(texts)) }
  })
  const shown = rows.filter((r) => filter === 'disagree' ? r.disagree : filter === 'manager' ? picks[r.segId].source === 'MANAGER' : true)
  const counts: Record<string, number> = {}
  Object.values(picks).forEach((p) => { counts[p.source] = (counts[p.source] ?? 0) + 1 })
  const hasManagerEdits = Object.values(picks).some((p) => p.source === 'MANAGER')

  const changeBase = (l: Label) => {
    if (hasManagerEdits && !window.confirm('직접 수정한 문장도 기준 제출본으로 초기화됩니다. 계속할까요?')) return
    setBase(l)
    setPicks(initPicks(l))
  }
  const adopt = (segId: number, l: Label, text: string) => setPicks((p) => ({ ...p, [segId]: { source: l, text } }))
  const saveEdit = (segId: number) => {
    const t = draft.trim()
    if (!t || t.length > 2000) { setError('문장은 1자 이상 2,000자 이하여야 합니다'); return }
    setError(null)
    // 채택된 텍스트와 같으면 출처를 바꾸지 않는다
    if (normalize(t) !== normalize(picks[segId].text)) setPicks((p) => ({ ...p, [segId]: { source: 'MANAGER', text: t } }))
    setEditing(null)
  }
  const doFinalize = async () => {
    setConfirm(false)
    const lines: FinalLine[] = b.rows.map((r) => {
      const p = picks[r.segId]
      return p.source === 'MANAGER' ? { segId: r.segId, text: p.text, source: 'MANAGER' } : { segId: r.segId, text: p.text, source: p.source, subNo: byLabel[p.source].subNo! }
    })
    setError(await attempt(() => finalize(base, lines)))
  }

  return (
    <div>
      <ScreenBar title={`${workInfo.title} · ${workInfo.episodeNo}화 · 최종본 확정`}
        actions={<><ErrorText msg={error} /><Button className="px-4" disabled={!ready} onClick={() => setConfirm(true)}><Lock />최종본 확정</Button></>}>
        <StatusBadge status={b.episodeStatus} />
        <Sep />
        <span className="text-xs tabular-nums">
          불일치 문장 <b>{rows.filter((r) => r.disagree).length}</b> / {rows.length}
          <span className="text-muted-foreground"> · 채택: {Object.entries(counts).map(([s, n]) => `${sourceLabel(s as FinalSource)} ${n}`).join(', ')}</span>
        </span>
      </ScreenBar>

      <div className="space-y-4 px-8 py-6">
        {!ready && <Notice tone="verify">모든 검수자가 승인해야 확정할 수 있습니다 (승인 {b.approvedCount}/3)</Notice>}

        <fieldset disabled={!ready} className="space-y-4 disabled:opacity-50">
          <div className="flex flex-wrap items-center gap-4 border-b pb-3 text-xs">
            <span className="font-semibold">기준 제출본</span>
            {b.approved.map((a) => (
              <label key={a.label} className={`flex items-center gap-2 ${base === a.label ? 'font-semibold text-ink' : 'text-muted-foreground'}`}>
                <input type="radio" name="base" checked={base === a.label} disabled={!a.subNo} onChange={() => changeBase(a.label)} className="accent-ink" />
                검수자 {a.label} · {reviewerName(a.label)} · 제출본 {a.subNo ?? '-'}
              </label>
            ))}
          </div>

          <Panel icon={Columns3} title="3인 비교" right={
            ([['all', '전체'], ['disagree', '불일치 문장만'], ['manager', '직접 수정한 문장']] as const).map(([f, t]) => (
              <ToggleChip key={f} pressed={filter === f} onClick={() => setFilter(f)}>{t}</ToggleChip>
            ))
          }>
            <Table className="table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead className={GUTTER}>번호</TableHead><TableHead>원문</TableHead>
                  {b.approved.map((a) => <TableHead key={a.label}>검수자 {a.label}</TableHead>)}
                  <TableHead>최종</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((r) => {
                  const pick = picks[r.segId]
                  const tone = r.disagree ? '' : 'text-dim'
                  // 최종 열: 직접 수정했거나 기준과 다른 검수자 것을 채택한 행만 본문색
                  const finalTone = pick.source === 'MANAGER' || pick.source !== base ? '' : 'text-dim'
                  return (
                    <TableRow key={r.segId} className="group">
                      <TableCell className={GUTTER}><SegNo n={r.no} /></TableCell>
                      <TableCell className="space-y-1">
                        {r.disagree && <Chip tone="verify">불일치</Chip>}
                        <p className="font-src">{r.source}</p>
                      </TableCell>
                      {b.approved.map((a) => {
                        const t = r.texts[a.label]
                        const chosen = pick.source === a.label
                        // 단어 차이는 '불일치 문장만' 필터를 켰을 때나 행에 마우스를 올렸을 때만 보인다
                        const diff = a.label !== base && normalize(t) !== normalize(r.texts[base])
                        return (
                          <TableCell key={a.label} className={`px-2 ${tone}`}>
                            <button onClick={() => adopt(r.segId, a.label, t)} aria-pressed={chosen}
                              className={`relative w-full rounded-sm p-2 pr-6 text-left ${chosen ? 'bg-picked' : 'hover:bg-muted'}`}>
                              {chosen && <Check className="absolute top-2.5 right-2 size-3.5 text-brand" aria-label="채택됨" />}
                              {diff ? (
                                <>
                                  <span className={filter === 'disagree' ? '' : 'hidden group-hover:inline'}><WordDiff from={r.texts[base]} to={t} /></span>
                                  <span className={`font-tgt ${filter === 'disagree' ? 'hidden' : 'group-hover:hidden'}`}>{t}</span>
                                </>
                              ) : <span className="font-tgt">{t}</span>}
                            </button>
                          </TableCell>
                        )
                      })}
                      <TableCell>
                        {editing === r.segId ? (
                          <div className="space-y-2">
                            <Textarea value={draft} maxLength={2000} onChange={(e) => setDraft(e.target.value)} className="field-sizing-content min-h-0 resize-none font-tgt focus-visible:border-ink focus-visible:ring-0" aria-label={`${r.no}번 최종 문장`} />
                            <div className="flex gap-1">
                              <Button size="xs" onClick={() => saveEdit(r.segId)}>저장</Button>
                              <Button size="xs" variant="outline" onClick={() => setEditing(null)}>취소</Button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <p className={`font-tgt ${finalTone}`}>{pick.text}</p>
                            <div className="flex items-center gap-1">
                              <Chip tone={pick.source === 'MANAGER' ? 'human' : 'brand'}>{sourceLabel(pick.source)}</Chip>
                              <Button size="xs" variant="outline" onClick={() => { setEditing(r.segId); setDraft(pick.text) }}><Pencil /> 직접 수정</Button>
                            </div>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
                {shown.length === 0 && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">해당하는 문장이 없습니다.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </Panel>
        </fieldset>
      </div>

      <ConfirmDialog open={confirm} title="최종본 확정" body="확정하면 수정할 수 없고, 의뢰자에게 최종본이 공개됩니다."
        confirmLabel="확정" onCancel={() => setConfirm(false)} onConfirm={doFinalize} />
    </div>
  )
}
