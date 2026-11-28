import { useState } from 'react'
import { Check, Pencil } from 'lucide-react'
import { finalize, reviewerName, useFinalBoard, workInfo, type FinalLine, type FinalSource, type Label } from '@/api'
import { fmtTime } from '@/labels'
import { isDisagree, normalize } from '@/lib/diff'
import { attempt, Chip, ConfirmDialog, ErrorText, StatusBadge, WordDiff } from '@/components/common'
import { Button } from '@/components/ui/button'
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
      <div className="space-y-4">
        <h1 className="text-lg font-semibold">{workInfo.title} · {workInfo.episodeNo}화 · 최종본</h1>
        <p className="flex items-center gap-2 text-sm"><StatusBadge status="FINALIZED" /> {fmtTime(f.at)} · 기준 제출본: 검수자 {f.base}</p>
        <table className="w-full rounded-lg border bg-white text-sm">
          <tbody>
            {f.lines.map((l, i) => (
              <tr key={l.segId} className="border-t align-top">
                <td className="w-10 p-2 text-ink/50">{i + 1}</td>
                <td className="p-2 font-src">{b.rows[i].source}</td>
                <td className="p-2 font-tgt">{l.text}</td>
                <td className="w-48 p-2"><Chip className={l.source === 'MANAGER' ? 'bg-human/10 text-human' : 'bg-brand/10 text-brand'}>
                  {l.source === 'MANAGER' ? '담당자 수정' : `검수자 ${l.source} · 제출본 ${l.subNo}`}</Chip></td>
              </tr>
            ))}
          </tbody>
        </table>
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
  const doFinalize = () => {
    setConfirm(false)
    const lines: FinalLine[] = b.rows.map((r) => {
      const p = picks[r.segId]
      return p.source === 'MANAGER' ? { segId: r.segId, text: p.text, source: 'MANAGER' } : { segId: r.segId, text: p.text, source: p.source, subNo: byLabel[p.source].subNo! }
    })
    setError(attempt(() => finalize(base, lines)))
  }

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">{workInfo.title} · {workInfo.episodeNo}화 · 최종본 확정</h1>
      {!ready && (
        <p role="status" className="rounded-lg border border-verify/30 bg-verify/5 px-4 py-3 text-sm text-verify">
          모든 검수자가 승인해야 확정할 수 있습니다 (승인 {b.approvedCount}/3)
        </p>
      )}

      <fieldset disabled={!ready} className="space-y-4 disabled:opacity-50">
        <div className="flex flex-wrap items-center gap-4 rounded-lg border bg-white px-4 py-3 text-sm">
          <span className="font-medium">기준 제출본</span>
          {b.approved.map((a) => (
            <label key={a.label} className="flex items-center gap-1.5">
              <input type="radio" name="base" checked={base === a.label} disabled={!a.subNo} onChange={() => changeBase(a.label)} className="accent-brand" />
              검수자 {a.label} · {reviewerName(a.label)} · 제출본 {a.subNo ?? '-'}
            </label>
          ))}
          <span className="ml-auto">
            불일치 문장 {rows.filter((r) => r.disagree).length} / {rows.length} · 채택: {Object.entries(counts).map(([s, n]) => `${sourceLabel(s as FinalSource)} ${n}`).join(', ')}
          </span>
        </div>

        <div className="flex gap-2">
          {([['all', '전체'], ['disagree', '불일치 문장만'], ['manager', '직접 수정한 문장']] as const).map(([f, t]) => (
            <Button key={f} size="sm" variant={filter === f ? 'default' : 'outline'} onClick={() => setFilter(f)}>{t}</Button>
          ))}
        </div>

        <table className="w-full table-fixed border-separate border-spacing-0 overflow-hidden rounded-lg border bg-white text-sm">
          <thead className="bg-muted text-left text-xs text-ink/70">
            <tr>
              <th className="w-20 p-2">번호</th><th className="p-2">원문</th>
              {b.approved.map((a) => <th key={a.label} className="p-2">검수자 {a.label}</th>)}
              <th className="p-2">최종</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const pick = picks[r.segId]
              return (
                <tr key={r.segId} className="align-top">
                  <td className="border-t p-2 text-ink/50">
                    {r.no}
                    {r.disagree && <Chip className="mt-1 block w-fit bg-verify/15 text-verify">불일치</Chip>}
                  </td>
                  <td className="border-t p-2 font-src">{r.source}</td>
                  {b.approved.map((a) => {
                    const t = r.texts[a.label]
                    const chosen = pick.source === a.label
                    return (
                      <td key={a.label} className="border-t p-1.5">
                        <button onClick={() => adopt(r.segId, a.label, t)} aria-pressed={chosen}
                          className={`relative w-full rounded-md border-2 p-1.5 text-left ${chosen ? 'border-brand bg-brand/5' : 'border-transparent hover:border-brand/30'}`}>
                          {chosen && <Check className="absolute top-1 right-1 size-4 text-brand" aria-label="채택됨" />}
                          {a.label !== base && normalize(t) !== normalize(r.texts[base]) ? <WordDiff from={r.texts[base]} to={t} /> : <span className="font-tgt">{t}</span>}
                        </button>
                      </td>
                    )
                  })}
                  <td className="border-t p-2">
                    {editing === r.segId ? (
                      <div className="space-y-1">
                        <Textarea value={draft} maxLength={2000} onChange={(e) => setDraft(e.target.value)} className="field-sizing-content min-h-0 font-tgt" aria-label={`${r.no}번 최종 문장`} />
                        <div className="flex gap-1">
                          <Button size="xs" onClick={() => saveEdit(r.segId)}>저장</Button>
                          <Button size="xs" variant="outline" onClick={() => setEditing(null)}>취소</Button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <p className="font-tgt">{pick.text}</p>
                        <div className="flex items-center gap-1">
                          <Chip className={pick.source === 'MANAGER' ? 'bg-human/10 text-human' : 'bg-brand/10 text-brand'}>{sourceLabel(pick.source)}</Chip>
                          <Button size="xs" variant="ghost" onClick={() => { setEditing(r.segId); setDraft(pick.text) }}><Pencil /> 직접 수정</Button>
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
              )
            })}
            {shown.length === 0 && <tr><td colSpan={6} className="border-t p-4 text-center text-ink/50">해당하는 문장이 없습니다.</td></tr>}
          </tbody>
        </table>

        <div className="flex items-center justify-end gap-3">
          <ErrorText msg={error} />
          <Button onClick={() => setConfirm(true)}>최종본 확정</Button>
        </div>
      </fieldset>

      <ConfirmDialog open={confirm} title="최종본 확정" body="확정하면 수정할 수 없고, 의뢰자에게 최종본이 공개됩니다."
        confirmLabel="확정" onCancel={() => setConfirm(false)} onConfirm={doFinalize} />
    </div>
  )
}
