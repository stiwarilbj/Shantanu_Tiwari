import { expect, test } from '@playwright/test'

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => localStorage.setItem('evolution.tour', '1'))
})

async function openReferencePreference(page) {
  await page.getByRole('button', { name: 'Simulation Settings' }).click()
  await page.getByRole('button', { name: 'Advanced', exact: true }).click()
  await page.getByRole('button', { name: 'Controls & Settings Reference', exact: true }).click()
  return page.getByRole('combobox', { name: 'Open reference in' })
}

async function startLiveRun(page) {
  await page.goto('./')
  await page.getByRole('button', { name: 'Simulation Settings' }).click()
  await page.getByRole('button', { name: 'Advanced', exact: true }).click()
  await page.getByRole('button', { name: 'Day length', exact: true }).click()
  await page.getByRole('combobox', { name: 'End each day' }).selectOption('timed')
  await page.getByRole('spinbutton', { name: 'Seconds per day', exact: true }).fill('30')
  await page.getByRole('button', { name: 'Basic', exact: true }).click()
  await page.getByLabel('Run name').fill('Active world')
  await page.getByRole('button', { name: /^Watch live/ }).click()
  await page.getByRole('button', { name: 'Evolve!' }).click()
  await expect(page.getByRole('button', { name: 'Run options' })).toHaveText('Day 1 / 50 · Ready')
}

function elapsed(page) {
  return page.getByRole('progressbar', { name: 'Current day elapsed' })
}

test('opens the reference in a new tab and finds an advanced setting', async ({ page: simulator }) => {
  await simulator.goto('./')
  await expect(simulator).toHaveURL(/\/viewer$/)
  const runUrl = simulator.url()
  const referenceLink = simulator.locator('.app-header').getByRole('link', { name: 'Controls & Settings Reference' })
  await expect(referenceLink).toHaveText('Controls & Settings Reference')
  const [page] = await Promise.all([
    simulator.waitForEvent('popup'),
    referenceLink.press('Enter'),
  ])
  await expect(simulator).toHaveURL(runUrl)
  await expect(page).toHaveURL(/\/reference\.html$/)
  const title = page.getByRole('heading', { name: 'Controls & Settings Reference', level: 1 })
  await expect(title).toBeVisible()
  await expect(page).toHaveTitle('Controls & Settings Reference · Evolution Simulator')
  const prose = await page.locator('.reference-intro p, .reference-entry dd').allTextContents()
  expect(prose.filter(text => /\.(?=\s|$)/.test(text))).toEqual([])
  await expect(page.getByText(/Default 0\.6 seconds/)).toBeVisible()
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
  await input.fill('open reference in')
  await expect(page.locator('#run-charts').getByText('Open reference in', { exact: true })).toBeVisible()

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

  await simulator.getByRole('button', { name: 'Run options' }).click()
  await simulator.getByRole('button', { name: 'Show tour', exact: true }).click()
  const tour = simulator.getByRole('dialog', { name: 'Explore the tabletop' })
  const [fromTour] = await Promise.all([
    simulator.waitForEvent('popup'),
    tour.getByRole('link', { name: 'Controls & Settings Reference' }).click(),
  ])
  await expect(fromTour).toHaveURL(/\/reference\.html$/)
  await fromTour.close()
  await tour.getByRole('button', { name: 'Close tour' }).click()

  await simulator.getByRole('link', { name: 'About', exact: true }).click()
  const [fromAbout] = await Promise.all([
    simulator.waitForEvent('popup'),
    simulator.getByRole('main').getByRole('link', { name: 'Controls & Settings Reference' }).click(),
  ])
  await expect(fromAbout).toHaveURL(/\/reference\.html$/)
  await expect(simulator).toHaveURL(/\/about$/)
})

test('same-tab reference returns to the paused run and remembers the preference', async ({ page, context }) => {
  await startLiveRun(page)
  const preference = await openReferencePreference(page)
  await expect(preference).toHaveValue('new')
  await preference.selectOption('same')
  await page.getByRole('button', { name: 'Close settings' }).click()
  const runUrl = page.url()
  const reference = page.locator('.app-header').getByRole('link', { name: 'Controls & Settings Reference' })
  await expect(reference).not.toHaveAttribute('target', '_blank')
  await page.getByRole('button', { name: 'More playback actions' }).click()
  await page.getByRole('button', { name: 'Step one tick', exact: true }).click()
  await expect(elapsed(page)).toHaveAttribute('aria-valuenow', '0.1')
  await reference.press('Enter')
  await expect(page).toHaveURL(/\/reference\.html\?return=/)
  expect(context.pages()).toHaveLength(1)
  await page.getByRole('link', { name: '← Evolution Simulator' }).click()
  await expect(page).toHaveURL(runUrl)
  await expect(page.getByRole('button', { name: 'Run options' })).toHaveText('Day 1 / 50 · Paused')
  await expect(elapsed(page)).toHaveAttribute('aria-valuenow', '0.1')
  await expect(await openReferencePreference(page)).toHaveValue('same')
  await page.getByRole('button', { name: 'Close settings' }).click()
  await page.getByRole('link', { name: 'About', exact: true }).click()
  const aboutUrl = page.url()
  await page.getByRole('main').getByRole('link', { name: 'Controls & Settings Reference' }).click()
  await expect(page).toHaveURL(/\/reference\.html\?return=/)
  await page.getByRole('link', { name: '← Evolution Simulator' }).click()
  await expect(page).toHaveURL(aboutUrl)
})

test('restores live progress after reload and after closing and reopening the simulator', async ({ page, context }) => {
  // Simulate a tab closing before the worker can save its regular checkpoint.
  await context.addInitScript(() => {
    const NativeWorker = window.Worker
    window.Worker = class extends NativeWorker {
      postMessage(data) {
        if (data.type !== 'checkpoint') super.postMessage(data)
      }
    }
  })
  await startLiveRun(page)
  const runUrl = page.url()
  const currentTime = async tab => Number(await elapsed(tab).getAttribute('aria-valuenow'))
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect.poll(() => currentTime(page)).toBeGreaterThanOrEqual(0.3)
  const beforeReload = await currentTime(page)
  await page.reload()
  await expect(page).toHaveURL(runUrl)
  await expect(page.getByRole('button', { name: 'Run options' })).toHaveText('Day 1 / 50 · Paused')
  const restoredTime = await currentTime(page)
  expect(restoredTime).toBeGreaterThanOrEqual(beforeReload)

  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect.poll(() => currentTime(page)).toBeGreaterThan(restoredTime)
  const beforeClose = await currentTime(page)
  await page.close()
  const reopened = await context.newPage()
  await reopened.goto('./')
  await expect(reopened).toHaveURL(runUrl)
  await expect(reopened.getByRole('button', { name: 'Run options' })).toHaveText('Day 1 / 50 · Paused')
  expect(await currentTime(reopened)).toBeGreaterThanOrEqual(beforeClose)
})

test('reopens a scrubbed replay at the same position', async ({ page }) => {
  await page.goto('./')
  const timeline = page.getByRole('slider', { name: 'Replay time' })
  await timeline.press('Home')
  await timeline.press('ArrowRight')
  const runUrl = page.url()
  const time = await timeline.inputValue()
  expect(Number(time)).toBeGreaterThan(0)
  await page.reload()
  await expect(page).toHaveURL(runUrl)
  await expect(timeline).toHaveValue(time)
})

test.describe('on a phone', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 320, height: 580 } })

  test('opens, reads, and prints the complete reference', async ({ page: simulator }) => {
    await simulator.goto('./')
    const referenceLink = simulator.locator('.app-header').getByRole('link', { name: 'Controls & Settings Reference' })
    await expect(referenceLink).toBeInViewport({ ratio: 1 })
    const [page] = await Promise.all([
      simulator.waitForEvent('popup'),
      referenceLink.tap(),
    ])
    await expect(page.getByRole('heading', { name: 'Controls & Settings Reference', level: 1 })).toBeVisible()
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
