import { expect, test as base } from '@playwright/test'

/** Every test fails if the page logs an error, even when the steps themselves work. */
export const test = base.extend({
  problems: [async ({ page }, use) => {
    const problems = []
    page.on('pageerror', error => problems.push(error.message))
    page.on('console', message => { if (['error', 'warning'].includes(message.type()) && !message.text().includes('GPU stall')) problems.push(message.text()) })
    await use(problems)
    expect(problems).toEqual([])
  }, { auto: true }],
})
export { expect }

export async function openStudio(page, mode) {
  await page.goto('/')
  await expect(page.locator('.frame')).toBeVisible()
  await setMode(page, mode ?? 'mosaic')
  if (page.viewportSize().width >= 760) await page.getByRole('button', { name: 'Open inspector' }).click()
  await page.waitForTimeout(450)
}

export async function reopen(page, name) {
  await page.getByRole('button', { name: 'Projects', exact: true }).click()
  await page.getByRole('dialog', { name: 'Projects' }).getByRole('button', { name }).first().click()
  const opener = page.getByRole('button', { name: 'Open inspector' })
  if (await opener.count()) await opener.click()
  await page.waitForTimeout(450)
}

const modeNames = { mosaic: 0, wallpaper: 1, canvas: 2 }
export async function setMode(page, mode) {
  await page.locator('.modes button').nth(modeNames[mode]).click()
  await expect(page.locator('.modes button').nth(modeNames[mode])).toHaveAttribute('aria-current', 'page')
}

export const pick = (scope, name) => scope.locator('.segments label').filter({ has: scope.page().locator(`input[aria-label="${name}"]`) }).click()
export const tab = (page, name) => pick(page.locator('.inspector'), name)

/** The lock appears when a tile is hovered, the same as for a person with a mouse. */
export async function lockTile(page, key) {
  const tile = page.locator(`[data-tile="${key}"]`)
  await tile.hover()
  await tile.locator('xpath=..').locator('.badge').click()
  await expect(tile).toHaveAccessibleName(/locked/)
}

/** Read the app's own state. */
export const read = (page, name, get) => page.evaluate(([name, get]) => {
  const store = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get(name)
  return JSON.parse(JSON.stringify(new Function('store', `return ${get}`)(store) ?? null))
}, [name, get])

/** Drag with several small moves, the way a hand does. */
export async function drag(page, from, to, { steps = 12, hold = 0, release = true } = {}) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps })
  if (hold) await page.waitForTimeout(hold)
  if (release) await page.mouse.up()
}

export const middle = async locator => {
  const box = await locator.boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** The middle of a card, once it is in view and has stopped moving. */
export const grab = async locator => {
  await locator.scrollIntoViewIfNeeded()
  let [last, now] = [null, await middle(locator)]
  while (!last || Math.hypot(now.x - last.x, now.y - last.y) > 0.5) {
    await locator.page().waitForTimeout(120)
    ;[last, now] = [now, await middle(locator)]
  }
  return now
}

/** The drawn artwork, shrunk so small differences between runs don't matter. Art that isn't in motion is given time to turn sharp first. */
export async function artwork(page) {
  if (!await read(page, 'studio', 'store.design.motion.on')) await expect(page.locator('canvas.picture')).toHaveAttribute('data-detail', '1')
  return page.evaluate(() => {
    const small = document.createElement('canvas')
    small.width = 64
    small.height = 40
    const ctx = small.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(document.querySelector('canvas.picture'), 0, 0, 64, 40)
    return [...ctx.getImageData(0, 0, 64, 40).data]
  })
}
export const difference = (a, b) => a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length

export async function openExport(page, tabName) {
  await page.locator('.export').first().click()
  const dialog = page.getByRole('dialog', { name: 'Export Studio' })
  await expect(dialog).toBeVisible()
  if (tabName) await pick(dialog, tabName)
  return dialog
}

export async function download(page, start, timeout = 55000) {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout }), start()])
  return { name: file.suggestedFilename(), path: await file.path() }
}
