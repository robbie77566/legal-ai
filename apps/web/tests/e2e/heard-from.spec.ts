import { test, expect, type Page } from '@playwright/test'

// Closed site (docs/operations/site_closure.md): these pages redirect to
// /closed, so the open-site smoke skips and closed.spec.ts runs instead.
test.skip(!!process.env.EXPECT_SITE_CLOSED, 'the site is closed — see closed.spec.ts')

/**
 * "How did you hear about us?" in a real browser (heard_about_us_test_plan.md
 * E1–E2). The API is mocked with page.route, so this runs the same in CI (no
 * API) and against staging (no staging data written).
 */
test.use({ viewport: { width: 360, height: 780 } })

type Posted = { url: string; body: unknown }

async function mockApi(page: Page): Promise<Posted[]> {
  const posted: Posted[] = []
  await page.route('**/eligibility/draft', async (route) => {
    posted.push({ url: route.request().url(), body: route.request().postDataJSON() })
    await route.fulfill({ json: { token: 'tok_e2e' } })
  })
  await page.route('**/eligibility/draft/*/source', async (route) => {
    posted.push({ url: route.request().url(), body: route.request().postDataJSON() })
    await route.fulfill({ json: { ok: true } })
  })
  return posted
}

async function finishFitCheck(page: Page) {
  for (const name of [/Texas state court/, /Felony/, /^No$/, /In prison/, /A trial/, /It was decided/, /^No$/, /^No$/]) {
    await page.getByRole('radio', { name }).click()
  }
}

test.describe('free check — how did you hear about us', () => {
  test('phone: the card sits under the result, fits the screen in two columns, and one tap thanks the family', async ({ page }) => {
    const posted = await mockApi(page)
    await page.goto('/check?utm_source=facebook&utm_content=p1')
    await finishFitCheck(page)

    const card = page.getByTestId('heard-card')
    await expect(card).toBeVisible()
    const cta = page.getByRole('link', { name: /Continue — \$299/ })
    expect((await card.boundingBox())!.y).toBeGreaterThan((await cta.boundingBox())!.y)

    // No sideways scroll at 360px, and every pill is a 44px touch target.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    const tiles = card.getByRole('group').getByRole('button')
    await expect(tiles).toHaveCount(9)
    for (const box of await tiles.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) {
      expect(box).toBeGreaterThanOrEqual(44)
    }
    // Two columns, not a stack of nine (UX review R1).
    expect((await card.getByRole('group').boundingBox())!.height).toBeLessThanOrEqual(320)

    expect((posted[0].body as { visit: unknown }).visit).toEqual({ utm_source: 'facebook', utm_content: 'p1' })
    await page.getByRole('button', { name: 'A Facebook group' }).click()
    const thanks = page.getByTestId('heard-thanks')
    await expect(thanks).toHaveText('Thank you.')
    await expect(thanks).toBeFocused()
    const answer = posted.find((p) => p.url.endsWith('/eligibility/draft/tok_e2e/source'))
    expect(answer?.body).toEqual({ heardFrom: 'facebook_group' })

    // Same browser, a new check: not asked again.
    await page.goto('/check')
    await finishFitCheck(page)
    await expect(page.getByTestId('outcome-fit')).toBeVisible()
    await expect(page.getByTestId('heard-card')).toHaveCount(0)
  })

  test('Spanish: the card speaks Spanish and stores the same code', async ({ page }) => {
    const posted = await mockApi(page)
    await page.goto('/check?lang=es')
    await finishFitCheck(page)
    await expect(page.getByRole('heading', { name: 'Una pregunta rápida: ¿cómo supo de nosotros?' })).toBeVisible()
    await page.getByRole('button', { name: 'Alguien en prisión o cárcel' }).click()
    await expect(page.getByTestId('heard-thanks')).toHaveText('Gracias.')
    expect(posted.find((p) => p.url.includes('/source'))?.body).toEqual({ heardFrom: 'inside' })
  })
})
