import { useState } from 'react'
import { LogIn } from 'lucide-react'
import { login, type SessionUser } from '@/api'
import { attempt, ErrorText } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

// SCR-01 로그인 (fs.md F-01). 가입은 이 데모에 없다
export default function Scr01Login({ notice, onDone }: { notice?: string | null; onDone: (u: SessionUser) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    let user: SessionUser | null = null
    const err = await attempt(async () => { user = await login(email, password) })
    setBusy(false)
    setError(err)
    if (user) onDone(user)
  }

  return (
    <div className="mx-auto max-w-sm px-8 py-16">
      <h1 className="mb-1 font-display text-2xl font-semibold tracking-tight">로그인</h1>
      <p className="mb-6 text-sm text-muted-foreground">위쪽 역할 탭을 누르면 시드 계정으로 바로 로그인합니다.</p>
      {notice && <p role="status" className="mb-4 border-l-2 border-current bg-muted px-4 py-2 text-sm text-muted-foreground">{notice}</p>}
      <form onSubmit={submit} className="space-y-4">
        <label className="block space-y-1.5">
          <span className="text-xs font-medium">이메일</span>
          <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-medium">비밀번호</span>
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <ErrorText msg={error} />
        <Button type="submit" className="w-full" disabled={!email.trim() || !password || busy}><LogIn />로그인</Button>
      </form>
    </div>
  )
}
