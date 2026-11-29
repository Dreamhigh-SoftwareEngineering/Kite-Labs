import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { STATUS } from '@/labels'
import { wordDiff } from '@/lib/diff'
import type { Violation } from '@/lib/termCheck'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export function StatusBadge({ status, prefix }: { status: keyof typeof STATUS; prefix?: string }) {
  const { label, cls, Icon } = STATUS[status]
  return (
    <span className={`inline-flex items-center h-5 gap-1 rounded px-1.5 text-xs font-medium whitespace-nowrap ${cls}`}>
      <Icon className="size-3" aria-hidden />
      {prefix && `${prefix} · `}
      {label}
    </span>
  )
}

// 의미색 한 곳 정의: 칩·안내 띠가 같이 쓴다
const TONE = {
  muted: 'border bg-background text-muted-foreground',
  brand: 'bg-brand/10 text-brand',
  human: 'bg-human/10 text-human',
  ok: 'bg-ok/10 text-ok',
  reject: 'bg-reject/10 text-reject',
  verify: 'bg-verify/10 text-verify',
}
export type Tone = keyof typeof TONE

export function Chip({ children, tone = 'muted', className = '' }: { children: ReactNode; tone?: Tone; className?: string }) {
  return <span className={`inline-flex w-fit items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap [&>svg]:size-3 ${TONE[tone]} ${className}`}>{children}</span>
}

export function Notice({ tone, children }: { tone: Exclude<Tone, 'muted' | 'human'>; children: ReactNode }) {
  return <div role="status" className={`rounded-md border border-current/25 px-4 py-2 ${TONE[tone]}`}>{children}</div>
}

// 문장 번호 01, 02 …
export function SegNo({ n, active = false }: { n: number; active?: boolean }) {
  return <span className={`font-mono text-[11px] font-medium tabular-nums ${active ? 'font-bold text-brand' : 'text-muted-foreground'}`}>{String(n).padStart(2, '0')}</span>
}

export const Sep = () => <span className="h-4 w-px shrink-0 bg-border" />

// 화면 상단 작업 바 (헤더 48px 아래 고정, 높이 56px)
export function ScreenBar({ title, children, actions }: { title: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="sticky top-12 z-30 flex h-14 items-center gap-4 border-b bg-card px-6">
      <h1 className="shrink-0 font-semibold tracking-tight">{title}</h1>
      {children}
      {actions && <div className="ml-auto flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  )
}

// 창 머리글 (원문/번역문 열, 패널, 오른쪽 레일 공통)
export function PaneHead({ icon: Icon, children, right, className = '' }: { icon?: LucideIcon; children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={`flex h-10 shrink-0 items-center gap-2 border-b bg-card px-4 text-[13px] font-semibold ${className}`}>
      {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden />}
      {children}
      {right && <div className="ml-auto flex items-center gap-2 font-normal">{right}</div>}
    </div>
  )
}

// 흰 표면 + 1px 테두리 패널
export function Panel({ icon, title, right, children, className = '' }: { icon?: LucideIcon; title: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`overflow-hidden rounded-md border bg-card ${className}`}>
      <PaneHead icon={icon} right={right}><h2>{title}</h2></PaneHead>
      {children}
    </section>
  )
}

// 오른쪽 참조 레일: grid-cols-12 안에서 3칸, 화면 바 아래 고정
export function Rail({ icon, title, children }: { icon?: LucideIcon; title: ReactNode; children: ReactNode }) {
  return (
    <aside className="sticky top-26 col-span-3 flex max-h-[calc(100vh-6.5rem)] flex-col self-start border-l bg-card">
      <PaneHead icon={icon}>{title}</PaneHead>
      <div className="flex-1 space-y-4 overflow-y-auto p-3">{children}</div>
    </aside>
  )
}

export function RailSection({ icon: Icon, title, right, id, children }: { icon?: LucideIcon; title: ReactNode; right?: ReactNode; id?: string; children: ReactNode }) {
  return (
    <section id={id} className="rounded-md border bg-background p-3">
      <h3 className="mb-2 flex items-center gap-2 text-[13px] font-semibold">
        {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden />}
        {title}
        {right && <span className="ml-auto text-[11px] font-normal text-muted-foreground">{right}</span>}
      </h3>
      {children}
    </section>
  )
}

// 붙은 선택 버튼 묶음 (번역안 A/B, 역할 전환 등)
export function Segmented<T extends string>({ label, options, value, onChange, size = 'sm', disabled = false }: {
  label: string; options: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; size?: 'xs' | 'sm'; disabled?: boolean
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded border bg-background p-0.5">
      {options.map((o) => (
        <button key={o.id} type="button" disabled={disabled} aria-pressed={value === o.id} onClick={() => onChange(o.id)}
          className={`rounded ${size === 'xs' ? 'px-2 py-0.5 text-[11px]' : 'px-3 py-1 text-sm'} ${value === o.id ? 'bg-brand font-semibold text-white' : 'font-medium text-muted-foreground hover:text-ink'} disabled:opacity-60`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

// 필터 토글 (누르면 주색 채움)
export function ToggleChip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick}
      className={`inline-flex h-7 items-center gap-1 rounded border px-2.5 text-xs font-medium ${pressed ? 'border-brand bg-brand text-white' : 'bg-card text-muted-foreground hover:text-ink'}`}>
      {children}
    </button>
  )
}

// 단어 차이: 삭제 = 빨강 취소선, 추가 = 초록 배경
export function WordDiff({ from, to }: { from: string; to: string }) {
  return (
    <span className="font-tgt">
      {wordDiff(from, to).map((p, i) => (
        <span key={i}>
          {i > 0 && ' '}
          {p.op === 'eq' ? p.text : p.op === 'del'
            ? <del className="rounded-sm bg-reject/10 px-0.5 text-reject decoration-reject">{p.text}</del>
            : <ins className="rounded-sm bg-ok/10 px-0.5 text-ok no-underline">{p.text}</ins>}
        </span>
      ))}
    </span>
  )
}

// 금지 표현 = 빨간 밑줄, 누락 = 문장 끝 Amber 표시
export function HighlightedText({ text, violations }: { text: string; violations: Violation[] }) {
  const forb = violations.filter((v) => v.type === 'FORBIDDEN').sort((a, b) => a.start! - b.start!)
  const missing = violations.filter((v) => v.type === 'MISSING')
  const parts: ReactNode[] = []
  let pos = 0
  forb.forEach((v, i) => {
    if (v.start! < pos) return
    parts.push(text.slice(pos, v.start))
    parts.push(
      <span key={i} className="underline decoration-reject decoration-wavy decoration-2 underline-offset-4" title={`금지 표현 '${v.found}' → ${v.target}`}>
        {text.slice(v.start, v.end)}
      </span>,
    )
    pos = v.end!
  })
  parts.push(text.slice(pos))
  return (
    <span className="font-tgt">
      {parts}
      {missing.length > 0 && (
        <span className="ml-1 cursor-help rounded bg-verify/15 px-1 text-xs font-sans font-semibold text-verify"
          title={missing.map((m) => `'${m.term}' → ${m.target} 누락`).join('\n')}>
          누락 {missing.length}
        </span>
      )}
    </span>
  )
}

// 되돌릴 수 없는 동작용 확인 대화상자 (제목 + 결과 설명 + [취소] [확인])
export function ConfirmDialog(props: {
  open: boolean; title: string; body: string; confirmLabel?: string; cancelLabel?: string
  onConfirm: () => void; onCancel: () => void
}) {
  return (
    <Dialog open={props.open} onOpenChange={(o) => !o && props.onCancel()}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{props.title}</DialogTitle>
          <DialogDescription>{props.body}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={props.onCancel}>{props.cancelLabel ?? '취소'}</Button>
          <Button onClick={props.onConfirm}>{props.confirmLabel ?? '확인'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function ErrorText({ msg }: { msg: string | null }) {
  return msg ? <p role="alert" className="text-sm text-reject">{msg}</p> : null
}

// api.ts 쓰기 함수 호출: 실패 메시지를 돌려준다
export function attempt(fn: () => void): string | null {
  try {
    fn()
    return null
  } catch (e) {
    return (e as Error).message
  }
}
