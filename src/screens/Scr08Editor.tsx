import { useEffect, useMemo, useState } from 'react'
import { getGlossary, saveDraft, submitTask, useReviewerTask, workInfo, type Choice, type Label } from '@/api'
import { fmtHM, fmtTime } from '@/labels'
import { normalize } from '@/lib/diff'
import { checkSentence, type Violation } from '@/lib/termCheck'
import { attempt, Chip, ConfirmDialog, ErrorText, HighlightedText, StatusBadge } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'

type Edit = { choice: Choice; text: string }

export default function Scr08Editor({ label }: { label: Label }) {
  const task = useReviewerTask(label)
  const glossary = getGlossary()
  const readOnly = task.status === 'SUBMITTED' || task.status === 'APPROVED'

  const [base, setBase] = useState<Choice | null>(task.start?.base ?? null)
  const [edits, setEdits] = useState<Edit[]>(() => task.start?.items ?? [])
  const [dirty, setDirty] = useState(false)
  const [check, setCheck] = useState<Violation[][] | null>(null)
  const [selected, setSelected] = useState(0)
  const [panel, setPanel] = useState('glossary')
  const [search, setSearch] = useState('')
  const [dialog, setDialog] = useState<null | 'confirm' | 'violations'>(null)
  const [error, setError] = useState<string | null>(null)

  // 저장하지 않은 변경이 있으면 떠날 때 브라우저 경고
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const aiText = (i: number, c: Choice) => (c === 'A' ? task.items[i].aiA : task.items[i].aiB)
  const isChanged = (i: number) => normalize(edits[i].text) !== normalize(aiText(i, edits[i].choice))
  const changedCount = edits.filter((_, i) => isChanged(i)).length
  const runCheck = () => {
    const r = task.items.map((it, i) => checkSentence(it.source, edits[i].text, glossary))
    setCheck(r)
    return r
  }
  const totalViolations = check?.reduce((n, v) => n + v.length, 0) ?? 0

  const chooseBase = (c: Choice) => {
    setBase(c)
    setEdits(task.items.map((it) => ({ choice: c, text: c === 'A' ? it.aiA : it.aiB })))
    setDirty(true)
  }
  const setText = (i: number, text: string) => {
    setEdits((e) => e.map((x, j) => (j === i ? { ...x, text } : x)))
    setDirty(true)
  }
  const switchChoice = (i: number, c: Choice) => {
    if (edits[i].choice === c) return
    if (isChanged(i) && !window.confirm('수정한 내용이 사라집니다')) return
    setEdits((e) => e.map((x, j) => (j === i ? { choice: c, text: aiText(i, c) } : x)))
    setDirty(true)
  }
  const save = () => {
    const err = attempt(() => saveDraft(label, base!, edits))
    setError(err)
    if (!err) { setDirty(false); runCheck() }
  }
  const doSubmit = () => {
    setDialog(null)
    const err = attempt(() => submitTask(label, base!, edits))
    setError(err)
    if (!err) setDirty(false)
  }
  const afterConfirm = () => {
    const empty = edits.flatMap((x, i) => (x.text.trim() ? [] : [i + 1]))
    if (empty.length) { setDialog(null); setError(`비어 있는 문장이 있습니다: ${empty.join(', ')}번`); return }
    const n = runCheck().reduce((s, v) => s + v.length, 0)
    if (n > 0) setDialog('violations')
    else doSubmit()
  }
  const jumpTo = (i: number) => {
    setSelected(i)
    document.getElementById(`item-${i}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const filteredGlossary = useMemo(
    () => glossary.filter((g) => !search || `${g.source} ${g.target}`.toLowerCase().includes(search.toLowerCase())),
    [glossary, search],
  )

  return (
    <div className="space-y-4">
      {/* 상단 바 */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-white px-4 py-3 text-sm">
        <span className="font-semibold">{workInfo.title} · {workInfo.episodeNo}화</span>
        <span>나 (검수자 {label})</span>
        <span className="text-ink/60">기준 v{workInfo.guidelineVersion}</span>
        <StatusBadge status={task.status} />
        {base && <span>수정 {changedCount} / {task.items.length}문장</span>}
        {task.savedAt && <span className="text-ink/60">마지막 임시 저장 {fmtHM(task.savedAt)}</span>}
        {!readOnly && base && (
          <div className="ml-auto flex gap-2">
            <Button variant="outline" size="sm" onClick={() => { runCheck(); setPanel('check') }}>용어 검사</Button>
            <Button variant="outline" size="sm" onClick={save}>임시 저장</Button>
            <Button size="sm" onClick={() => setDialog('confirm')}>제출</Button>
          </div>
        )}
      </div>

      {task.rejection && (
        <div role="status" className="rounded-lg border border-reject/30 bg-reject/5 px-4 py-3 text-sm text-reject">
          반려됨 · {fmtTime(task.rejection.at)} · 사유: {task.rejection.reason}
        </div>
      )}
      {task.status === 'SUBMITTED' && (
        <div role="status" className="rounded-lg border border-brand/30 bg-brand/5 px-4 py-3 text-sm text-brand">제출했습니다 · 담당자 검토 중</div>
      )}
      {task.status === 'APPROVED' && (
        <div role="status" className="rounded-lg border border-ok/30 bg-ok/5 px-4 py-3 text-sm text-ok">승인됨{task.approvedAt && ` · ${fmtTime(task.approvedAt)}`}</div>
      )}
      <ErrorText msg={error} />

      {base && (
        <div className="grid grid-cols-[1fr_1.4fr_320px] gap-4">
          <div className="col-span-2 space-y-2">
            {task.items.map((it, i) => (
              <div key={it.key} id={`item-${i}`} onClick={() => setSelected(i)}
                className={`grid grid-cols-[1fr_1.4fr] gap-4 rounded-lg border bg-white p-3 ${selected === i ? 'ring-2 ring-brand/40' : ''}`}>
                <div className="flex gap-2">
                  <span className="w-6 shrink-0 text-right text-xs text-ink/50">{it.no}</span>
                  <p className="font-src leading-relaxed">{it.source}</p>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    {(['A', 'B'] as Choice[]).map((c) => (
                      <button key={c} disabled={readOnly} onClick={() => switchChoice(i, c)} aria-pressed={edits[i].choice === c}
                        className={`rounded border px-2 py-0.5 text-xs font-semibold ${edits[i].choice === c ? 'border-ai bg-ai text-white' : 'border-ai/40 text-ai'} disabled:opacity-60`}>
                        {c}
                      </button>
                    ))}
                    {isChanged(i) && <Chip className="bg-human/10 text-human">수정됨</Chip>}
                    {check && check[i].length > 0 && <Chip className="bg-reject/10 text-reject">용어 위반 {check[i].length}</Chip>}
                  </div>
                  <Textarea value={edits[i].text} readOnly={readOnly} maxLength={2000} aria-label={`${it.no}번 번역`}
                    onChange={(e) => setText(i, e.target.value)} className="field-sizing-content min-h-0 font-tgt text-[15px]" />
                  {check && check[i].length > 0 && <p className="text-sm"><HighlightedText text={edits[i].text} violations={check[i]} /></p>}
                </div>
              </div>
            ))}
          </div>

          {/* 오른쪽 패널 */}
          <aside className="sticky top-16 h-fit rounded-lg border bg-white p-3">
            <Tabs value={panel} onValueChange={setPanel}>
              <TabsList className="w-full">
                <TabsTrigger value="glossary">용어집</TabsTrigger>
                <TabsTrigger value="other">다른 번역안</TabsTrigger>
                <TabsTrigger value="check">용어 검사</TabsTrigger>
              </TabsList>
              <TabsContent value="glossary" className="space-y-2 pt-2">
                <Input placeholder="용어 검색" value={search} onChange={(e) => setSearch(e.target.value)} />
                <ul className="divide-y text-sm">
                  {filteredGlossary.map((g) => (
                    <li key={g.source} className="py-2">
                      <div><span className="font-src">{g.source}</span> → <span className="font-tgt font-semibold">{g.target}</span></div>
                      {g.forbidden.length > 0 && <div className="text-xs text-reject">금지: {g.forbidden.join(', ')}</div>}
                    </li>
                  ))}
                </ul>
              </TabsContent>
              <TabsContent value="other" className="space-y-2 pt-2 text-sm">
                {(() => {
                  const other: Choice = edits[selected].choice === 'A' ? 'B' : 'A'
                  return (
                    <>
                      <p className="text-ink/60">{task.items[selected].no}번 · 번역안 {other}</p>
                      <p className="font-tgt">{aiText(selected, other)}</p>
                      {!readOnly && <Button size="sm" variant="outline" onClick={() => setText(selected, aiText(selected, other))}>편집 칸에 복사</Button>}
                    </>
                  )
                })()}
              </TabsContent>
              <TabsContent value="check" className="pt-2 text-sm">
                {!check ? <p className="text-ink/60">[용어 검사]를 누르면 결과가 표시됩니다.</p>
                  : totalViolations === 0 ? <p className="text-ok">용어 위반이 없습니다.</p>
                  : (
                    <ul className="space-y-1">
                      {check.flatMap((vs, i) => vs.map((v, j) => (
                        <li key={`${i}-${j}`}>
                          <button className="w-full rounded px-2 py-1 text-left hover:bg-muted" onClick={() => jumpTo(i)}>
                            <span className="text-ink/50">{task.items[i].no}번 · </span>
                            {v.type === 'MISSING'
                              ? <span className="text-verify">누락: '{v.term}' → {v.target}</span>
                              : <span className="text-reject">금지 표현: '{v.found}' (→ {v.target})</span>}
                          </button>
                        </li>
                      )))}
                    </ul>
                  )}
              </TabsContent>
            </Tabs>
          </aside>
        </div>
      )}

      {/* 처음 진입: 기본 번역안 선택 */}
      <Dialog open={!base && !readOnly}>
        <DialogContent showCloseButton={false} className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>기본 번역안 선택</DialogTitle>
            <DialogDescription>선택한 번역안으로 모든 문장이 채워집니다. 문장마다 나중에 바꿀 수 있습니다.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            {(['A', 'B'] as Choice[]).map((c) => (
              <button key={c} onClick={() => chooseBase(c)} className="space-y-2 rounded-lg border p-3 text-left hover:border-ai">
                <div className="font-semibold text-ai">번역안 {c}</div>
                {task.items.slice(0, 3).map((it) => <p key={it.key} className="font-tgt text-sm">{c === 'A' ? it.aiA : it.aiB}</p>)}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog open={dialog === 'confirm'} title="제출" body="제출하면 담당자가 검토하기 전까지 수정할 수 없습니다."
        confirmLabel="제출" onCancel={() => setDialog(null)} onConfirm={afterConfirm} />
      <ConfirmDialog open={dialog === 'violations'} title="용어 위반 경고" body={`용어 위반이 ${totalViolations}건 있습니다. 그대로 제출할까요?`}
        cancelLabel="돌아가서 수정" confirmLabel="제출" onCancel={() => { setDialog(null); setPanel('check') }} onConfirm={doSubmit} />
    </div>
  )
}
