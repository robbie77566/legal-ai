import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import EligibilityCheck from '@/app/(daybreak)/check/page'

/** heard_about_us_test_plan.md U8 — the card on the free check's result (A1, A2, B1). */
const calls: Array<{ url: string; init?: RequestInit }> = []
beforeEach(() => {
  calls.length = 0
  window.localStorage.clear()
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/check?utm_source=facebook&utm_medium=group&utm_content=g1')
  vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url)
    calls.push({ url: u, init })
    if (u.includes('/eligibility/draft/tok_old') && !init?.method) {
      return { ok: true, status: 200, json: async () => ({ answers: { jurisdiction: 'federal' }, outcome: 'not_fit_other' }) } as Response
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, token: 'tok_new' }) } as Response
  }))
})

const click = (label: RegExp) => fireEvent.click(screen.getByRole('radio', { name: label }))
const finishFit = () => {
  click(/Texas state court/); click(/Felony/); click(/^No$/); click(/In prison/)
  click(/A trial/); click(/It was decided/); click(/^No$/); click(/^No$/)
}

describe('free check — how did you hear about us', () => {
  it('sends the visit tag with the draft and shows the card under the result, after the Continue button', async () => {
    render(<EligibilityCheck />)
    finishFit()
    const card = await screen.findByTestId('heard-card')
    const draft = calls.find((c) => c.url.endsWith('/eligibility/draft') && c.init?.method === 'POST')!
    expect(JSON.parse(String(draft.init!.body)).visit).toEqual({ utm_source: 'facebook', utm_medium: 'group', utm_content: 'g1' })
    const cta = screen.getByRole('link', { name: /Continue — \$299/ })
    // The card follows the call to action in the page — it never sits above it.
    expect(cta.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'A Facebook group' }))
    await screen.findByTestId('heard-thanks')
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/eligibility/draft/tok_new/source'))).toBe(true))
  })

  it('shows for not-a-fit outcomes too', async () => {
    render(<EligibilityCheck />)
    click(/federal court/)
    expect(await screen.findByTestId('outcome-notfit')).toBeInTheDocument()
    expect(await screen.findByTestId('heard-card')).toBeInTheDocument()
  })

  it.each(['answered', 'skipped'])('does not ask again once this browser has %s', async (state) => {
    window.localStorage.setItem('snl_heard', state)
    render(<EligibilityCheck />)
    finishFit()
    await waitFor(() => expect(window.sessionStorage.getItem('snl_draft_token')).toBe('tok_new'))
    expect(screen.queryByTestId('heard-card')).toBeNull()
  })

  it('skipping hands focus back to the outcome heading', async () => {
    render(<EligibilityCheck />)
    finishFit()
    fireEvent.click(await screen.findByTestId('heard-skip'))
    expect(screen.queryByTestId('heard-card')).toBeNull()
    expect(document.activeElement?.tagName).toBe('H2')
    expect(document.activeElement).toHaveTextContent('This looks like a fit.')
  })

  it('a resumed check asks with the stored draft token', async () => {
    window.localStorage.setItem('snl_draft_token', 'tok_old')
    render(<EligibilityCheck />)
    fireEvent.click(await screen.findByTestId('resume-yes'))
    fireEvent.click(await screen.findByRole('button', { name: 'Somewhere else' }))
    await screen.findByTestId('heard-thanks')
    expect(calls.some((c) => c.url.endsWith('/eligibility/draft/tok_old/source') && c.init?.method === 'POST')).toBe(true)
  })
})
