import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { LangProvider } from '@/lib/i18n'
import HeardFromCard from '@/components/HeardFromCard'

/** heard_about_us_test_plan.md U3–U7 (stories A1–A3, B1, D1). */
type Call = { url: string; init?: RequestInit }
const calls: Call[] = []
let apiOk = true

beforeEach(() => {
  calls.length = 0
  apiOk = true
  window.localStorage.clear()
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', 'phc_test')
  vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init })
    if (String(url).includes('/capture/')) return new Response('{}')
    if (!apiOk) throw new Error('network down')
    return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response
  }))
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  Object.defineProperty(navigator, 'globalPrivacyControl', { value: undefined, configurable: true })
})

const apiCalls = () => calls.filter((c) => c.url.includes('/eligibility/'))
const events = () => calls.filter((c) => c.url.includes('/capture/')).map((c) => JSON.parse(String(c.init!.body)))

describe('HeardFromCard', () => {
  it('shows the nine choices in order, each a 44px touch target in a two-column grid, with Skip and the helper line', () => {
    render(<HeardFromCard token="tok_1" outcome="fit_trial" />)
    expect(screen.getByRole('heading', { name: 'One quick question: how did you hear about us?' })).toBeInTheDocument()
    expect(screen.getByText('Optional. It tells us where to reach more families.')).toBeInTheDocument()
    const group = screen.getByRole('group', { name: /how did you hear about us/ })
    const pills = Array.from(group.querySelectorAll('button')).map((b) => b.textContent)
    expect(pills).toEqual([
      'Facebook post or ad', 'A Facebook group', 'Google or other search', 'Friend or family', 'Someone in prison or jail',
      'Support or family group', 'Lawyer or legal aid', 'News, radio or podcast', 'Somewhere else',
    ])
    for (const b of Array.from(group.querySelectorAll('button'))) expect(b.className).toContain('min-h-[44px]')
    expect(group.className).toContain('grid-cols-2')
    expect(screen.getByRole('button', { name: 'Somewhere else' }).className).toContain('col-span-2')
    expect(screen.getByTestId('heard-skip')).toHaveTextContent('Skip')
  })

  it('one tap saves the code, says thank you, moves focus there and remembers the answer', async () => {
    render(<HeardFromCard token="tok_1" outcome="fit_trial" />)
    fireEvent.click(screen.getByRole('button', { name: 'A Facebook group' }))
    const thanks = await screen.findByTestId('heard-thanks')
    expect(thanks).toHaveTextContent('Thank you.')
    await waitFor(() => expect(document.activeElement).toBe(thanks))
    expect(apiCalls()).toHaveLength(1)
    expect(apiCalls()[0].url).toMatch(/\/eligibility\/draft\/tok_1\/source$/)
    expect(apiCalls()[0].init?.method).toBe('POST')
    expect(JSON.parse(String(apiCalls()[0].init!.body))).toEqual({ heardFrom: 'facebook_group' })
    expect(window.localStorage.getItem('snl_heard')).toBe('answered')
    expect(screen.queryByRole('group')).toBeNull()
  })

  it('Skip hides the card, remembers it, posts nothing and hands focus back', () => {
    const onSkip = vi.fn()
    render(<HeardFromCard token="tok_1" outcome="not_fit_other" onSkip={onSkip} />)
    fireEvent.click(screen.getByTestId('heard-skip'))
    expect(screen.queryByTestId('heard-card')).toBeNull()
    expect(window.localStorage.getItem('snl_heard')).toBe('skipped')
    expect(apiCalls()).toHaveLength(0)
    expect(onSkip).toHaveBeenCalledOnce()
  })

  it('a failed save still says thank you — never an error for something optional', async () => {
    apiOk = false
    render(<HeardFromCard token="tok_1" outcome="fit_trial" />)
    fireEvent.click(screen.getByRole('button', { name: 'Somewhere else' }))
    expect(await screen.findByTestId('heard-thanks')).toHaveTextContent('Thank you.')
    expect(screen.queryByText(/error|try again|went wrong/i)).toBeNull()
  })

  it('a double tap posts once — the pills lock while saving', async () => {
    render(<HeardFromCard token="tok_1" outcome="fit_trial" />)
    const pill = screen.getByRole('button', { name: 'Friend or family' })
    fireEvent.click(pill)
    fireEvent.click(pill)
    fireEvent.click(screen.getByRole('button', { name: 'Lawyer or legal aid' }))
    await screen.findByTestId('heard-thanks')
    expect(apiCalls()).toHaveLength(1)
    expect(JSON.parse(String(apiCalls()[0].init!.body))).toEqual({ heardFrom: 'family_friend' })
  })

  it('Spanish shows Spanish words and stores the same code', async () => {
    window.localStorage.setItem('snl_lang', 'es')
    render(<LangProvider><HeardFromCard token="tok_es" outcome="fit_plea" /></LangProvider>)
    expect(await screen.findByRole('heading', { name: 'Una pregunta rápida: ¿cómo supo de nosotros?' })).toBeInTheDocument()
    expect(screen.getByTestId('heard-skip')).toHaveTextContent('Omitir')
    fireEvent.click(screen.getByRole('button', { name: 'Un grupo de Facebook' }))
    expect(await screen.findByTestId('heard-thanks')).toHaveTextContent('Gracias.')
    expect(JSON.parse(String(apiCalls()[0].init!.body))).toEqual({ heardFrom: 'facebook_group' })
  })

  it('analytics get the code and the outcome only — no personal data', async () => {
    render(<HeardFromCard token="tok_1" outcome="fit_trial" />)
    fireEvent.click(screen.getByRole('button', { name: 'Google or other search' }))
    await screen.findByTestId('heard-thanks')
    const [e] = events()
    expect(e.event).toBe('snl.check.source_answered')
    const { heardFrom, outcome, path, source } = e.properties
    expect({ heardFrom, outcome, source }).toEqual({ heardFrom: 'search', outcome: 'fit_trial', source: 'web' })
    expect(typeof path).toBe('string')
    expect(Object.keys(e.properties).filter((k) => !['heardFrom', 'outcome', 'path', 'source'].includes(k) && !k.startsWith('utm_'))).toEqual([])
    expect(JSON.stringify(e)).not.toContain('tok_1')
  })

  it('Global Privacy Control: nothing goes to analytics, the answer is still saved', async () => {
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true, configurable: true })
    render(<HeardFromCard token="tok_1" outcome="fit_trial" />)
    fireEvent.click(screen.getByRole('button', { name: 'News, radio or podcast' }))
    await screen.findByTestId('heard-thanks')
    expect(events()).toHaveLength(0)
    expect(apiCalls()).toHaveLength(1)
  })
})
