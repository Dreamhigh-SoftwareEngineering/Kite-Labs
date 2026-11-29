// F-06 용어 일관성 검사
export interface Term {
  source: string
  target: string
  forbidden: string[]
}

export interface Violation {
  type: 'MISSING' | 'FORBIDDEN'
  term: string
  target: string
  found?: string
  phrase?: string // 용어집의 금지 표현 원형 (대소문자·'s 차이를 합쳐 집계할 때)
  start?: number
  end?: number
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// 대소문자 무시, 단어 경계, 뒤에 s/es/'s 허용, 단어 사이 공백 1개 이상 허용
function phraseRegex(phrase: string) {
  const body = phrase.trim().split(/\s+/).map(esc).join('\\s+')
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?:es|s|'s)?(?![\\p{L}\\p{N}])`, 'giu')
}

function findAll(text: string, phrase: string) {
  return [...text.matchAll(phraseRegex(phrase))].map((m) => ({ start: m.index, end: m.index + m[0].length, text: m[0] }))
}

// 원문에 등장한 용어: 긴 용어부터, 이미 찾은 구간과 겹치는 짧은 용어는 건너뜀
export function findSourceTerms(source: string, glossary: Term[]): Term[] {
  const sorted = [...glossary].sort((a, b) => b.source.length - a.source.length)
  const taken: [number, number][] = []
  const found: Term[] = []
  for (const term of sorted) {
    let hit = false
    for (let i = source.indexOf(term.source); i !== -1; i = source.indexOf(term.source, i + 1)) {
      const end = i + term.source.length
      if (taken.some(([s, e]) => i < e && s < end)) continue
      taken.push([i, end])
      hit = true
    }
    if (hit) found.push(term)
  }
  return found
}

export function checkSentence(source: string, translation: string, glossary: Term[]): Violation[] {
  const terms = findSourceTerms(source, glossary)
  const out: Violation[] = []
  let masked = translation
  for (const t of terms) {
    const hits = findAll(translation, t.target)
    if (!hits.length) out.push({ type: 'MISSING', term: t.source, target: t.target })
    for (const h of hits) masked = masked.slice(0, h.start) + ' '.repeat(h.end - h.start) + masked.slice(h.end)
  }
  for (const t of terms)
    for (const f of t.forbidden)
      for (const h of findAll(masked, f))
        out.push({ type: 'FORBIDDEN', term: t.source, target: t.target, found: translation.slice(h.start, h.end), phrase: f, start: h.start, end: h.end })
  return out
}

// SCR-06 용어별 집계: 한 번역(문장 목록)에 대해
export interface TermStat {
  appear: number
  used: number
  missing: number
  forbidden: Record<string, number>
}

export function termStats(rows: { source: string; text: string }[], glossary: Term[]): Record<string, TermStat> {
  const stats: Record<string, TermStat> = {}
  for (const g of glossary) stats[g.source] = { appear: 0, used: 0, missing: 0, forbidden: {} }
  for (const r of rows) {
    for (const t of findSourceTerms(r.source, glossary)) {
      const s = stats[t.source]
      s.appear++
      if (findAll(r.text, t.target).length) s.used++
    }
    for (const v of checkSentence(r.source, r.text, glossary)) {
      const s = stats[v.term]
      if (v.type === 'MISSING') s.missing++
      else s.forbidden[v.phrase!] = (s.forbidden[v.phrase!] ?? 0) + 1
    }
  }
  return stats
}
