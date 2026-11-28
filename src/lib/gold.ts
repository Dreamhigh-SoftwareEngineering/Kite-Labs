export interface GoldItem {
  id: string
  source: string
  errorA: string
  errorB: string
  reference: string
  errorDescription: string
  errorType: string
  demoReviewerText: string
  demoVerdict: { verdict: string; reasons: string[] }
}

export type GoldVerdict = '교정됨' | '미교정' | '판정 불가'

export interface GoldJudgement {
  verdict: GoldVerdict
  method: '규칙' | 'AI'
  reasons: string[]
}

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()

export function judgeGold(g: GoldItem, text: string): GoldJudgement {
  const t = norm(text)
  if (t === norm(g.errorA) || t === norm(g.errorB))
    return { verdict: '미교정', method: '규칙', reasons: ['오류 삽입 번역을 그대로 제출했습니다.'] }
  // shortcut: LLM 판정 대신 데모용 저장 판정만 사용, 백엔드 단계에서 판정 모델 호출로 교체
  if (t === norm(g.demoReviewerText))
    return { verdict: g.demoVerdict.verdict as GoldVerdict, method: 'AI', reasons: g.demoVerdict.reasons }
  return { verdict: '판정 불가', method: 'AI', reasons: ['저장된 판정이 없습니다. 담당자가 직접 판정해 주세요.'] }
}

// 0..n 사이 무작위 위치
export const randomSlot = (n: number) => Math.floor(Math.random() * (n + 1))
