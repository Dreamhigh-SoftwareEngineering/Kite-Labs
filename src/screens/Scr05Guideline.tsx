import { useState } from 'react'
import { BookMarked, Lock, Plus, Save, Trash2 } from 'lucide-react'
import { confirmGuideline, saveGuidelineDraft, useGuidelineDraft, useWorkDetail, type DraftTerm } from '@/api'
import { fmtHM, fmtTime } from '@/labels'
import { attempt, Chip, ConfirmDialog, ErrorText, GUTTER, Notice, Panel, ScreenBar, SegNo, StatusBadge } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

type Row = { key?: string; source: string; target: string; forbidden: string }
const toRow = (t: DraftTerm): Row => ({ key: t.key, source: t.source, target: t.target, forbidden: t.forbidden.join(', ') })
const toTerm = (r: Row): DraftTerm => ({ key: r.key, source: r.source, target: r.target, forbidden: r.forbidden.split(',').map((f) => f.trim()).filter(Boolean) })

// SCR-05 기준 관리 축소판: 용어집만 (fs.md F-04). 확정 후에는 읽기 전용
export default function Scr05Guideline() {
  const w = useWorkDetail()
  const d = useGuidelineDraft()
  const [rows, setRows] = useState<Row[]>(() => d.terms.map(toRow))
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const readOnly = d.latest_version_no !== null

  const edit = (i: number, k: keyof Row, v: string) => { setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r))); setDirty(true) }
  const remove = (i: number) => { setRows((rs) => rs.filter((_, j) => j !== i)); setDirty(true) }
  const add = () => { setRows((rs) => [...rs, { source: '', target: '', forbidden: '' }]); setDirty(true) }
  const save = async () => {
    const err = await attempt(() => saveGuidelineDraft(rows.map(toTerm)))
    setError(err)
    if (!err) setDirty(false)
  }
  const doConfirm = async () => {
    setConfirm(false)
    const err = await attempt(() => confirmGuideline(rows.map(toTerm)))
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
        {!readOnly && <p className="text-xs text-muted-foreground"><Chip>안내</Chip> 확정하면 작품 상태가 '진행 중'이 되고, 담당자가 AI 번역을 시작할 수 있습니다.</p>}
      </div>

      <ConfirmDialog open={confirm} title="기준 확정" body="확정한 버전은 수정할 수 없습니다. 새 화의 번역부터 적용됩니다."
        confirmLabel="확정" onCancel={() => setConfirm(false)} onConfirm={doConfirm} />
    </div>
  )
}
