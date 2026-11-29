import { useRef, useState } from 'react'
import { FilePlus2, FileText, ListOrdered } from 'lucide-react'
import { addEpisode, previewEpisode, selectWork, useWorkDetail, type EpisodePreview } from '@/api'
import { attempt, ErrorText, Panel, ScreenBar, SegNo, StatusBadge, Tabs, GUTTER } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { Scr03Progress } from '@/screens/Scr03Work'

type Tab = 'EPISODES' | 'PROGRESS'

// SCR-03 작품 상세 (server 모드): [화 목록] [진행 현황]
export default function Scr03Client() {
  const w = useWorkDetail()
  const [tab, setTab] = useState<Tab>(w.episodes.length ? 'PROGRESS' : 'EPISODES')
  const openEpisode = (episodeId: number) => {
    selectWork(w.id, episodeId)
    setTab('PROGRESS')
  }

  return (
    <div>
      <ScreenBar title={w.title}>
        <span className="text-muted-foreground">{w.genre}</span>
        <StatusBadge status={w.status} />
        <span className="text-xs text-muted-foreground">{w.assigned ? `작업자 배정 완료 · 검수자 ${w.reviewer_count}명` : '배정 대기'}</span>
      </ScreenBar>
      <div className="flex h-10 border-b px-8">
        <Tabs label="작품 상세" value={tab} onChange={setTab}
          options={[{ id: 'EPISODES', label: '화 목록' }, { id: 'PROGRESS', label: '진행 현황' }]} />
      </div>
      {tab === 'EPISODES' ? <EpisodeList onOpen={openEpisode} />
        : w.episodes.length ? <Scr03Progress />
        : <p className="px-8 py-6 text-muted-foreground">아직 기록된 진행 내역이 없습니다. [화 목록]에서 화를 등록하세요.</p>}
    </div>
  )
}

function EpisodeList({ onOpen }: { onOpen: (episodeId: number) => void }) {
  const w = useWorkDetail()
  const [adding, setAdding] = useState(false)
  return (
    <div className="space-y-4 px-8 py-6">
      <Panel icon={ListOrdered} title={`화 목록 (${w.episodes.length})`}
        right={!adding && <Button size="sm" onClick={() => setAdding(true)}><FilePlus2 />화 추가</Button>}>
        {w.episodes.length === 0 ? <p className="px-4 py-6 text-muted-foreground">등록된 화가 없습니다. [화 추가]로 원문을 등록하세요.</p> : (
          <Table>
            <TableHeader>
              <TableRow><TableHead>화</TableHead><TableHead>화 제목</TableHead><TableHead>문장 수</TableHead><TableHead>화 상태</TableHead><TableHead>검수 진행</TableHead><TableHead>최종본</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {w.episodes.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="font-medium">{e.number}화</TableCell>
                  <TableCell>{e.title || <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell className="tabular-nums">{e.segment_count}</TableCell>
                  <TableCell><StatusBadge status={e.status} /></TableCell>
                  <TableCell className="tabular-nums">{e.tasks.length ? `승인 ${e.tasks.filter((t) => t.status === 'APPROVED').length}/${w.reviewer_count}` : '—'}</TableCell>
                  <TableCell><Button size="sm" variant="outline" disabled={!e.finalized} onClick={() => onOpen(e.id)}>보기</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
      {adding && <AddEpisode onClose={() => setAdding(false)} />}
    </div>
  )
}

function AddEpisode({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [preview, setPreview] = useState<{ text: string; data: EpisodePreview } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const MAX = 10000

  const readFile = async (f: File | undefined) => {
    if (!f) return
    try {
      if (!f.name.toLowerCase().endsWith('.txt')) throw new Error()
      setText(new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer()))
      setError(null)
    } catch {
      setError('UTF-8 형식의 .txt 파일만 올릴 수 있습니다')
    }
    if (file.current) file.current.value = ''
  }
  const runPreview = async () => {
    let data: EpisodePreview | null = null
    const err = await attempt(async () => { data = await previewEpisode(text) })
    setError(err)
    if (data) setPreview({ text, data })
  }
  const p = preview?.text === text ? preview.data : null // 원문을 고치면 미리보기를 다시 해야 한다
  const tooLong = p?.lines.filter((l) => l.too_long) ?? []
  const problem = !p ? null : p.count === 0 ? '원문을 입력해 주세요'
    : p.chars > p.max_chars ? `원문은 ${p.max_chars.toLocaleString()}자 이하여야 합니다 (현재 ${p.chars.toLocaleString()}자)`
    : tooLong.length ? `${tooLong[0].no}번째 줄이 ${p.line_max_chars}자를 넘습니다 (현재 ${tooLong[0].length}자)` : null
  const register = async () => {
    const err = await attempt(() => addEpisode(title, text))
    setError(err)
    if (!err) onClose()
  }

  return (
    <Panel icon={FilePlus2} title="화 추가">
      <div className="space-y-4 px-4 py-4">
        <label className="block max-w-md space-y-1.5">
          <span className="text-xs font-medium">화 제목 (선택)</span>
          <Input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-medium">원문</span>
            <span className="text-muted-foreground">한 줄이 한 문장입니다. 빈 줄은 빠집니다.</span>
            <span className={`ml-auto tabular-nums ${text.length > MAX ? 'text-reject' : 'text-muted-foreground'}`}>{text.length.toLocaleString()} / {MAX.toLocaleString()}</span>
          </div>
          <Textarea value={text} onChange={(e) => setText(e.target.value)} className="min-h-40 font-src text-read md:text-read" aria-label="원문" spellCheck={false} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={file} type="file" accept=".txt,text/plain" className="hidden" onChange={(e) => readFile(e.target.files?.[0])} />
          <Button variant="outline" onClick={() => file.current?.click()}><FileText />.txt 파일 선택</Button>
          <Button variant="outline" disabled={!text.trim()} onClick={runPreview}>미리보기</Button>
          <Button disabled={!p || !!problem} onClick={register}>등록</Button>
          <Button variant="outline" onClick={onClose}>취소</Button>
          <ErrorText msg={error ?? problem} />
        </div>
        {p && (
          <div className="border-t pt-3">
            <p className="mb-2 text-xs">분할 결과: 문장 <b className="tabular-nums">{p.count}</b>개{tooLong.length > 0 && <span className="text-reject"> · {p.line_max_chars}자 초과 {tooLong.length}줄</span>}</p>
            <ol className="max-h-72 divide-y overflow-y-auto border-y">
              {p.lines.map((l) => (
                <li key={l.no} className={`flex gap-3 py-1.5 text-[13px] ${l.too_long ? 'bg-reject/5 text-reject' : ''}`}>
                  <span className={GUTTER}><SegNo n={l.no} /></span>
                  <span className="font-src">{l.head}{l.length > 40 && '…'}</span>
                  {l.too_long && <span className="ml-auto shrink-0 pr-2 text-xs font-semibold tabular-nums">{l.length}자</span>}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </Panel>
  )
}
