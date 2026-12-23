import { expect, middle, openStudio, read, setMode, test } from './helpers.js'

test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true })

async function swipe(page, from, to) {
  const client = await page.context().newCDPSession(page)
  const touch = (type, point) => client.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ ...point, id: 1 }] : [] })
  await touch('touchStart', from)
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', { x: from.x + ((to.x - from.x) * i) / 10, y: from.y + ((to.y - from.y) * i) / 10 })
    await page.waitForTimeout(16)
  }
  await touch('touchEnd')
}

test('a finger can pull a style out of the dock, move a layer, and swipe the dock', async ({ page }) => {
  await openStudio(page)
  await setMode(page, 'canvas')
  await page.locator('.dock .groups button').filter({ hasText: 'Glass' }).tap()
  await page.waitForTimeout(500)
  const layers = () => read(page, 'studio', 'store.design.layers.map(layer => layer.style ?? layer.type)')
  const before = await layers()
  await swipe(page, await middle(page.locator('.dock .style').nth(1)), await middle(page.locator('.frame')))
  await expect.poll(layers).toHaveLength(before.length + 1)

  // Sideways swipes scroll the strip and add nothing.
  const count = (await layers()).length
  const start = await middle(page.locator('.dock .style').nth(2))
  await swipe(page, start, { x: start.x - 180, y: start.y })
  await page.waitForTimeout(300)
  expect(await layers()).toHaveLength(count)
  expect(await page.locator('.dock .strip').evaluate(strip => strip.scrollLeft)).toBeGreaterThan(40)

  await page.getByRole('button', { name: 'Open inspector' }).tap()
  await page.getByRole('button', { name: 'Text', exact: true }).tap()
  await page.getByRole('button', { name: 'Close inspector' }).tap()
  await page.waitForTimeout(600)
  const from = await middle(page.locator('.selection'))
  const place = await read(page, 'studio', '[store.layer.x, store.layer.y]')
  await swipe(page, from, { x: from.x + 40, y: from.y + 45 })
  const moved = await read(page, 'studio', '[store.layer.x, store.layer.y]')
  expect(moved[1]).toBeGreaterThan(place[1] + 100)
})
