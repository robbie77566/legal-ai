import { test, expect } from '@playwright/test'

/**
 * Closed mode in a real browser (docs/operations/site_closure.md). Runs only
 * when EXPECT_SITE_CLOSED is set — the staging run sets it while the site is
 * closed; CI builds the site open and skips this file. The API check runs
 * when E2E_API_URL names the api the site talks to.
 */
test.skip(!process.env.EXPECT_SITE_CLOSED, 'the site is open — set EXPECT_SITE_CLOSED to check closed mode')

const API = process.env.E2E_API_URL

test.describe('closed site', () => {
  test('every page that sold or started new work lands on the closure notice', async ({ page }) => {
    for (const path of ['/', '/review', '/check', '/buy', '/pricing', '/how-it-works', '/faq', '/sample-report', '/learn', '/for-counsel', '/for-counsel/signup', '/for-offices', '/counsel/join']) {
      await page.goto(path)
      await expect(page, path).toHaveURL(/\/closed$/)
      await expect(page.getByTestId('closed-page'), path).toBeVisible()
    }
  })

  test('the notice says it plainly, offers sign-in, a person and the LRIS, and reads in Spanish', async ({ page }) => {
    await page.goto('/closed')
    await expect(page.locator('h1')).toContainText('has closed')
    await expect(page.getByTestId('closed-door')).toHaveAttribute('href', '/auth/signin')
    await expect(page.getByRole('link', { name: /Lawyer Referral/ })).toBeVisible()
    await expect(page.getByTestId('closure-banner')).toHaveCount(0) // the page says it in full
    await expect(page.getByRole('link', { name: /check my case free/i })).toHaveCount(0)
    await page.getByTestId('lang-switch').click()
    await expect(page.locator('h1')).toContainText('ha cerrado')
  })

  test('the pages that stay open carry the banner and no way to buy', async ({ page }) => {
    for (const path of ['/terms', '/privacy', '/contact']) {
      await page.goto(path)
      await expect(page, path).toHaveURL(new RegExp(`${path}$`))
      await expect(page.getByTestId('closure-banner'), path).toBeVisible()
      await expect(page.getByRole('link', { name: /check my case free|start another review/i }), path).toHaveCount(0)
      await expect(page.getByTestId('footer-for-counsel'), path).toHaveCount(0)
    }
  })

  test('sign-in still works for existing customers', async ({ page }) => {
    await page.goto('/auth/signin')
    await expect(page).toHaveURL(/\/auth\/signin/)
    await expect(page.locator('h1')).toContainText('Sign in to your account')
    await expect(page.getByTestId('closure-banner')).toBeVisible()
  })

  test('the api refuses new business with 410 and leaves its health check alone', async ({ request }) => {
    test.skip(!API, 'E2E_API_URL not set')
    for (const path of ['/eligibility/draft', '/buy/account', '/checkout/session', '/counsel/signup']) {
      const res = await request.post(`${API}${path}`, { data: {} })
      expect(res.status(), path).toBe(410)
      expect((await res.json()).closed, path).toBe(true)
    }
    expect((await request.get(`${API}/healthz`)).ok()).toBe(true)
  })
})
