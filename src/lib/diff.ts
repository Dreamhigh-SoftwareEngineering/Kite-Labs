export const normalize = (s: string) => s.trim().replace(/\s+/g, ' ')

export interface DiffPart {
  op: 'eq' | 'del' | 'add'
  text: string
}

// 단어 단위 LCS 차이
export function wordDiff(a: string, b: string): DiffPart[] {
  const x = normalize(a).split(' ').filter(Boolean)
  const y = normalize(b).split(' ').filter(Boolean)
  const dp = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0))
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const out: DiffPart[] = []
  let i = 0
  let j = 0
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) out.push({ op: 'eq', text: x[i++] }), j++
    else if (j < y.length && (i === x.length || dp[i][j + 1] >= dp[i + 1][j])) out.push({ op: 'add', text: y[j++] })
    else out.push({ op: 'del', text: x[i++] })
  }
  return out
}

// F-09 불일치: 정규화 후 모두 같지 않으면 불일치
export const isDisagree = (texts: string[]) => new Set(texts.map(normalize)).size > 1
