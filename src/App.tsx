import { Suspense, useState, type ReactNode } from 'react'
import { LogOut, RotateCcw } from 'lucide-react'
import { API_MODE, clearData, loginAs, logout, refreshData, resetDemo, resetServer, selectWork, sessionUser, type Label, type SessionUser } from '@/api'
import { ROLE_LABEL } from '@/labels'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { attempt, ConfirmDialog, ErrorText, LoadBoundary, Sep, Tabs } from '@/components/common'
import Scr01Login from '@/screens/Scr01Login'
import Scr02ClientHome from '@/screens/Scr02ClientHome'
import Scr03Client from '@/screens/Scr03Client'
import Scr03Work from '@/screens/Scr03Work'
import Scr05Guideline from '@/screens/Scr05Guideline'
import Scr06Compare from '@/screens/Scr06Compare'
import Scr08Editor from '@/screens/Scr08Editor'
import Scr09Review from '@/screens/Scr09Review'
import Scr10Final from '@/screens/Scr10Final'
import { ManagerHome, ReviewerHome, type GoTo } from '@/screens/Scr11Home'

type Role = 'CLIENT' | 'MANAGER' | Label
const SERVER = API_MODE === 'server'

const ROLES: { id: Role; label: string }[] = [
  { id: 'CLIENT', label: '의뢰자' },
  { id: 'MANAGER', label: '담당자' },
  { id: 'A', label: '검수자 A' },
  { id: 'B', label: '검수자 B' },
  { id: 'C', label: '검수자 C' },
]

export default function App() {
  return SERVER ? <ServerApp /> : <LocalApp />
}

function Shell({ tabs, right, children }: { tabs: ReactNode; right: ReactNode; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-ink">
      <header className="sticky top-0 z-40 border-b bg-card">
        <div className="mx-auto flex h-12 max-w-[1400px] items-center gap-4 px-8">
          <span className="flex items-center gap-2.5 font-display text-[17px] font-semibold tracking-tight text-ink"><span className="size-[7px] rotate-45 bg-mark" aria-hidden />Kite Labs</span>
          {tabs}
          <span className="ml-auto flex items-center gap-3">{right}</span>
        </div>
      </header>
      {children}
    </div>
  )
}

const Loading = <p className="px-8 py-6 text-muted-foreground">불러오는 중…</p>

// ═══ local 모드: 프론트 단독 데모 (발표용 안전판, 2단계 이전과 같음) ═══
type ManagerScreen = 'SCR06' | 'SCR09' | 'SCR10'
const MANAGER_SCREENS: { id: ManagerScreen; label: string }[] = [
  { id: 'SCR06', label: '번역안 비교' },
  { id: 'SCR09', label: '제출본 검토' },
  { id: 'SCR10', label: '최종본 확정' },
]

function LocalApp() {
  const [role, setRole] = useState<Role>(() => (sessionStorage.getItem('kite-role') as Role) ?? 'CLIENT')
  const [screen, setScreen] = useState<ManagerScreen>('SCR06')
  const [reviewLabel, setReviewLabel] = useState<Label>('B')
  const [resetOpen, setResetOpen] = useState(false)
  // 데모 초기화 후 화면의 로컬 편집 상태도 새로 시작하도록 key를 바꾼다
  const [epoch, setEpoch] = useState(0)

  const pickRole = (r: Role) => {
    setRole(r)
    sessionStorage.setItem('kite-role', r)
  }
  const doReset = async () => {
    setResetOpen(false)
    await attempt(resetDemo)
    setEpoch((n) => n + 1)
  }

  return (
    <Shell
      tabs={<>
        <Sep />
        <nav aria-label="역할 전환" className="flex self-stretch"><Tabs label="역할" options={ROLES} value={role} onChange={pickRole} /></nav>
        {role === 'MANAGER' && (
          <>
            <Sep />
            <nav aria-label="담당자 화면" className="flex self-stretch"><Tabs label="담당자 화면" options={MANAGER_SCREENS} value={screen} onChange={setScreen} /></nav>
          </>
        )}
      </>}
      right={<Button variant="outline" onClick={() => setResetOpen(true)}><RotateCcw className="text-muted-foreground" /> 데모 초기화</Button>}>
      <main key={epoch} className="mx-auto max-w-[1400px]">
        {role === 'CLIENT' && <Scr03Work />}
        {role === 'MANAGER' && screen === 'SCR06' && <Scr06Compare onReview={(l) => { setReviewLabel(l); setScreen('SCR09') }} />}
        {role === 'MANAGER' && screen === 'SCR09' && <Scr09Review initialLabel={reviewLabel} />}
        {role === 'MANAGER' && screen === 'SCR10' && <Scr10Final />}
        {(role === 'A' || role === 'B' || role === 'C') && <Scr08Editor key={role} label={role} />}
      </main>
      <ConfirmDialog open={resetOpen} title="데모 초기화"
        body="저장된 진행 내용을 모두 지우고 처음 데모 상태로 되돌립니다."
        onCancel={() => setResetOpen(false)}
        onConfirm={doReset} />
    </Shell>
  )
}

// ═══ server 모드: 로그인 → 역할별 홈 → 작업 화면 ═══
type Screen = 'HOME' | 'WORK' | 'GUIDE' | 'SCR06' | 'SCR09' | 'SCR10' | 'EDIT'
const SCREENS: Record<SessionUser['role'], { id: Screen; label: string }[]> = {
  CLIENT: [{ id: 'HOME', label: '내 작품' }, { id: 'WORK', label: '작품 상세' }],
  MANAGER: [{ id: 'HOME', label: '홈' }, { id: 'GUIDE', label: '기준 관리' }, ...MANAGER_SCREENS],
  REVIEWER: [{ id: 'HOME', label: '내 작업' }, { id: 'EDIT', label: '검수 편집' }],
  ADMIN: [],
}
const TAB_KEY = 'kite-role'

function ServerApp() {
  const [user, setUser] = useState<SessionUser | null>(sessionUser)
  // 빠른 로그인 탭 (이메일로 로그인했으면 null)
  const [tab, setTab] = useState<Role | null>(() => (user ? (sessionStorage.getItem(TAB_KEY) as Role | null) : null))
  const [screen, setScreen] = useState<Screen>('HOME')
  const [reviewLabel, setReviewLabel] = useState<Label>('B') // SCR-09 첫 검수자
  const [myLabel, setMyLabel] = useState<Label>(() => (tab && tab.length === 1 ? (tab as Label) : 'A')) // SCR-08 "나 (검수자 B)"
  const [resetOpen, setResetOpen] = useState(false)
  const [epoch, setEpoch] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  // 계정을 바꾸는 동안 이전 화면이 새 토큰으로 데이터를 요청하지 않도록 화면을 내린다
  const [switching, setSwitching] = useState(false)

  const enter = (u: SessionUser | null, t: Role | null) => {
    setUser(u)
    setTab(t)
    if (t) sessionStorage.setItem(TAB_KEY, t)
    else sessionStorage.removeItem(TAB_KEY)
    if (t && t.length === 1) setMyLabel(t as Label)
    setScreen('HOME')
    setEpoch((n) => n + 1)
  }
  const pickRole = async (r: Role) => {
    setError(null)
    setSwitching(true)
    const err = await attempt(() => loginAs(r))
    if (err) setError(err)
    else enter(sessionUser(), r)
    setSwitching(false)
  }
  const signOut = (msg: string | null = null) => {
    setNotice(msg)
    enter(null, null)
    logout()
  }
  // 화면 진입 시 최신 데이터로 (fs.md 2-4 갱신 규칙)
  const go = (s: Screen) => {
    void refreshData()
    setScreen(s)
  }
  const goManager: GoTo = (to, at) => {
    selectWork(at.workId, at.episodeId)
    if (at.label) setReviewLabel(at.label)
    setScreen(to)
  }
  const doReset = async (stage: 'review' | 'start') => {
    setResetOpen(false)
    const err = await attempt(() => resetServer(stage))
    setError(err)
    if (!err) { setScreen('HOME'); setEpoch((n) => n + 1) }
  }
  // 조회 실패 후 [다시 불러오기]: 빠른 로그인이면 다시 로그인, 아니면 로그인 화면으로
  const retry = () => {
    if (tab) void pickRole(tab)
    else if (!sessionUser()) signOut('다시 로그인해 주세요')
    else clearData()
  }

  const screens = user ? SCREENS[user.role] : []
  return (
    <Shell
      tabs={<>
        <Sep />
        <nav aria-label="빠른 로그인" className="flex self-stretch"><Tabs label="빠른 로그인" options={ROLES} value={tab as Role} onChange={pickRole} /></nav>
        {screens.length > 0 && (
          <>
            <Sep />
            <nav aria-label="화면" className="flex self-stretch"><Tabs label="화면" options={screens} value={screen} onChange={go} /></nav>
          </>
        )}
      </>}
      right={<>
        <ErrorText msg={error} />
        {user && (
          <>
            <span className="text-xs"><b className="font-semibold">{user.name}</b> <span className="text-muted-foreground">· {ROLE_LABEL[user.role]}</span></span>
            <Button variant="outline" onClick={() => signOut()}><LogOut className="text-muted-foreground" />로그아웃</Button>
          </>
        )}
        <Button variant="outline" disabled={!user} onClick={() => setResetOpen(true)}><RotateCcw className="text-muted-foreground" /> 데모 초기화</Button>
      </>}>
      <main key={epoch} className="mx-auto max-w-[1400px]">
        {switching ? Loading : !user ? <Scr01Login notice={notice} onDone={(u) => { setNotice(null); enter(u, null) }} />
          : user.role === 'ADMIN' ? <p className="px-8 py-6 text-muted-foreground">관리자 화면(SCR-04)은 이 데모에 없습니다. 배정은 작품 등록 시 자동으로 됩니다.</p>
          : (
            <LoadBoundary key={`${user.email}-${screen}`} onRetry={retry}>
              <Suspense fallback={Loading}>
                {user.role === 'CLIENT' && screen === 'HOME' && <Scr02ClientHome onOpen={(id) => { selectWork(id); setScreen('WORK') }} />}
                {user.role === 'CLIENT' && screen === 'WORK' && <Scr03Client />}
                {user.role === 'MANAGER' && screen === 'HOME' && <ManagerHome onGo={goManager} />}
                {user.role === 'MANAGER' && screen === 'GUIDE' && <Scr05Guideline />}
                {user.role === 'MANAGER' && screen === 'SCR06' && <Scr06Compare onReview={(l) => { setReviewLabel(l); go('SCR09') }} />}
                {user.role === 'MANAGER' && screen === 'SCR09' && <Scr09Review initialLabel={reviewLabel} />}
                {user.role === 'MANAGER' && screen === 'SCR10' && <Scr10Final />}
                {user.role === 'REVIEWER' && screen === 'HOME' && (
                  <ReviewerHome onOpen={(t) => { selectWork(t.work_id, t.episode_id); setMyLabel(t.label); setScreen('EDIT') }} />
                )}
                {user.role === 'REVIEWER' && screen === 'EDIT' && <Scr08Editor key={myLabel} label={myLabel} />}
              </Suspense>
            </LoadBoundary>
          )}
      </main>
      <Dialog open={resetOpen} onOpenChange={(o) => !o && setResetOpen(false)}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>데모 초기화</DialogTitle>
            <DialogDescription>서버의 진행 내용을 모두 지우고 다시 시드합니다. 로그인은 유지됩니다.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetOpen(false)}>취소</Button>
            <Button variant="outline" onClick={() => doReset('start')}>처음 상태 (계정만)</Button>
            <Button onClick={() => doReset('review')}>검수 단계 (지금 데모)</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Shell>
  )
}
