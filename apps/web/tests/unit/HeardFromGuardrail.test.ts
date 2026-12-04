import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'

/**
 * heard_about_us_test_plan.md U12 — story D1. The "how did you hear about
 * us" answer is marketing data: it must never reach eligibility routing,
 * case setup, the report, any email, or the family's case pages.
 */
const ROOT = path.resolve(__dirname, '../../../..')
const GUARDED = [
  'apps/web/lib/eligibility.ts',
  'apps/api/src/services/case-setup.service.ts',
  'packages/reports',
  'packages/email',
  'apps/web/app/(daybreak)/case',
  'apps/api/src/routes/intake.ts',
  'apps/api/src/routes/cases.ts',
]
const FORBIDDEN = /heardFrom|HEARD_FROM|heard-from|CheckSource|checkSource/

function files(p: string): string[] {
  const abs = path.join(ROOT, p)
  if (!fs.existsSync(abs)) throw new Error(`guarded path is missing: ${p}`)
  if (fs.statSync(abs).isFile()) return [abs]
  return fs.readdirSync(abs, { withFileTypes: true }).flatMap((d) =>
    d.name === 'node_modules' || d.name === 'tests' ? [] : d.isDirectory() ? files(path.join(p, d.name)) : /\.(ts|tsx)$/.test(d.name) ? [path.join(abs, d.name)] : []
  )
}

describe('heard-from never leaves marketing (D1)', () => {
  it.each(GUARDED)('%s does not read it', (p) => {
    const found = files(p).filter((f) => FORBIDDEN.test(fs.readFileSync(f, 'utf8')))
    expect(found.map((f) => path.relative(ROOT, f))).toEqual([])
  })

  it('the API accepts it only as a fixed choice, never free text', () => {
    const src = fs.readFileSync(path.join(ROOT, 'apps/api/src/routes/eligibility.ts'), 'utf8')
    expect(src).toMatch(/heardFrom: z\.enum\(HEARD_FROM_CODES\)/)
    const checkout = fs.readFileSync(path.join(ROOT, 'apps/api/src/routes/checkout.ts'), 'utf8')
    expect(checkout).toMatch(/heardFrom: z\.enum\(HEARD_FROM_CODES\)/)
  })
})
