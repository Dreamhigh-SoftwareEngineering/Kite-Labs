import type { ReactNode } from 'react'
import { STATUS } from '@/labels'
import { wordDiff } from '@/lib/diff'
import type { Violation } from '@/lib/termCheck'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export function StatusBadge({ status, prefix }: { status: keyof typeof STATUS; prefix?: string }) {
  const { label, cls, Icon } = STATUS[status]
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${cls}`}>
      <Icon className="size-3.5" aria-hidden />
      {prefix && `${prefix} · `}
      {label}
    </span>
  )
}

export function Chip({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-semibold ${className}`}>{children}</span>
}

// 단어 차이: 삭제 = 빨강 취소선, 추가 = 초록 배경
export function WordDiff({ from, to }: { from: string; to: string }) {
  return (
    <span className="font-tgt">
      {wordDiff(from, to).map((p, i) => (
        <span key={i}>
          {i > 0 && ' '}
          {p.op === 'eq' ? p.text : p.op === 'del'
            ? <del className="text-reject decoration-reject">{p.text}</del>
            : <ins className="bg-ok/15 text-ok no-underline">{p.text}</ins>}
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
