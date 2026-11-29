import { Suspense, useEffect, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { API_MODE, clearData, loginAs, refreshData, resetDemo, type Label } from '@/api'
import { Button } from '@/components/ui/button'
import { attempt, ConfirmDialog, ErrorText, LoadBoundary, Sep, Tabs } from '@/components/common'
import Scr03Work from '@/screens/Scr03Work'
import Scr06Compare from '@/screens/Scr06Compare'
import Scr08Editor from '@/screens/Scr08Editor'
import Scr09Review from '@/screens/Scr09Review'
import Scr10Final from '@/screens/Scr10Final'

type Role = 'CLIENT' | 'MANAGER' | Label
const SERVER = API_MODE === 'server'
type ManagerScreen = 'SCR06' | 'SCR09' | 'SCR10'

const ROLES: { id: Role; label: string }[] = [
  { id: 'CLIENT', label: '의뢰자' },
  { id: 'MANAGER', label: '담당자' },
  { id: 'A', label: '검수자 A' },
  { id: 'B', label: '검수자 B' },
  { id: 'C', label: '검수자 C' },
]
const MANAGER_SCREENS: { id: ManagerScreen; label: string }[] = [
  { id: 'SCR06', label: '번역안 비교' },
  { id: 'SCR09', label: '제출본 검토' },
  { id: 'SCR10', label: '최종본 확정' },
]

export default function App() {
  const [role, setRole] = useState<Role>(() => (sessionStorage.getItem('kite-role') as Role) ?? 'CLIENT')
  const [screen, setScreen] = useState<ManagerScreen>('SCR06')
  const [reviewLabel, setReviewLabel] = useState<Label>('B')
  const [resetOpen, setResetOpen] = useState(false)
  // 데모 초기화 후 화면의 로컬 편집 상태도 새로 시작하도록 key를 바꾼다
  const [epoch, setEpoch] = useState(0)
  // server 모드: 역할 탭 = 시드 계정 빠른 로그인. 로그인이 끝난 역할만 화면을 그린다
  const [signedIn, setSignedIn] = useState<Role | null>(null)
  const [error, setError] = useState<string | null>(null)

  const signIn = async (r: Role) => {
    setSignedIn(null)
    const err = await attempt(() => loginAs(r))
    setError(err)
    if (!err) setSignedIn(r)
  }
  // 탭을 새로 열거나 새로고침하면 저장된 역할로 다시 로그인
  useEffect(() => { if (SERVER) void signIn(role) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const pickRole = (r: Role) => {
    setRole(r)
    sessionStorage.setItem('kite-role', r)
    if (SERVER) void signIn(r)
  }
  // 화면 진입 시 최신 데이터로 (fs.md 2-4 갱신 규칙)
  const go = (s: ManagerScreen) => {
    if (SERVER) void refreshData()
    setScreen(s)
  }
  const doReset = async () => {
    setResetOpen(false)
    const err = await attempt(resetDemo)
    setError(err)
    if (!err) setEpoch((n) => n + 1)
  }

  return (
    <div className="min-h-screen bg-background text-ink">
      <header className="sticky top-0 z-40 border-b bg-card">
        <div className="mx-auto flex h-12 max-w-[1400px] items-center gap-4 px-8">
          <span className="flex items-center gap-2.5 font-display text-[17px] font-semibold tracking-tight text-ink"><span className="size-[7px] rotate-45 bg-mark" aria-hidden />Kite Labs</span>
          <Sep />
          <nav aria-label="역할 전환" className="flex self-stretch"><Tabs label="역할" options={ROLES} value={role} onChange={pickRole} /></nav>
          {role === 'MANAGER' && (
            <>
              <Sep />
              <nav aria-label="담당자 화면" className="flex self-stretch"><Tabs label="담당자 화면" options={MANAGER_SCREENS} value={screen} onChange={go} /></nav>
            </>
          )}
          <span className="ml-auto"><ErrorText msg={error} /></span>
          <Button variant="outline" onClick={() => setResetOpen(true)}>
            <RotateCcw className="text-muted-foreground" /> 데모 초기화
          </Button>
        </div>
      </header>

      <main key={epoch} className="mx-auto max-w-[1400px]">
        {(!SERVER || signedIn === role) && (
          <LoadBoundary key={`${role}-${screen}`} onRetry={() => (SERVER ? void signIn(role) : clearData())}>
            <Suspense fallback={<p className="px-8 py-6 text-muted-foreground">불러오는 중…</p>}>
              {role === 'CLIENT' && <Scr03Work />}
              {role === 'MANAGER' && screen === 'SCR06' && <Scr06Compare onReview={(l) => { setReviewLabel(l); go('SCR09') }} />}
              {role === 'MANAGER' && screen === 'SCR09' && <Scr09Review initialLabel={reviewLabel} />}
              {role === 'MANAGER' && screen === 'SCR10' && <Scr10Final />}
              {(role === 'A' || role === 'B' || role === 'C') && <Scr08Editor key={role} label={role} />}
            </Suspense>
          </LoadBoundary>
        )}
      </main>

      <ConfirmDialog open={resetOpen} title="데모 초기화"
        body="저장된 진행 내용을 모두 지우고 처음 데모 상태로 되돌립니다."
        onCancel={() => setResetOpen(false)}
        onConfirm={doReset} />
    </div>
  )
}
