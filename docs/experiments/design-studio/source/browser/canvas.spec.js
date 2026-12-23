import { artwork, difference, drag, expect, middle, openStudio, pick, read, reopen, setMode, tab, test } from './helpers.js'

const act = (page, run, value) => page.evaluate(([run, value]) => new Function('studio', 'value', run)(document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('studio'), value), [run, value])

/** White pixels per row of the stage, which is where white text is. */
const whiteRows = page => page.evaluate(() => {
  const picture = document.querySelector('canvas.picture')
  const { width, height } = picture
  const copy = new OffscreenCanvas(width, height).getContext('2d')
  copy.drawImage(picture, 0, 0)
  const { data } = copy.getImageData(0, 0, width, height)
  const rows = []
  for (let y = 0; y < height; y++) {
    let count = 0
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      if (data[i] > 250 && data[i + 1] > 250 && data[i + 2] > 250) count++
    }
    rows.push(count)
  }
  return rows
})
/** How many separate lines of text show. */
const lines = rows => rows.reduce((count, value, y) => count + (value > 0 && !(rows[y - 1] > 0) ? 1 : 0), 0)

test('text boxes grow and shrink with their words', async ({ page }) => {
  await openStudio(page, 'canvas')
  await act(page, 'studio.change("Plain", design => { design.layers = []; design.background = "#203040" })')
  await page.getByRole('button', { name: 'Text', exact: true }).click()
  const text = page.locator('.inspector textarea')
  const height = () => read(page, 'studio', 'store.layer.h')
  await text.fill('HHH')
  const one = await height()
  await text.fill('HHH\nHHH\nHHH\nHHH')
  await page.waitForTimeout(400)
  expect(await height()).toBeGreaterThan(one * 2.5)
  expect(lines(await whiteRows(page))).toBe(4)
  // A narrower box wraps, and a word with no spaces breaks instead of running out of it.
  await text.fill('H'.repeat(60))
  await page.waitForTimeout(400)
  expect(lines(await whiteRows(page))).toBeGreaterThan(1)
  await text.fill('HHH')
  expect(await height()).toBeCloseTo(one, 3)
  await page.getByRole('slider', { name: 'Size', exact: true }).fill('300')
  await page.waitForTimeout(400)
  const rows = await whiteRows(page)
  const scale = rows.length / await read(page, 'studio', 'store.design.height')
  // Capital letters in this font are about 0.7 of the size tall. Anything less was cut off.
  expect(rows.filter(count => count > 0).length).toBeGreaterThan(300 * 0.68 * scale)
  // Pulling the side in keeps every word inside.
  await text.fill('HHH HHH HHH')
  const side = await middle(page.locator('.handle.e'))
  await drag(page, side, { x: side.x - 120, y: side.y })
  await page.waitForTimeout(300)
  const layer = await read(page, 'studio', 'store.layer')
  expect(layer.h).toBeGreaterThan(300 * 2)
})

test('text saved in a box that was too small still shows every line', async ({ page }) => {
  await openStudio(page, 'canvas')
  await act(page, 'studio.change("Plain", design => { design.layers = []; design.background = "#203040" })')
  await page.getByRole('button', { name: 'Text', exact: true }).click()
  await act(page, 'studio.change("Old", design => { design.layers[0].text.value = "HHH\\nHHH\\nHHH"; design.layers[0].h = 150 })')
  await page.waitForTimeout(400)
  expect(lines(await whiteRows(page))).toBe(3)
})

test('zooming keeps the spot under the pointer, and the artwork can never leave the view', async ({ page }) => {
  await openStudio(page, 'canvas')
  const frame = page.locator('.frame')
  // The artwork glides into place after a mode change.
  await expect(async () => {
    const now = await frame.boundingBox()
    await page.waitForTimeout(150)
    expect(await frame.boundingBox()).toEqual(now)
  }).toPass()
  const box = await frame.boundingBox()
  const spot = { x: box.x + box.width * 0.75, y: box.y + box.height * 0.4 }
  await page.mouse.move(spot.x, spot.y)
  await page.keyboard.down('Control')
  for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -60)
  await page.keyboard.up('Control')
  await page.waitForTimeout(200)
  const big = await frame.boundingBox()
  expect(big.width).toBeGreaterThan(box.width * 2)
  expect((spot.x - big.x) / big.width).toBeCloseTo(0.75, 1)
  for (let i = 0; i < 25; i++) await page.mouse.wheel(900, 900)
  await page.waitForTimeout(200)
  const far = await frame.boundingBox()
  expect(far.x + far.width).toBeGreaterThan(box.x + box.width / 2)
  expect(far.y + far.height).toBeGreaterThan(box.y + box.height / 2)
  // Dragging the background moves the view back.
  await drag(page, { x: 500, y: 400 }, { x: 640, y: 470 })
  const back = await frame.boundingBox()
  expect([back.x - far.x, back.y - far.y].map(Math.round)).toEqual([140, 70])
  await page.getByRole('button', { name: 'Fit to screen' }).click()
  await page.waitForTimeout(500)
  expect((await frame.boundingBox()).x).toBeCloseTo(box.x, 0)
})

test('zoomed poster tiles still open', async ({ page }) => {
  await openStudio(page)
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await page.locator('[data-tile="2,3"]').click()
  await expect(page.getByRole('dialog', { name: 'Mosaic tile' })).toBeVisible()
})

test('a crop shows the same picture it was drawn over, even on a turned layer, and can be removed', async ({ page }) => {
  await openStudio(page, 'canvas')
  await act(page, `studio.change("Plain", design => { design.layers = []; design.background = "#203040" })
    studio.place({ kind: "tile", tile: { seed: "a/0,0", palette: ["#1f3b4d", "#d9573f", "#f0a04b", "#7fb7a6", "#f6ead2"], weight: 1, border: false, motif: "pinwheel" } })
    studio.change("Turn", design => { Object.assign(design.layers[0], { rotation: 90, w: 700, h: 700, x: 900, y: 540 }) })`)
  await page.waitForTimeout(400)
  const before = await artwork(page)
  await page.getByRole('button', { name: 'Cut patch' }).click()
  const frame = await page.locator('.frame').boundingBox()
  const spot = (x, y) => ({ x: frame.x + (frame.width * x) / 1920, y: frame.y + (frame.height * y) / 1080 })
  await drag(page, spot(600, 240), spot(900, 540))
  // A click elsewhere keeps the box.
  await page.mouse.click(spot(1500, 900).x, spot(1500, 900).y)
  await page.getByRole('button', { name: 'Crop layer' }).click()
  await page.waitForTimeout(400)
  const layer = await read(page, 'studio', 'store.layer')
  expect(layer.x - layer.w / 2).toBeCloseTo(600, -1)
  expect(layer.y - layer.h / 2).toBeCloseTo(240, -1)
  // Everything inside the box looks the way it did before the crop.
  const after = await artwork(page)
  const inside = list => list.filter((_, i) => { const p = Math.floor(i / 4); const [x, y] = [p % 64, Math.floor(p / 64)]; return x >= 21 && x < 29 && y >= 10 && y < 19 })
  expect(difference(inside(before), inside(after))).toBeLessThan(4)
  await page.getByRole('button', { name: 'Remove crop' }).click()
  await page.waitForTimeout(400)
  expect(difference(before, await artwork(page))).toBeLessThan(1)
})

test('a patch in the mixer shows only its own piece', async ({ page }) => {
  await openStudio(page, 'canvas')
  await page.locator('.dock .style').first().click()
  // Red on the left half and blue on the right half, then a patch from the red side.
  await act(page, `studio.change("Halves", design => {
    design.background = "#ff0000"
    design.layers = [{ ...design.layers[0], type: "pattern", style: undefined, params: undefined, name: "Blue", fill: false, blend: "normal", x: 1440, y: 540, w: 960, h: 1080, pattern: { kind: "linework", variant: "stripes", color: "#0000ff", scale: 1, spacing: 10, weight: 20, rotation: 0 } }]
  })
  studio.cutPatch({ x: 100, y: 100, w: 500, h: 400 })`)
  await tab(page, 'Mix')
  for (const name of [/^First idea/, /^Second idea/]) {
    await page.getByRole('button', { name }).click()
    await page.getByRole('button', { name: /^Use Patch/ }).click()
  }
  await page.getByRole('button', { name: 'Add mix to canvas' }).click()
  await page.waitForTimeout(500)
  const colors = await artwork(page)
  let blue = 0
  for (let i = 0; i < colors.length; i += 4) blue = Math.max(blue, colors[i + 2])
  expect(blue).toBeLessThan(40)
  // It looks the same after being saved and read back.
  await page.waitForTimeout(700)
  await page.reload()
  await reopen(page, 'Open My composition')
  await expect(page.locator('.frame .picture')).toBeVisible()
  await page.waitForTimeout(600)
  expect(difference(colors, await artwork(page))).toBeLessThan(1)
  await setMode(page, 'canvas')
  await pick(page.locator('.inspector'), 'Layers')
})
