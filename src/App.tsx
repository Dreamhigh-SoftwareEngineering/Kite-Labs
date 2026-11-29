import { useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { resetDemo, type Label } from '@/api'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/common'
import Scr03Work from '@/screens/Scr03Work'
import Scr06Compare from '@/screens/Scr06Compare'
import Scr08Editor from '@/screens/Scr08Editor'
import Scr09Review from '@/screens/Scr09Review'
import Scr10Final from '@/screens/Scr10Final'

type Role = 'CLIENT' | 'MANAGER' | Label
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
  const [resetOpen, setResetOpen] = useState(false)
  // 데모 초기화 후 화면의 로컬 편집 상태도 새로 시작하도록 key를 바꾼다
  const [epoch, setEpoch] = useState(0)

  const pickRole = (r: Role) => {
    setRole(r)
    sessionStorage.setItem('kite-role', r)
  }

  return (
    <div className="min-h-screen bg-background text-ink">
      <header className="sticky top-0 z-40 border-b bg-white">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-4 px-8 py-2">
          <span className="font-semibold text-brand">Kite Labs</span>
          <nav aria-label="역할 전환" className="flex gap-1 rounded-lg border bg-muted p-0.5">
            {ROLES.map((r) => (
              <button key={r.id} onClick={() => pickRole(r.id)} aria-pressed={role === r.id}
                className={`rounded-md px-3 py-1 text-sm ${role === r.id ? 'bg-white font-semibold text-brand ring-1 ring-border' : 'text-ink/70 hover:text-ink'}`}>
                {r.label}
              </button>
            ))}
          </nav>
          {role === 'MANAGER' && (
            <nav aria-label="담당자 화면" className="flex gap-1">
              {MANAGER_SCREENS.map((s) => (
                <Button key={s.id} size="sm" variant={screen === s.id ? 'default' : 'ghost'} onClick={() => setScreen(s.id)}>
                  {s.label}
                </Button>
              ))}
            </nav>
          )}
          <Button className="ml-auto" size="sm" variant="outline" onClick={() => setResetOpen(true)}>
            <RotateCcw /> 데모 초기화
          </Button>
        </div>
      </header>

      <main key={epoch} className="mx-auto max-w-[1400px] px-8 py-6">
        {role === 'CLIENT' && <Scr03Work />}
        {role === 'MANAGER' && screen === 'SCR06' && <Scr06Compare />}
        {role === 'MANAGER' && screen === 'SCR09' && <Scr09Review />}
        {role === 'MANAGER' && screen === 'SCR10' && <Scr10Final />}
        {(role === 'A' || role === 'B' || role === 'C') && <Scr08Editor key={role} label={role} />}
      </main>

      <ConfirmDialog open={resetOpen} title="데모 초기화"
        body="저장된 진행 내용을 모두 지우고 처음 데모 상태로 되돌립니다."
        onCancel={() => setResetOpen(false)}
        onConfirm={() => { resetDemo(); setEpoch((n) => n + 1); setResetOpen(false) }} />
    </div>
  )
}
