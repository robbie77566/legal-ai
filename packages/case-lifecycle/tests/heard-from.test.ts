import { describe, it, expect } from 'vitest'
import { HEARD_FROM_CODES, HEARD_FROM_LABELS, isHeardFrom, centralDay } from '../index'

/** heard_about_us_test_plan.md U1–U2. */
describe('heard-from codes (D1, A3)', () => {
  it('is exactly the nine permanent codes, in display order — add, never rename or merge', () => {
    expect([...HEARD_FROM_CODES]).toEqual([
      'facebook', 'facebook_group', 'search', 'family_friend', 'inside', 'organisation', 'lawyer', 'news', 'other',
    ])
    expect(HEARD_FROM_CODES.at(-1)).toBe('other')
  })

  it('every code has a non-empty English and Spanish label, and nothing else does', () => {
    for (const lang of ['en', 'es'] as const) {
      expect(Object.keys(HEARD_FROM_LABELS[lang]).sort()).toEqual([...HEARD_FROM_CODES].sort())
      for (const code of HEARD_FROM_CODES) expect(HEARD_FROM_LABELS[lang][code].trim().length).toBeGreaterThan(0)
    }
    // Translated, not copied (Facebook keeps its name).
    expect(HEARD_FROM_LABELS.es.other).not.toBe(HEARD_FROM_LABELS.en.other)
  })

  it('isHeardFrom accepts only the codes — no case variants, free text or non-strings', () => {
    for (const code of HEARD_FROM_CODES) expect(isHeardFrom(code)).toBe(true)
    for (const bad of ['Facebook', 'FACEBOOK', 'facebook ', 'my cousin Joe', '', 'not_answered', null, undefined, 3, {}, ['facebook']]) {
      expect(isHeardFrom(bad)).toBe(false)
    }
  })
})

describe('centralDay (B1, C1)', () => {
  it('uses the Chicago civil date, not the UTC one, around midnight UTC', () => {
    expect(centralDay(new Date('2026-12-05T03:30:00Z'))).toBe('2026-12-04') // 9:30 PM CST
    expect(centralDay(new Date('2026-12-05T06:00:00Z'))).toBe('2026-12-05') // midnight CST
  })

  it('handles both daylight-saving changes', () => {
    expect(centralDay(new Date('2026-03-08T07:59:00Z'))).toBe('2026-03-08') // 1:59 AM CST, spring forward day
    expect(centralDay(new Date('2026-07-01T04:59:00Z'))).toBe('2026-06-30') // 11:59 PM CDT
    expect(centralDay(new Date('2026-07-01T05:00:00Z'))).toBe('2026-07-01') // midnight CDT
    expect(centralDay(new Date('2026-11-01T06:30:00Z'))).toBe('2026-11-01') // 1:30 AM CST after fall back
  })
})
