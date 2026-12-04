import { expect, test } from '@playwright/test'

async function openTrials(page) {
  await page.addInitScript(() => localStorage.setItem('evolution.tour', '1'))
  await page.goto('./')
  await page.getByRole('button', { name: 'Run options' }).click()
  await page.getByRole('button', { name: 'Compare runs', exact: true }).click()
  await page.getByRole('button', { name: 'Repeatable Trials', exact: true }).click()
  return page.getByRole('region', { name: 'Repeatable Trials' })
}

test('Repeatable Trials replays and reproduces scattered and clustered food across ten matched seeds @pages', async ({ page }, testInfo) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const trials = await openTrials(page)
  await expect(page).toHaveTitle('Evolution Simulator')
  await expect(trials.getByLabel('Setting to change')).toHaveValue('placement')
  await expect(trials.getByLabel('B · Variant value')).toHaveValue('patches')
  await expect(trials.getByLabel('End day')).toHaveValue('30')
  await expect(trials.getByLabel('Number of seeds')).toHaveValue('10')
  await trials.getByRole('button', { name: 'Run trial', exact: true }).click()
  const complete = trials.getByText('Completed 10 of 10 seed pairs.', { exact: true })
  await expect(complete).toBeVisible({ timeout: 25_000 })
  const table = trials.getByRole('table')
  const outcomes = await table.getByRole('row').allTextContents()
  expect(outcomes).toHaveLength(11)
  await expect(trials.getByText(/survived through Day 30/)).toHaveCount(2)
  await page.screenshot({ path: testInfo.outputPath('trials-desktop.png') })

  await trials.getByLabel('Sort pairs').selectOption('gain')
  const deltas = await table.locator('tbody tr td:nth-child(4)').allTextContents()
  expect(deltas.map(Number)).toEqual(deltas.map(Number).sort((a, b) => b - a))
  await trials.getByRole('button', { name: 'Replay pair for seed 18' }).click()
  const play = page.getByRole('button', { name: 'Play comparison', exact: true })
  const left = page.getByRole('combobox', { name: 'Left run', exact: true }).locator('option:checked')
  const right = page.getByRole('combobox', { name: 'Right run', exact: true }).locator('option:checked')
  await expect(left).toHaveText('A · Scattered food · Seed 18')
  await expect(right).toHaveText('B · Clustered food · Seed 18')
  await expect(page.getByRole('spinbutton', { name: 'Left day' })).toHaveValue('30')
  await expect(page.getByRole('spinbutton', { name: 'Right day' })).toHaveValue('9')
  await expect(play).toBeEnabled()
  await play.click()
  await expect.poll(async () => Number(await page.getByRole('slider', { name: 'Shared day progress' }).inputValue())).toBeGreaterThan(0)
  await page.reload()
  await expect(left).toHaveText('A · Scattered food · Seed 18')
  await expect(right).toHaveText('B · Clustered food · Seed 18')
  await expect(play).toBeEnabled()

  await page.getByRole('button', { name: 'Repeatable Trials', exact: true }).click()
  await trials.getByRole('button', { name: 'Saved trials', exact: true }).click()
  await expect(table.getByRole('row')).toHaveCount(11)
  await trials.getByRole('button', { name: 'Repeat with same seeds' }).click()
  await expect(complete).toBeVisible({ timeout: 25_000 })
  expect(await table.getByRole('row').allTextContents()).toEqual(outcomes)
  await expect(trials.getByLabel('Saved trial').locator('option')).toHaveCount(2)

  await page.setViewportSize({ width: 390, height: 740 })
  await expect(table).toBeVisible()
  const widths = await trials.evaluate(panel => ({ content: panel.scrollWidth, panel: panel.clientWidth }))
  expect(widths.content).toBeLessThanOrEqual(widths.panel)
  await table.scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('trials-mobile.png') })
  expect(errors).toEqual([])
})

test('canceling a trial keeps only matched pairs, separate from the Run Library', async ({ page }) => {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker
    window.Worker = class extends NativeWorker {
      postMessage(message) {
        if (message.type === 'init' && message.config.seed === 333) return
        return super.postMessage(message)
      }
    }
  })
  const trials = await openTrials(page)
  await trials.getByRole('combobox', { name: 'Seeds', exact: true }).selectOption('list')
  await trials.getByRole('textbox', { name: 'Seed list', exact: true }).fill('331, 331')
  await trials.getByRole('button', { name: 'Run trial', exact: true }).click()
  await expect(trials.getByRole('alert')).toHaveText('Enter each seed only once.')
  await trials.getByRole('textbox', { name: 'Seed list', exact: true }).fill('331, 333')
  await trials.getByRole('button', { name: 'Run trial', exact: true }).click()
  await expect(trials.getByText(/Pair 2 of 2 · Seed 333/)).toBeVisible()
  await trials.getByRole('button', { name: 'Cancel trial' }).click()
  await expect(trials.getByText('Canceled after 1 of 2 seed pairs.')).toBeVisible()
  await expect(trials.getByRole('table').getByRole('row')).toHaveCount(2)
  await trials.getByRole('button', { name: 'Replay pair for seed 331' }).click()
  await expect(page.getByRole('button', { name: 'Play comparison', exact: true })).toBeEnabled()

  await page.locator('.compare-page > header').getByRole('button', { name: 'Run Library' }).click()
  const library = page.getByRole('dialog', { name: 'Run Library' })
  await expect(library).toBeVisible()
  await expect(library.locator('article')).toHaveCount(1)
  await library.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await page.getByRole('button', { name: 'Repeatable Trials', exact: true }).click()
  await trials.getByRole('button', { name: 'Delete trial', exact: true }).click()
  await trials.getByRole('button', { name: 'Confirm delete', exact: true }).click()
  await expect(trials.getByText('No saved trials yet.')).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Left run', exact: true }).locator('option:checked')).toHaveText(/Starter field/)
  const counts = await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('evolution-simulator')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const transaction = db.transaction(['trialRuns', 'trialSets'])
      const reads = ['trialRuns', 'trialSets'].map(name => transaction.objectStore(name).count())
      transaction.oncomplete = () => { db.close(); resolve(reads.map(read => read.result)) }
      transaction.onabort = () => { db.close(); reject(transaction.error) }
    }
  }))
  expect(counts).toEqual([0, 0])
})
