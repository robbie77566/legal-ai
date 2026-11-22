import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { captureAb, visitSource } from '@/lib/ab'

/**
 * Facebook posts link with utm tags (2026-11-22): the landing view and the
 * button click must carry them, first-party, even when the click happens
 * on a later page of the same visit.
 */
describe('visit source on first-party events', () => {
  const sent: Array<Record<string, unknown>> = []
  beforeEach(() => {
    sent.length = 0
    window.sessionStorage.clear()
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', 'phc_test')
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body))
      return new Response('{}')
    }))
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    window.history.replaceState(null, '', '/')
  })

  it('reads the utm tags off the landing URL and keeps them for the session', () => {
    window.history.replaceState(null, '', '/review?utm_source=facebook&utm_medium=group&utm_campaign=launch_jan&fbclid=abc')
    expect(visitSource()).toEqual({ utm_source: 'facebook', utm_medium: 'group', utm_campaign: 'launch_jan' })
    window.history.replaceState(null, '', '/how-it-works')
    expect(visitSource()).toEqual({ utm_source: 'facebook', utm_medium: 'group', utm_campaign: 'launch_jan' })
  })

  it('the click event carries the page and the source; nothing extra without tags', () => {
    window.history.replaceState(null, '', '/review?utm_source=facebook&utm_medium=page&utm_content=post_2')
    captureAb('snl.check_cta_click', { position: 'hero' })
    expect(sent[0].properties).toMatchObject({ position: 'hero', path: '/review', utm_source: 'facebook', utm_medium: 'page', utm_content: 'post_2', source: 'web' })

    window.sessionStorage.clear()
    window.history.replaceState(null, '', '/')
    captureAb('snl.landing_view')
    expect(sent[1].properties).toEqual({ path: '/', source: 'web' })
  })
})
