import { useEffect, useMemo, useState } from 'react'
import { BookOpen, Bookmark, Feather, FlaskConical, Check, ClipboardPaste, CloudCheck, Diff, FilePenLine, GitCompareArrows, Languages, ListChecks, Save, Search, SpellCheck } from 'lucide-react'
import { demoEdits, getGlossary, getStyleGuide, saveDraft, submitTask, useReviewerTask, workInfo, type Choice, type Label } from '@/api'
import { fmtHM, fmtTime } from '@/labels'
import { normalize } from '@/lib/diff'
import { checkSentence, type Violation } from '@/lib/termCheck'
import { attempt, Chip, ConfirmDialog, ErrorText, HighlightedText, Notice, PaneHead, Rail, RailSection, rowMark, ScreenBar, Segmented, SegNo, Sep, StatusBadge, WordDiff } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

type Edit = { choice: Choice; text: string }

export default function Scr08Editor({ label }: { label: Label }) {
  const task = useReviewerTask(label)
  const glossary = getGlossary()
  const styleGuide = getStyleGuide()
  const readOnly = task.status === 'SUBMITTED' || task.status === 'APPROVED'

  const [base, setBase] = useState<Choice | null>(task.start?.base ?? null)
  const [edits, setEdits] = useState<Edit[]>(() => task.start?.items ?? [])
  const [dirty, setDirty] = useState(false)
  const [check, setCheck] = useState<Violation[][] | null>(null)
  const [selected, setSelected] = useState(0)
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
  // 데모 전용: 준비된 A·C 수정으로 편집 칸을 채운다 (Gold 항목은 그대로). 제출은 사람이 누른다
  const prepared = demoEdits(label, task.items.map((it) => it.source))
  const loadPrepared = () => {
    setEdits((e) => e.map((x, i) => prepared?.[i] ?? x))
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
  const save = async () => {
    const err = await attempt(() => saveDraft(label, base!, edits))
    setError(err)
    if (!err) { setDirty(false); runCheck() }
  }
  const doSubmit = async () => {
    setDialog(null)
    const err = await attempt(() => submitTask(label, base!, edits))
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

  const showCheck = () => document.getElementById('check-panel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  const hitTerms = new Set((check?.[selected] ?? []).map((v) => v.term))

  return (
    <div>
      <ScreenBar title={`${workInfo.title} · ${workInfo.episodeNo}화`}
        actions={!readOnly && base && (
          <>
            {prepared && <Button variant="outline" onClick={loadPrepared}><FlaskConical className="text-muted-foreground" />데모: 준비된 수정 불러오기</Button>}
            <Button variant="outline" onClick={() => { runCheck(); showCheck() }}>
              <SpellCheck className="text-muted-foreground" />용어 검사
              {check && totalViolations > 0 && <Chip tone="verify">{totalViolations}</Chip>}
            </Button>
            <Button variant="outline" onClick={save}><Save className="text-muted-foreground" />임시 저장</Button>
            <Button className="px-4" onClick={() => setDialog('confirm')}><Check />제출</Button>
          </>
        )}>
        <span className="text-muted-foreground">나 (검수자 {label})</span>
        <Chip>기준 v{workInfo.guidelineVersion}</Chip>
        <StatusBadge status={task.status} />
        {base && (
          <>
            <Sep />
            <span className="flex items-center gap-2 text-xs font-medium tabular-nums">
              수정 {changedCount} / {task.items.length}문장
              <span className="h-1.5 w-20 overflow-hidden border bg-background">
                <span className="block h-full bg-brand" style={{ width: `${(changedCount / task.items.length) * 100}%` }} />
              </span>
            </span>
          </>
        )}
        {task.savedAt && <span className="flex items-center gap-1 text-[11px] text-muted-foreground"><CloudCheck className="size-4" />마지막 임시 저장 {fmtHM(task.savedAt)}</span>}
      </ScreenBar>

      {(task.rejection || task.status === 'SUBMITTED' || task.status === 'APPROVED' || error) && (
        <div className="space-y-2 border-b px-8 py-2">
          {task.rejection && <Notice tone="reject">반려됨 · {fmtTime(task.rejection.at)} · 사유: {task.rejection.reason}</Notice>}
          {task.status === 'SUBMITTED' && <Notice tone="brand">제출했습니다 · 담당자 검토 중</Notice>}
          {task.status === 'APPROVED' && <Notice tone="ok">승인됨{task.approvedAt && ` · ${fmtTime(task.approvedAt)}`}</Notice>}
          <ErrorText msg={error} />
        </div>
      )}

      {base && (
        <div className="grid grid-cols-12">
          {/* 원문 | 번역 편집: 한 행, 왼쪽 48px 여백 줄 번호 */}
          <div className="col-span-9 pb-3 pl-4">
            <div className="grid grid-cols-[48px_4fr_5fr_88px] border-b">
              <span />
              <PaneHead icon={Languages} className="border-b-0 px-3">원문 ({task.items.length}문장)</PaneHead>
              <PaneHead icon={FilePenLine} className="border-b-0 px-3">번역문 (편집 중) <span className="font-normal text-muted-foreground">· 번역안 A / B</span></PaneHead>
            </div>
            {task.items.map((it, i) => {
              const sel = selected === i
              const vs = check?.[i] ?? []
              return (
                <div key={it.key} id={`item-${i}`} onClick={() => setSelected(i)}
                  className={`grid grid-cols-[48px_4fr_5fr_88px] border-b ${rowMark(sel)}`}>
                  <span className="pt-4 pl-4"><SegNo n={it.no} active={sel} /></span>
                  <p className="px-3 py-3 font-src text-read">{it.source}</p>
                  <div className="space-y-2 px-1 pt-[3px] pb-3">
                    <Textarea value={edits[i].text} readOnly={readOnly} maxLength={2000} aria-label={`${it.no}번 번역`}
                      onChange={(e) => setText(i, e.target.value)}
                      className="field-sizing-content min-h-0 resize-none border-transparent bg-transparent px-2 font-tgt text-read md:text-read focus-visible:border-ink focus-visible:bg-card focus-visible:ring-0" />
                    {vs.length > 0 && (
                      <div className="space-y-1 border-t pt-2 text-[13px]">
                        <p><HighlightedText text={edits[i].text} violations={vs} /></p>
                        {sel && vs.map((v, j) => (
                          <p key={j} className="flex items-start gap-2">
                            <Chip tone="verify" className="mt-0.5">주의</Chip>
                            <span>
                              {v.type === 'MISSING'
                                ? <><b>'{v.term}'</b> <span className="text-muted-foreground">→ 정해진 번역</span> <b className="font-tgt">'{v.target}'</b> <span className="text-muted-foreground">누락</span></>
                                : <><span className="text-muted-foreground">금지 표현</span> <b className="text-reject">'{v.found}'</b> <span className="text-muted-foreground">→</span> <b className="font-tgt">'{v.target}'</b></>}
                            </span>
                          </p>
                        ))}
                      </div>
                    )}
                    {sel && isChanged(i) && (
                      <details className="border-t px-2 pt-2">
                        <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-semibold text-muted-foreground hover:text-ink">
                          <Diff className="size-4" />변경 보기
                          <span className="font-normal">· 번역안 {edits[i].choice} → 현재 편집본</span>
                        </summary>
                        <p className="mt-1 leading-[1.7]"><WordDiff from={aiText(i, edits[i].choice)} to={edits[i].text} /></p>
                      </details>
                    )}
                  </div>
                  <div className="flex flex-col items-start gap-1.5 pt-3.5 pr-2">
                    <Segmented label="번역안" disabled={readOnly} value={edits[i].choice} onChange={(c) => switchChoice(i, c)}
                      options={(["A", "B"] as Choice[]).map((c) => ({ id: c, label: c }))} />
                    {isChanged(i) && <Chip tone="human">수정됨</Chip>}
                    {vs.length > 0 && <Chip tone="reject">용어 위반 {vs.length}</Chip>}
                  </div>
                </div>
              )
            })}
          </div>

          <Rail icon={BookOpen} title="참조 및 검사">
            {(styleGuide.style_note || styleGuide.personas.length > 0) && (
              <RailSection icon={Feather} title="문체 지침" right={`인물 ${styleGuide.personas.length}명`}>
                {styleGuide.style_note && <p className="mb-2 text-xs leading-[1.6] whitespace-pre-wrap">{styleGuide.style_note}</p>}
                <ul className="divide-y border-y">
                  {styleGuide.personas.map((x) => (
                    <li key={x.name} className="px-1 py-2 text-xs"><span className="font-src font-semibold">{x.name}</span><p className="mt-0.5 text-muted-foreground">{x.voice}</p></li>
                  ))}
                </ul>
              </RailSection>
            )}
            <RailSection icon={Bookmark} title="용어집" right={`${glossary.length}개`}>
              <div className="relative mb-2">
                <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input className="pl-8" placeholder="용어 검색" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <ul className="max-h-72 divide-y overflow-y-auto border-y">
                {filteredGlossary.map((g) => {
                  const hit = hitTerms.has(g.source)
                  return (
                    <li key={g.source} className={`px-1 py-2 text-xs ${hit ? 'bg-verify/5' : ''}`}>
                      <div className="flex items-center gap-1.5 font-semibold">
                        <span className="font-src">{g.source}</span><span className="text-muted-foreground">→</span><span className="font-tgt">{g.target}</span>
                      </div>
                      {g.forbidden.length > 0 && <div className="mt-0.5 text-[11px] text-muted-foreground">금지: <span className="text-reject">{g.forbidden.join(', ')}</span></div>}
                      {hit && <Chip tone="verify" className="mt-1">{task.items[selected].no}번 문장 검출</Chip>}
                    </li>
                  )
                })}
              </ul>
            </RailSection>

            <RailSection icon={GitCompareArrows} title="다른 번역안">
              {(() => {
                const other: Choice = edits[selected].choice === 'A' ? 'B' : 'A'
                return (
                  <>
                    <div className="mb-2">
                      <p className="mb-1 text-[11px] font-semibold">{task.items[selected].no}번 문장 · 번역안 {other}</p>
                      <p className="font-tgt text-[13px] leading-[1.6] text-muted-foreground italic">{aiText(selected, other)}</p>
                    </div>
                    {!readOnly && <Button className="w-full" variant="outline" size="sm" onClick={() => setText(selected, aiText(selected, other))}><ClipboardPaste className="text-muted-foreground" />편집 칸에 복사</Button>}
                  </>
                )
              })()}
            </RailSection>

            <RailSection id="check-panel" icon={ListChecks} title={`용어 검사 결과${check ? ` (${totalViolations})` : ''}`}
              right={check && totalViolations > 0 && <Chip tone="reject">위반 {totalViolations}건</Chip>}>
              {!check ? <p className="text-xs text-muted-foreground">[용어 검사]를 누르면 결과가 표시됩니다.</p>
                : totalViolations === 0 ? <p className="text-xs text-ok">용어 위반이 없습니다.</p>
                : (
                  <ul className="divide-y border-y">
                    {check.flatMap((vs, i) => vs.map((v, j) => (
                      <li key={`${i}-${j}`}>
                        <button className="w-full space-y-1 px-1 py-2 text-left text-xs hover:bg-muted" onClick={() => jumpTo(i)}>
                          <Chip tone="reject">{task.items[i].no}번 문장</Chip>
                          <span className="block">
                            {v.type === 'MISSING'
                              ? <span className="text-verify">누락: '{v.term}' → {v.target}</span>
                              : <span className="text-reject">금지 표현: '{v.found}' (→ {v.target})</span>}
                          </span>
                        </button>
                      </li>
                    )))}
                  </ul>
                )}
            </RailSection>
          </Rail>
        </div>
      )}

      {/* 처음 진입: 기본 번역안 선택 */}
      <Dialog open={!base && !readOnly}>
        <DialogContent showCloseButton={false} className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>기본 번역안 선택</DialogTitle>
            <DialogDescription>선택한 번역안으로 모든 문장이 채워집니다. 문장마다 나중에 바꿀 수 있습니다.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4">
            {(['A', 'B'] as Choice[]).map((c) => (
              <button key={c} onClick={() => chooseBase(c)} className="space-y-2 rounded-sm border p-4 text-left hover:border-ink hover:bg-muted">
                <div className="font-semibold text-brand">번역안 {c}</div>
                {task.items.slice(0, 3).map((it) => <p key={it.key} className="font-tgt">{c === 'A' ? it.aiA : it.aiB}</p>)}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog open={dialog === 'confirm'} title="제출" body="제출하면 담당자가 검토하기 전까지 수정할 수 없습니다."
        confirmLabel="제출" onCancel={() => setDialog(null)} onConfirm={afterConfirm} />
      <ConfirmDialog open={dialog === 'violations'} title="용어 위반 경고" body={`용어 위반이 ${totalViolations}건 있습니다. 그대로 제출할까요?`}
        cancelLabel="돌아가서 수정" confirmLabel="제출" onCancel={() => { setDialog(null); showCheck() }} onConfirm={doSubmit} />
    </div>
  )
}
