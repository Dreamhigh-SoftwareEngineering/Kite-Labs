import { useState } from 'react'
import { BookPlus, LibraryBig } from 'lucide-react'
import { createWork, useWorks } from '@/api'
import { fmtTime, GENRES } from '@/labels'
import { attempt, ErrorText, Panel, ScreenBar, StatusBadge } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'

// SCR-02 의뢰자 홈: 내 작품 표 + 작품 등록 (fs.md F-02)
export default function Scr02ClientHome({ onOpen }: { onOpen: (workId: number) => void }) {
  const works = useWorks()
  const [open, setOpen] = useState(false)

  return (
    <div>
      <ScreenBar title="내 작품" actions={<Button onClick={() => setOpen(true)}><BookPlus />작품 등록</Button>}>
        <span className="text-xs text-muted-foreground">작품 {works.length}개</span>
      </ScreenBar>
      <div className="px-8 py-6">
        <Panel icon={LibraryBig} title="작품 목록">
          {works.length === 0 ? (
            <p className="px-4 py-8 text-muted-foreground">등록한 작품이 없습니다. [작품 등록]으로 첫 작품을 등록하세요.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow><TableHead>제목</TableHead><TableHead>장르</TableHead><TableHead>작품 상태</TableHead><TableHead>화 수</TableHead><TableHead>확정된 화 수</TableHead><TableHead>마지막 변경</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {works.map((w) => (
                  <TableRow key={w.id} className="cursor-pointer hover:bg-muted/50" onClick={() => onOpen(w.id)}>
                    <TableCell className="font-medium">
                      <button type="button" className="text-left hover:underline" onClick={(e) => { e.stopPropagation(); onOpen(w.id) }}>{w.title}</button>
                    </TableCell>
                    <TableCell>{w.genre}</TableCell>
                    <TableCell><StatusBadge status={w.status} /></TableCell>
                    <TableCell className="tabular-nums">{w.episode_count}</TableCell>
                    <TableCell className="tabular-nums">{w.finalized_count}</TableCell>
                    <TableCell className="text-xs text-muted-foreground tabular-nums">{fmtTime(w.updated_at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>
      </div>
      <CreateWorkDialog open={open} onClose={() => setOpen(false)} />
    </div>
  )
}

const LIMITS = { title: 100, description: 1000, materials: 5000 }

function CreateWorkDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const empty = { title: '', genre: GENRES[0] as string, description: '', materials: '' }
  const [form, setForm] = useState(empty)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))
  const close = () => { setForm(empty); setError(null); onClose() }
  const submit = async () => {
    const err = await attempt(() => createWork(form))
    setError(err)
    if (!err) close()
  }
  const count = (k: keyof typeof LIMITS) => <span className="float-right text-[11px] text-muted-foreground tabular-nums">{form[k].length.toLocaleString()} / {LIMITS[k].toLocaleString()}</span>

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>작품 등록</DialogTitle>
          <DialogDescription>등록하면 담당자 1명과 검수자 3명이 자동으로 배정됩니다.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium">제목 (필수){count('title')}</span>
            <Input value={form.title} maxLength={LIMITS.title} onChange={set('title')} />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium">장르</span>
            <select value={form.genre} onChange={set('genre')}
              className="h-8 w-full rounded-sm border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ink">
              {GENRES.map((g) => <option key={g}>{g}</option>)}
            </select>
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium">설명{count('description')}</span>
            <Textarea value={form.description} maxLength={LIMITS.description} onChange={set('description')} className="min-h-16" />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium">작품 자료 (세계관·인물 소개){count('materials')}</span>
            <Textarea value={form.materials} maxLength={LIMITS.materials} onChange={set('materials')} className="min-h-20" />
          </label>
          <ErrorText msg={error} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close}>취소</Button>
          <Button disabled={!form.title.trim()} onClick={submit}>등록</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
