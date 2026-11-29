import { BookMarked, Briefcase, ClipboardList, LayoutList } from 'lucide-react'
import { selectWork, useMyTasks, useWorkDetail, useWorks, type Label, type MyTaskRow } from '@/api'
import { fmtTime } from '@/labels'
import { Chip, Panel, ScreenBar, StatusBadge } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

export type ManagerTarget = 'GUIDE' | 'SCR06' | 'SCR09' | 'SCR10'
export type GoTo = (to: ManagerTarget, at: { workId: number; episodeId?: number; label?: Label }) => void

// SCR-11 담당자 홈: 담당 작품 + 고른 작품의 작업공간 (fs.md F-11)
export function ManagerHome({ onGo }: { onGo: GoTo }) {
  const works = useWorks()
  return (
    <div>
      <ScreenBar title="담당자 홈"><span className="text-xs text-muted-foreground">담당 작품 {works.length}개</span></ScreenBar>
      <div className="space-y-4 px-8 py-6">
        <Panel icon={Briefcase} title="담당 작품">
          {works.length === 0 ? <p className="px-4 py-6 text-muted-foreground">배정된 작품이 없습니다. 관리자가 배정하면 여기에 표시됩니다.</p> : (
            <Table>
              <TableHeader>
                <TableRow><TableHead>제목</TableHead><TableHead>작품 상태</TableHead><TableHead>검토 대기 제출본</TableHead><TableHead>승인 완료 화</TableHead><TableHead>화 수</TableHead><TableHead /></TableRow>
              </TableHeader>
              <TableBody>
                {works.map((w) => (
                  <TableRow key={w.id}>
                    <TableCell className="font-medium">{w.title}</TableCell>
                    <TableCell><StatusBadge status={w.status} /></TableCell>
                    <TableCell className="tabular-nums">{w.pending_reviews ? <Chip tone="brand">{w.pending_reviews}</Chip> : 0}</TableCell>
                    <TableCell className="tabular-nums">{w.approved_episodes ?? 0}</TableCell>
                    <TableCell className="tabular-nums">{w.episode_count}</TableCell>
                    <TableCell className="text-right"><Button size="sm" variant="outline" onClick={() => selectWork(w.id)}>작업공간</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>
        {works.length > 0 && <Workspace onGo={onGo} />}
      </div>
    </div>
  )
}

function Workspace({ onGo }: { onGo: GoTo }) {
  const w = useWorkDetail()
  const labels = w.reviewers.map((r) => r.label)
  return (
    <Panel icon={LayoutList} title={`작업공간 · ${w.title}`}
      right={<Button size="sm" variant="outline" onClick={() => onGo('GUIDE', { workId: w.id })}><BookMarked />기준 관리 {w.latest_guideline_version ? `(v${w.latest_guideline_version})` : '(미확정)'}</Button>}>
      {w.episodes.length === 0 ? <p className="px-4 py-6 text-muted-foreground">등록된 화가 없습니다. 의뢰자가 화를 등록하면 여기에 표시됩니다.</p> : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>화</TableHead><TableHead>화 상태</TableHead>
              {labels.map((l) => <TableHead key={l}>검수자 {l} · {w.reviewers.find((r) => r.label === l)?.name}</TableHead>)}
              <TableHead>바로가기</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {w.episodes.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="font-medium">{e.number}화</TableCell>
                <TableCell><StatusBadge status={e.status} /></TableCell>
                {labels.map((l) => {
                  const t = e.tasks.find((x) => x.label === l)
                  return <TableCell key={l}>{t ? <StatusBadge status={t.status} /> : <span className="text-muted-foreground">—</span>}</TableCell>
                })}
                <TableCell className="space-x-1 whitespace-nowrap">
                  <Button size="sm" variant="outline" onClick={() => onGo('SCR06', { workId: w.id, episodeId: e.id })}>번역</Button>
                  <Button size="sm" variant="outline" disabled={!e.tasks.length} onClick={() => onGo('SCR09', { workId: w.id, episodeId: e.id, label: e.tasks.find((t) => t.status === 'SUBMITTED')?.label })}>검토</Button>
                  <Button size="sm" variant="outline" disabled={!e.tasks.length} onClick={() => onGo('SCR10', { workId: w.id, episodeId: e.id })}>최종본</Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  )
}

const ORDER: Record<string, number> = { REJECTED: 0, NOT_STARTED: 1, DRAFTING: 1, SUBMITTED: 2, APPROVED: 3 }

// SCR-11 검수자 홈: 내 작업 (반려 → 작업 전·작성 중 → 제출 → 승인)
export function ReviewerHome({ onOpen }: { onOpen: (t: MyTaskRow) => void }) {
  const tasks = [...useMyTasks()].sort((a, b) => ORDER[a.status] - ORDER[b.status])
  return (
    <div>
      <ScreenBar title="내 작업"><span className="text-xs text-muted-foreground">작업 {tasks.length}개</span></ScreenBar>
      <div className="px-8 py-6">
        <Panel icon={ClipboardList} title="작업 목록">
          {tasks.length === 0 ? <p className="px-4 py-6 text-muted-foreground">배정된 작업이 없습니다.</p> : (
            <Table>
              <TableHeader>
                <TableRow><TableHead>작품</TableHead><TableHead>화</TableHead><TableHead>작업 상태</TableHead><TableHead>반려</TableHead><TableHead>마지막 변경</TableHead><TableHead /></TableRow>
              </TableHeader>
              <TableBody>
                {tasks.map((t) => (
                  <TableRow key={t.task_id}>
                    <TableCell className="font-medium">{t.work_title}</TableCell>
                    <TableCell>{t.episode_no}화</TableCell>
                    <TableCell><StatusBadge status={t.status} /></TableCell>
                    <TableCell>{t.has_rejection ? <Chip tone="reject">반려 사유 있음</Chip> : <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="text-xs text-muted-foreground tabular-nums">{fmtTime(t.updated_at)}</TableCell>
                    <TableCell className="text-right"><Button size="sm" variant={t.status === 'APPROVED' || t.status === 'SUBMITTED' ? 'outline' : 'default'} onClick={() => onOpen(t)}>
                      {t.status === 'APPROVED' || t.status === 'SUBMITTED' ? '보기' : '편집'}</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>
      </div>
    </div>
  )
}
