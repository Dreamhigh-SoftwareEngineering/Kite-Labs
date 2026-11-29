import { Component, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { STATUS } from '@/labels'
import { wordDiff } from '@/lib/diff'
import type { Violation } from '@/lib/termCheck'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

// 배지 = 색 점 + 글자 (알약 모양 없음)
export function StatusBadge({ status, prefix }: { status: keyof typeof STATUS; prefix?: string }) {
  const { label, cls } = STATUS[status]
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap">
      <span className={`size-1.5 shrink-0 rounded-full bg-current ${cls}`} aria-hidden />
      {prefix && <span className="text-ink">{prefix} ·</span>}
      <span className={cls}>{label}</span>
    </span>
  )
}

// 의미색 한 곳 정의: 안내 띠 배경
const TONE = {
  muted: 'bg-muted text-muted-foreground',
  brand: 'bg-brand/10 text-brand',
  human: 'bg-human/10 text-human',
  ok: 'bg-ok/10 text-ok',
  reject: 'bg-reject/10 text-reject',
  verify: 'bg-verify/10 text-verify',
}
export type Tone = keyof typeof TONE

// 칩 = 색 점 + 글자. muted는 점 없이 회색 글자
const DOT: Record<Tone, string> = { muted: 'text-muted-foreground', brand: 'text-brand', human: 'text-human', ok: 'text-ok', reject: 'text-reject', verify: 'text-verify' }
export function Chip({ children, tone = 'muted', className = '' }: { children: ReactNode; tone?: Tone; className?: string }) {
  return (
    <span className={`inline-flex w-fit items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap ${DOT[tone]} ${className}`}>
      {tone !== 'muted' && <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden />}
      {children}
    </span>
  )
}

export function Notice({ tone, children }: { tone: Exclude<Tone, 'muted' | 'human'>; children: ReactNode }) {
  return <div role="status" className={`border-l-2 border-current px-4 py-2 ${TONE[tone]}`}>{children}</div>
}

// 문장 번호 01, 02 … (원고 여백 줄 번호)
export function SegNo({ n, active = false }: { n: number; active?: boolean }) {
  return <span className={`text-xs tabular-nums ${active ? 'font-semibold text-ink' : 'text-muted-foreground'}`}>{String(n).padStart(2, '0')}</span>
}

// 여백 줄 번호 열 48px, 선택된 행 = 왼쪽 2px 오렌지 선 + 옅은 배경
export const GUTTER = 'w-12 pl-4 pr-0'
export const rowMark = (on: boolean) => (on ? 'shadow-[inset_2px_0_0_var(--color-mark)] bg-selected' : '')

export const Sep = () => <span className="h-4 w-px shrink-0 bg-border" />

// 화면 상단 작업 바 (헤더 48px 아래 고정, 높이 56px)
export function ScreenBar({ title, children, actions }: { title: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="sticky top-12 z-30 flex h-14 items-center gap-4 border-b bg-card px-8">
      <h1 className="shrink-0 font-display text-[17px] font-semibold tracking-tight">{title}</h1>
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

// 카드 없이 머리글 + 내용 (행 사이 가로줄만)
export function Panel({ icon, title, right, children, className = '' }: { icon?: LucideIcon; title: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`-mx-4 border-b ${className}`}>
      <PaneHead icon={icon} right={right}><h2>{title}</h2></PaneHead>
      {children}
    </section>
  )
}

// 오른쪽 참조 레일: grid-cols-12 안에서 3칸, 화면 바 아래 고정
export function Rail({ icon, title, children }: { icon?: LucideIcon; title: ReactNode; children: ReactNode }) {
  return (
    <aside className="sticky top-26 col-span-3 flex max-h-[calc(100vh-6.5rem)] flex-col self-start border-l bg-card">
      <PaneHead icon={icon} className="pr-8">{title}</PaneHead>
      <div className="flex-1 space-y-4 overflow-y-auto py-3 pr-8 pl-4">{children}</div>
    </aside>
  )
}

export function RailSection({ icon: Icon, title, right, id, children }: { icon?: LucideIcon; title: ReactNode; right?: ReactNode; id?: string; children: ReactNode }) {
  return (
    <section id={id} className="border-b pb-4 last:border-0">
      <h3 className="mb-2 flex items-center gap-2 text-[13px] font-semibold">
        {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden />}
        {title}
        {right && <span className="ml-auto text-[11px] font-normal text-muted-foreground">{right}</span>}
      </h3>
      {children}
    </section>
  )
}

// 밑줄형 탭 (역할·화면 전환): 상단 바 높이를 채운다
export function Tabs<T extends string>({ label, options, value, onChange }: {
  label: string; options: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex self-stretch">
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}
          className={`border-b-2 px-3 text-sm ${value === o.id ? 'border-mark font-semibold text-ink' : 'border-transparent font-medium text-muted-foreground hover:text-ink'}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

// 문장별 번역안 A/B: 선택 = 남색 글자 + 밑줄, 비선택 = 회색 글자
export function Segmented<T extends string>({ label, options, value, onChange, disabled = false }: {
  label: string; options: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; disabled?: boolean
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex gap-1">
      {options.map((o) => (
        <button key={o.id} type="button" disabled={disabled} aria-pressed={value === o.id} onClick={() => onChange(o.id)}
          className={`h-6 min-w-5 px-1 text-xs ${value === o.id ? 'font-semibold text-brand underline decoration-2 underline-offset-4' : 'font-medium text-muted-foreground hover:text-ink'} disabled:opacity-60`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

// 필터 토글 (테두리형, 누르면 진한 테두리)
export function ToggleChip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick}
      className={`inline-flex h-8 items-center gap-1 rounded-sm border px-2.5 text-xs ${pressed ? 'border-ink font-semibold text-ink' : 'bg-card font-medium text-muted-foreground hover:text-ink'}`}>
      {children}
    </button>
  )
}

// 단어 차이 (교정 부호): 삭제 = 가는 빨간 취소선, 추가 = 청록 밑줄, 배경 없음
export function WordDiff({ from, to }: { from: string; to: string }) {
  return (
    <span className="font-tgt">
      {wordDiff(from, to).map((p, i) => (
        <span key={i}>
          {i > 0 && ' '}
          {p.op === 'eq' ? p.text : p.op === 'del'
            ? <del className="text-ink/55 decoration-reject decoration-1">{p.text}</del>
            : <ins className="text-human decoration-human decoration-1 underline-offset-3">{p.text}</ins>}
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
        <span className="ml-1 inline-flex cursor-help items-center gap-1 font-sans text-xs font-semibold text-verify"
          title={missing.map((m) => `'${m.term}' → ${m.target} 누락`).join('\n')}>
          <span className="size-1.5 rounded-full bg-current" aria-hidden />누락 {missing.length}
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

// api.ts 쓰기 함수 호출: 실패 메시지를 돌려준다 (server 모드는 비동기라 await)
export async function attempt(fn: () => void | Promise<void>): Promise<string | null> {
  try {
    await fn()
    return null
  } catch (e) {
    return (e as Error).message
  }
}

// server 모드 데이터 조회 실패 (권한·네트워크 등) 시 화면 대신 안내
export class LoadBoundary extends Component<{ children: ReactNode; onRetry: () => void }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="space-y-3 px-8 py-6">
        <Notice tone="reject">{this.state.error.message}</Notice>
        <Button variant="outline" onClick={() => { this.setState({ error: null }); this.props.onRetry() }}>다시 불러오기</Button>
      </div>
    )
  }
}
