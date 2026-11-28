import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('evolution.tour', '1'))
})

test('opens the reference in a new tab and finds an advanced setting', async ({ page: simulator }) => {
  await simulator.goto('./')
  await expect(simulator).toHaveURL(/\/viewer$/)
  const runUrl = simulator.url()
  const referenceLink = simulator.locator('.app-header').getByRole('link', { name: 'Controls & settings reference' })
  await expect(referenceLink).toHaveText('Reference')
  const [page] = await Promise.all([
    simulator.waitForEvent('popup'),
    referenceLink.press('Enter'),
  ])
  await expect(simulator).toHaveURL(runUrl)
  await expect(page).toHaveURL(/\/reference\.html$/)
  const title = page.getByRole('heading', { name: 'Controls & settings reference' })
  await expect(title).toBeVisible()
  await expect(title).toHaveCSS('font-family', '"Lab Mono", monospace')
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(36, 36, 36)')
  if (process.env.PAGES_URL) {
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible()
  }

  const input = page.getByRole('searchbox', { name: 'Find a control or setting' })
  const behavior = page.locator('#creature-behavior')
  await input.fill('foraging plant memory')
  await expect(behavior.getByRole('heading', { name: /Settings → Advanced → Creature behavior → Foraging decisions/ })).toBeVisible()
  await expect(behavior.getByText('Plant memory (seconds)', { exact: true })).toBeVisible()
  await expect(page.locator('#field-food')).toBeHidden()

  await input.fill('board appearance food size')
  await expect(page.locator('#styles').getByText('Food size', { exact: true })).toBeVisible()
  await input.fill('species colors')
  await expect(page.locator('#styles').getByText('Species color picker', { exact: true })).toBeVisible()

  await input.fill('zzneverfound')
  await expect(page.getByText(/^No matches/)).toBeVisible()
  await page.getByRole('button', { name: 'Clear', exact: true }).press('Enter')
  await expect(input).toBeFocused()
  await expect(input).toBeEmpty()
  await expect(page.locator('#field-food')).toBeVisible()
  const sections = page.getByRole('navigation', { name: 'Reference sections' })
  await sections.getByRole('link', { name: 'Reading the board' }).click()
  await expect(page).toHaveURL(/#board$/)
  const board = page.locator('#board')
  await expect(board.getByRole('heading', { name: 'Reading the board' })).toBeInViewport()
  await input.fill('board refuge border')
  await expect(board.getByText('Refuge border', { exact: true })).toBeVisible()
  await expect(board.getByText('Food-credit dots', { exact: true })).toBeHidden()
  await page.getByRole('button', { name: 'Clear', exact: true }).click()
  await sections.getByRole('link', { name: 'Compare runs' }).click()
  await expect(page).toHaveURL(/#compare$/)
  await expect(page.locator('#compare-title')).toBeInViewport()

  await page.getByRole('link', { name: '← Evolution Simulator' }).click()
  await expect(page.getByRole('button', { name: 'Simulation Settings' })).toBeEnabled()
  await page.close()

  await simulator.getByRole('link', { name: 'About', exact: true }).click()
  const [fromAbout] = await Promise.all([
    simulator.waitForEvent('popup'),
    simulator.getByRole('main').getByRole('link', { name: 'Controls & settings reference' }).click(),
  ])
  await expect(fromAbout).toHaveURL(/\/reference\.html$/)
  await expect(simulator).toHaveURL(/\/about$/)
})

test.describe('on a phone', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 320, height: 580 } })

  test('opens, reads, and prints the complete reference', async ({ page: simulator }) => {
    await simulator.goto('./')
    const referenceLink = simulator.locator('.app-header').getByRole('link', { name: 'Controls & settings reference' })
    await expect(referenceLink).toBeInViewport({ ratio: 1 })
    const [page] = await Promise.all([
      simulator.waitForEvent('popup'),
      referenceLink.tap(),
    ])
    await expect(page.getByRole('heading', { name: 'Controls & settings reference' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
    const input = page.getByRole('searchbox', { name: 'Find a control or setting' })
    await input.fill('prey size')
    await expect(page.locator('#settings-basic')).toBeHidden()
    await expect(page.getByText('Test an encounter → Hunter size and Prey size', { exact: true })).toBeVisible()

    await page.evaluate(() => { window.print = () => document.body.setAttribute('data-print-opened', 'true') })
    await page.getByRole('button', { name: 'Print reference' }).tap()
    await expect(page.locator('body')).toHaveAttribute('data-print-opened', 'true')
    await page.emulateMedia({ media: 'print' })
    await expect(page.locator('#board').getByText('Creature thought bubble', { exact: true })).toBeVisible()
    await expect(page.locator('#settings-basic')).toBeVisible()
    await expect(page.locator('#walkthrough')).toBeVisible()
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await expect(input).toBeHidden()
    await expect(page.getByRole('button', { name: 'Print reference' })).toBeHidden()
  })
})
