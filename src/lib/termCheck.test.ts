import { describe, expect, it } from 'vitest'
import { checkSentence } from './termCheck'

const soul = { source: '영혼각인', target: 'Soul Mark', forbidden: ['Spirit Seal'] }
const types = (src: string, tr: string, g = [soul]) => checkSentence(src, tr, g).map((v) => v.type).sort()

describe('용어 검사 (AC-06)', () => {
  const src = '그는 영혼각인을 새겼다'
  it('AC-06-1 금지 표현 사용 → 누락 1 + 금지 1', () => expect(types(src, 'He carved a Spirit Seal.')).toEqual(['FORBIDDEN', 'MISSING']))
  it('AC-06-2 정해진 번역 → 0건', () => expect(types(src, 'He carved his Soul Mark.')).toEqual([]))
  it('AC-06-3 대소문자·복수형 허용 → 0건', () => expect(types(src, 'He carved two soul marks.')).toEqual([]))
  it('AC-06-4 원문에 용어 없음 → 0건', () => expect(types('그는 검을 들었다', 'He carved a Spirit Seal.')).toEqual([]))
  it('AC-06-5 정해진 번역 구간을 가린 뒤 금지 표현 검사', () => {
    const g = [{ ...soul, forbidden: ['Mark'] }]
    expect(types(src, 'He carved his Soul Mark.', g)).toEqual([])
    expect(types(src, 'He carved a Mark.', g)).toEqual(['FORBIDDEN', 'MISSING'])
  })
  it('AC-06-6 긴 용어 우선, 안쪽 짧은 용어는 건너뜀', () => {
    const g = [{ source: '각인', target: 'Imprint', forbidden: [] }, soul]
    expect(types('영혼각인을 새겼다', 'He carved a Soul Mark.', g)).toEqual([])
  })
})
