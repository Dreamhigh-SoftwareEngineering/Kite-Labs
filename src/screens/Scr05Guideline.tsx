import { useState } from 'react'
import { BookMarked, Feather, FileText, Lock, Plus, Save, Trash2 } from 'lucide-react'
import { confirmGuideline, saveGuidelineDraft, useGuidelineDraft, useWorkDetail, type DraftTerm, type Persona, type StyleGuide } from '@/api'
import { fmtHM, fmtTime } from '@/labels'
import { attempt, Chip, ConfirmDialog, ErrorText, GUTTER, Notice, Panel, ScreenBar, SegNo, StatusBadge } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

type Row = { key?: string; source: string; target: string; forbidden: string }
const toRow = (t: DraftTerm): Row => ({ key: t.key, source: t.source, target: t.target, forbidden: t.forbidden.join(', ') })
const toTerm = (r: Row): DraftTerm => ({ key: r.key, source: r.source, target: r.target, forbidden: r.forbidden.split(',').map((f) => f.trim()).filter(Boolean) })

// SCR-05 기준 관리: 용어집 + 문체 지침(문체·어조, 인물별 말투). 확정 후에는 읽기 전용
export default function Scr05Guideline() {
  const w = useWorkDetail()
  const d = useGuidelineDraft()
  const [rows, setRows] = useState<Row[]>(() => d.terms.map(toRow))
  const [styleNote, setStyleNote] = useState(d.style_note)
  const [personas, setPersonas] = useState<Persona[]>(d.personas)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const readOnly = d.latest_version_no !== null

  const edit = (i: number, k: keyof Row, v: string) => { setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r))); setDirty(true) }
  const remove = (i: number) => { setRows((rs) => rs.filter((_, j) => j !== i)); setDirty(true) }
  const add = () => { setRows((rs) => [...rs, { source: '', target: '', forbidden: '' }]); setDirty(true) }
  const style = (): StyleGuide => ({ style_note: styleNote, personas })
  const editPersona = (i: number, k: keyof Persona, v: string) => { setPersonas((ps) => ps.map((x, j) => (j === i ? { ...x, [k]: v } : x))); setDirty(true) }
  const save = async () => {
    const err = await attempt(() => saveGuidelineDraft(rows.map(toTerm), style()))
    setError(err)
    if (!err) setDirty(false)
  }
  const doConfirm = async () => {
    setConfirm(false)
    const err = await attempt(() => confirmGuideline(rows.map(toTerm), style()))
    setError(err)
    if (!err) setDirty(false)
  }

  return (
    <div>
      <ScreenBar title={`${w.title} · 기준 관리`}
        actions={!readOnly && (
          <>
            <ErrorText msg={error} />
            <Button variant="outline" onClick={save}><Save className="text-muted-foreground" />초안 저장</Button>
            <Button onClick={() => setConfirm(true)}><Lock />기준 확정</Button>
          </>
        )}>
        <StatusBadge status={w.status} />
        <span className="text-xs text-muted-foreground">
          {readOnly ? `확정 v${d.latest_version_no} · ${fmtTime(d.confirmed_at!)}`
            : `작성 중 초안${d.updated_at ? ` · 마지막 저장 ${fmtHM(d.updated_at)}` : ''}${dirty ? ' · 저장하지 않은 변경 있음' : ''}`}
        </span>
      </ScreenBar>

      <div className="space-y-4 px-8 py-6">
        {readOnly && <Notice tone="ok">번역 기준 v{d.latest_version_no}가 확정되었습니다. 확정한 버전은 수정할 수 없습니다.</Notice>}
        <Panel icon={BookMarked} title={`용어집 (${rows.length})`}
          right={!readOnly && <Button size="sm" variant="outline" onClick={add}><Plus />용어 추가</Button>}>
          {rows.length === 0 ? (
            <p className="px-4 py-6 text-muted-foreground">등록된 용어가 없습니다. 번역이 갈리기 쉬운 고유명사·능력명부터 등록하세요.</p>
          ) : (
            <Table className="table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead className={GUTTER}>번호</TableHead>
                  <TableHead className="w-1/4">원문 용어</TableHead><TableHead className="w-1/4">정해진 번역</TableHead>
                  <TableHead>금지 표현 {!readOnly && <span className="font-normal">(쉼표로 구분)</span>}</TableHead>
                  {!readOnly && <TableHead className="w-20" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r, i) => (
                  <TableRow key={r.key ?? `new-${i}`}>
                    <TableCell className={GUTTER}><SegNo n={i + 1} /></TableCell>
                    {readOnly ? (
                      <>
                        <TableCell className="font-src">{r.source}</TableCell>
                        <TableCell className="font-tgt">{r.target}</TableCell>
                        <TableCell className="font-tgt text-reject">{r.forbidden || <span className="text-muted-foreground">—</span>}</TableCell>
                      </>
                    ) : (
                      <>
                        <TableCell><Input aria-label={`${i + 1}번 원문 용어`} className="font-src" maxLength={50} value={r.source} onChange={(e) => edit(i, 'source', e.target.value)} /></TableCell>
                        <TableCell><Input aria-label={`${i + 1}번 정해진 번역`} className="font-tgt" maxLength={100} value={r.target} onChange={(e) => edit(i, 'target', e.target.value)} /></TableCell>
                        <TableCell><Input aria-label={`${i + 1}번 금지 표현`} className="font-tgt" value={r.forbidden} onChange={(e) => edit(i, 'forbidden', e.target.value)} /></TableCell>
                        <TableCell><Button size="sm" variant="outline" aria-label={`${i + 1}번 삭제`} onClick={() => remove(i)}><Trash2 /></Button></TableCell>
                      </>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>
        <Panel icon={Feather} title="문체 지침"
          right={!readOnly && <Button size="sm" variant="outline" onClick={() => { setPersonas((ps) => [...ps, { name: '', voice: '' }]); setDirty(true) }}><Plus />인물 추가</Button>}>
          <div className="space-y-4 px-4 py-4">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold">문체·어조</p>
              {readOnly ? (
                <p className="whitespace-pre-wrap">{styleNote || <span className="text-muted-foreground">등록된 지침이 없습니다.</span>}</p>
              ) : (
                <>
                  <Textarea aria-label="문체·어조" className="min-h-20" maxLength={1000} value={styleNote}
                    placeholder="예: 건조하고 절제된 3인칭 서술. 문장을 짧게 끊고 감정을 직접 설명하지 않는다."
                    onChange={(e) => { setStyleNote(e.target.value); setDirty(true) }} />
                  <p className="text-right text-[11px] text-muted-foreground">{styleNote.length} / 1,000</p>
                </>
              )}
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-semibold">인물별 말투 ({personas.length})</p>
              {personas.length === 0 ? (
                <p className="text-muted-foreground">등록된 인물이 없습니다.{!readOnly && ' 말투가 뚜렷한 인물부터 등록하세요.'}</p>
              ) : readOnly ? (
                <ul className="divide-y border-y">
                  {personas.map((x) => (
                    <li key={x.name} className="flex gap-4 py-2"><span className="w-32 shrink-0 font-src font-semibold">{x.name}</span><span>{x.voice}</span></li>
                  ))}
                </ul>
              ) : (
                <ul className="space-y-2">
                  {personas.map((x, i) => (
                    <li key={i} className="flex gap-2">
                      <Input aria-label={`${i + 1}번 인물 이름`} className="w-40 shrink-0 font-src" maxLength={50} placeholder="인물 이름" value={x.name} onChange={(e) => editPersona(i, 'name', e.target.value)} />
                      <Input aria-label={`${i + 1}번 인물 말투`} maxLength={300} placeholder="말투와 번역 방향" value={x.voice} onChange={(e) => editPersona(i, 'voice', e.target.value)} />
                      <Button size="sm" variant="outline" aria-label={`${i + 1}번 인물 삭제`} onClick={() => { setPersonas((ps) => ps.filter((_, j) => j !== i)); setDirty(true) }}><Trash2 /></Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Panel>
        {(d.description || d.materials) && (
          <Panel icon={FileText} title="의뢰자가 등록한 작품 자료 (참고)">
            <div className="space-y-3 px-4 py-4 text-muted-foreground">
              {d.description && <p className="whitespace-pre-wrap"><span className="mr-2 text-xs font-semibold text-ink">작품 소개</span>{d.description}</p>}
              {d.materials && <p className="whitespace-pre-wrap"><span className="mr-2 text-xs font-semibold text-ink">작품 자료</span>{d.materials}</p>}
            </div>
          </Panel>
        )}
        {!readOnly && <p className="text-xs text-muted-foreground"><Chip>안내</Chip> 확정하면 작품 상태가 '진행 중'이 되고, 담당자가 AI 번역을 시작할 수 있습니다.</p>}
      </div>

      <ConfirmDialog open={confirm} title="기준 확정" body="확정한 버전은 수정할 수 없습니다. 새 화의 번역부터 적용됩니다."
        confirmLabel="확정" onCancel={() => setConfirm(false)} onConfirm={doConfirm} />
    </div>
  )
}
