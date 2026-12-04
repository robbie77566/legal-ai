import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

// First-time buyer: no account yet, so the account step is shown.
vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: null, status: 'unauthenticated' }),
  signIn: vi.fn(async () => ({ error: undefined })),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams('') }))
import BuyPage from '@/app/(daybreak)/buy/page'

/** heard_about_us_test_plan.md U9 — the account step's second chance (A4). */
const calls: Array<{ url: string; init?: RequestInit }> = []
beforeEach(() => {
  calls.length = 0
  window.localStorage.clear()
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/buy')
  window.sessionStorage.setItem('snl_utm', JSON.stringify({ utm_source: 'facebook', utm_content: 'a2' }))
  vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url)
    calls.push({ url: u, init })
    if (u.endsWith('/checkout/session')) return { ok: true, status: 200, json: async () => ({ url: '#paid' }) } as Response
    return { ok: true, status: 200, json: async () => ({ ok: true, ackedAt: null }) } as Response
  }))
})

async function toAccountStep() {
  render(<BuyPage />)
  fireEvent.click(await screen.findByRole('checkbox'))
  fireEvent.click(screen.getByRole('button', { name: /^Continue/ }))
  await screen.findByRole('heading', { name: 'Create your account' })
}

async function submit() {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'fam@example.com' } })
  fireEvent.change(screen.getByTestId('password-input'), { target: { value: 'Sunrise-2026' } })
  fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }))
  await waitFor(() => expect(calls.some((c) => c.url.endsWith('/checkout/session'))).toBe(true))
  return JSON.parse(String(calls.find((c) => c.url.endsWith('/checkout/session'))!.init!.body))
}

describe('buy — account step asks once more when the check did not', () => {
  it('shows the optional select and sends the chosen code with the visit tag', async () => {
    await toAccountStep()
    const select = screen.getByLabelText('How did you hear about us? (optional)') as HTMLSelectElement
    expect(select.options[0].text).toBe('Choose one (optional)')
    expect(select.options).toHaveLength(10)
    fireEvent.change(select, { target: { value: 'lawyer' } })
    const body = await submit()
    expect(body.heardFrom).toBe('lawyer')
    expect(body.visit).toEqual({ utm_source: 'facebook', utm_content: 'a2' })
  })

  it('left empty, sends no answer — it stays optional', async () => {
    await toAccountStep()
    const body = await submit()
    expect(body).not.toHaveProperty('heardFrom')
  })

  it('is not shown when this browser already answered on the check', async () => {
    window.localStorage.setItem('snl_heard', 'answered')
    await toAccountStep()
    expect(screen.queryByTestId('buy-heard-from')).toBeNull()
  })

  it('is shown when the check was skipped — skipping is not an answer', async () => {
    window.localStorage.setItem('snl_heard', 'skipped')
    await toAccountStep()
    expect(screen.getByTestId('buy-heard-from')).toBeInTheDocument()
  })
})
