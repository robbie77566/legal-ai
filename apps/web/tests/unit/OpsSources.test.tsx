import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import OpsSources from '@/app/ops/sources/page'

/** heard_about_us_test_plan.md U10 — the founder's Sources page (C1). */
const REPORT = {
  from: '2026-11-05', to: '2026-12-04',
  totals: { checks: 30, answered: 20, fits: 18, paid: 3 },
  rows: [
    { source: 'facebook_group', checks: 12, fits: 8, paid: 2 },
    { source: 'search', checks: 8, fits: 5, paid: 1 },
    { source: 'lawyer', checks: 2, fits: 1, paid: 0 },
    { source: 'not_answered', checks: 8, fits: 4, paid: 0 },
  ],
  versusTag: [
    { heardFrom: 'facebook_group', utmSource: 'facebook', checks: 6 },
    { heardFrom: 'search', utmSource: 'facebook', checks: 2 },
  ],
}
let reply: { ok: boolean; status: number; body: unknown } = { ok: true, status: 200, body: REPORT }
const urls: string[] = []

beforeEach(() => {
  urls.length = 0
  reply = { ok: true, status: 200, body: REPORT }
  vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL) => {
    urls.push(String(url))
    return { ok: reply.ok, status: reply.status, json: async () => reply.body } as Response
  }))
})

describe('/ops/sources', () => {
  it('asks for the last 30 Central days and shows the totals with the answer rate', async () => {
    render(<OpsSources />)
    const totals = await screen.findByTestId('sources-totals')
    expect(urls[0]).toMatch(/\/ops\/sources\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/)
    const [, from, to] = urls[0].match(/from=([\d-]+)&to=([\d-]+)/)!
    expect((Date.parse(to) - Date.parse(from)) / 86_400_000).toBe(29)
    expect(totals).toHaveTextContent('Finished checks 30')
    expect(totals).toHaveTextContent('Answered 20 (66.7%)')
    expect(totals).toHaveTextContent('Paid reviews 3')
  })

  it('labels each source, computes paid / checks, and greys rows with too few checks', async () => {
    render(<OpsSources />)
    const row = await screen.findByTestId('sources-row-facebook_group')
    expect(row).toHaveTextContent('A Facebook group')
    expect(row).toHaveTextContent('16.7%')
    expect(row.className).not.toContain('opacity-50')
    const few = screen.getByTestId('sources-row-lawyer')
    expect(few.className).toContain('opacity-50')
    expect(few).toHaveTextContent('too few to compare')
    expect(screen.getByTestId('sources-row-not_answered')).toHaveTextContent('Not answered')
  })

  it('shows what people said against the link they clicked', async () => {
    render(<OpsSources />)
    const table = await screen.findByTestId('sources-versus')
    expect(within(table).getByText('facebook')).toBeInTheDocument()
    const groupRow = within(table).getByText('A Facebook group').closest('tr')!
    expect(groupRow).toHaveTextContent('6')
  })

  it('never shows a name, an email or a case link', async () => {
    render(<OpsSources />)
    await screen.findByTestId('sources-table')
    expect(screen.queryByText(/@/)).toBeNull()
    expect(document.querySelector('a[href*="/ops/cases"]')).toBeNull()
  })

  it('an empty range says so', async () => {
    reply = { ok: true, status: 200, body: { ...REPORT, totals: { checks: 0, answered: 0, fits: 0, paid: 0 }, rows: [], versusTag: [] } }
    render(<OpsSources />)
    expect(await screen.findByText('No finished checks in these dates.')).toBeInTheDocument()
    expect(screen.getByTestId('sources-versus-empty')).toBeInTheDocument()
  })

  it('shows the API refusal instead of an empty page', async () => {
    reply = { ok: false, status: 403, body: { error: 'Ops administrators only' } }
    render(<OpsSources />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Ops administrators only')
  })

  it('the 7-day preset reloads with a 7-day range', async () => {
    render(<OpsSources />)
    await screen.findByTestId('sources-table')
    fireEvent.click(screen.getByTestId('sources-7'))
    await waitFor(() => expect(urls.length).toBeGreaterThan(1))
    const [, from, to] = urls.at(-1)!.match(/from=([\d-]+)&to=([\d-]+)/)!
    expect((Date.parse(to) - Date.parse(from)) / 86_400_000).toBe(6)
  })
})
