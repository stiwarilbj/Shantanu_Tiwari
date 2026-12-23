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

/** Move two fingers from one pair of points to another. The first finger can start alone and move a little. */
async function pinch(page, from, to, { alone = null } = {}) {
  const client = await page.context().newCDPSession(page)
  const send = (type, points) => client.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((point, id) => ({ ...point, id })) })
  await send('touchStart', [alone ?? from[0]])
  if (alone) await send('touchMove', [from[0]])
  await send('touchStart', from)
  for (let i = 1; i <= 8; i++) {
    await send('touchMove', from.map((point, id) => ({ x: point.x + ((to[id].x - point.x) * i) / 8, y: point.y + ((to[id].y - point.y) * i) / 8 })))
    await page.waitForTimeout(16)
  }
  await send('touchEnd', [])
}

test('two fingers zoom and move the view without moving what is under them', async ({ page }) => {
  await openStudio(page)
  await setMode(page, 'canvas')
  await page.evaluate(() => document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('studio').addText('Hello there'))
  await page.waitForTimeout(600)
  const place = () => read(page, 'studio', '[store.layer.x, store.layer.y, store.history.length]')
  const before = await place()
  const at = await middle(page.locator('.frame'))
  // One finger starts dragging the text, then the second lands.
  await pinch(page, [{ x: at.x + 30, y: at.y }, { x: at.x - 30, y: at.y }], [{ x: at.x + 70, y: at.y + 20 }, { x: at.x - 50, y: at.y + 20 }], { alone: { x: at.x + 18, y: at.y } })
  expect(await place()).toEqual(before)
  expect(await read(page, 'ui', 'store.zoom')).toBeCloseTo(2, 1)
  // The spot between the fingers follows them.
  const now = await middle(page.locator('.frame'))
  expect(now.x).toBeCloseTo(at.x + 10, 0)
  expect(now.y).toBeCloseTo(at.y + 20, 0)

  // One finger on the background moves the view, and the text stays put in the design.
  await page.evaluate(() => document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('studio').select(null))
  const text = await middle(page.locator('.frame'))
  await swipe(page, { x: text.x, y: text.y + 60 }, { x: text.x - 60, y: text.y + 85 })
  const moved = await middle(page.locator('.frame'))
  expect(moved.x).toBeCloseTo(now.x - 60, 0)
  expect(await read(page, 'studio', 'store.docs.canvas.layers.at(-1).x')).toBe(before[0])
})

test('pinching a mosaic zooms it without picking up a tile', async ({ page }) => {
  await openStudio(page)
  const at = await middle(page.locator('.frame'))
  await pinch(page, [{ x: at.x + 30, y: at.y }, { x: at.x - 30, y: at.y }], [{ x: at.x + 90, y: at.y }, { x: at.x - 90, y: at.y }], { alone: { x: at.x + 15, y: at.y } })
  expect(await read(page, 'ui', '[store.zoom > 2.5, store.drag, store.tileOpen]')).toEqual([true, null, null])
  expect(await read(page, 'studio', '[store.mode, store.history.length]')).toEqual(['mosaic', 1])
  // The tiles still answer to a tap afterward.
  await page.touchscreen.tap(at.x + 5, at.y + 5)
  await expect(page.getByRole('dialog', { name: 'Mosaic tile' })).toBeVisible()
})
