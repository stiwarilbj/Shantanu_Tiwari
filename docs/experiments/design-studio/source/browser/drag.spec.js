import { drag, expect, middle, openStudio, pick, read, setMode, tab, test } from './helpers.js'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const layers = page => read(page, 'studio', 'store.design.layers')
const names = async page => (await layers(page)).map(layer => layer.name ?? layer.text?.value)
const row = (page, name) => page.locator('.layers .layer').filter({ has: page.getByRole('button', { name, exact: true }) })
const card = (page, name) => page.locator('.dock .style').filter({ has: page.getByText(name, { exact: true }) })
const call = (page, script) => page.evaluate(script => new Function('studio', script)(document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('studio')), script)
/** A point on the artwork, given as fractions of its size. */
const spot = async (page, x, y) => {
  const box = await page.locator('.frame').boundingBox()
  return { x: box.x + box.width * x, y: box.y + box.height * y }
}
const undo = page => page.getByTitle('Undo (Ctrl+Z)').click()
/** The middle of a card, once it is in view and has stopped moving. */
const grab = async locator => {
  await locator.scrollIntoViewIfNeeded()
  let [last, now] = [null, await middle(locator)]
  while (!last || Math.hypot(now.x - last.x, now.y - last.y) > 0.5) {
    await locator.page().waitForTimeout(120)
    ;[last, now] = [now, await middle(locator)]
  }
  return now
}
/** Rows slide into place after the list changes. */
const settled = page => expect(page.locator('.row-move, .row-enter-active')).toHaveCount(0)
async function canvas(page, ...styles) {
  await openStudio(page, 'canvas')
  await tab(page, 'Layers')
  for (const name of styles) await page.getByTitle(name, { exact: true }).click()
}

test('a pattern drops where it is let go, stays see-through, and picks colors that show up', async ({ page }) => {
  await canvas(page, 'Gradients')
  await pick(page.locator('.tray'), 'Patterns')
  await drag(page, await grab(card(page, 'Checkerboard')), await spot(page, 0.4, 0.45), { release: false })
  await expect(page.locator('.ghost')).toContainText('Add here')
  await page.mouse.up()
  const [, pattern] = await layers(page)
  expect(pattern).toMatchObject({ type: 'pattern', name: 'Checkerboard', fill: false, pattern: { auto: true } })
  expect(pattern.x / 1920).toBeCloseTo(0.4, 1)
  expect(pattern.y / 1080).toBeCloseTo(0.45, 1)
  const { clear, solid } = await page.evaluate(async id => {
    const { findSubject } = await import('/src/export/subjects.js')
    const studio = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('studio')
    const { data } = findSubject(`layer:${id}`, { studio }).draw({ width: 384, height: 216 }).getContext('2d').getImageData(0, 0, 384, 216)
    const alpha = data.filter((_, i) => i % 4 === 3)
    return { clear: alpha.filter(value => value === 0).length / alpha.length, solid: alpha.filter(value => value > 200).length / alpha.length }
  }, pattern.id)
  expect(clear).toBeGreaterThan(0.3)
  expect(solid).toBeGreaterThan(0.3)

  // It changes color when the canvas behind it hides the old one, until a person picks a color.
  await call(page, 'studio.removeLayers([studio.design.layers[0].id]); studio.setBackground("#101c33")')
  const contrasts = await page.evaluate(async () => {
    const { contrast } = await import('/src/engine/color.js')
    const studio = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('studio')
    return contrast(studio.design.layers[0].pattern.color, '#101c33')
  })
  expect(contrasts).toBeGreaterThan(2.6)
  await call(page, 'studio.setBackground("#ffffff")')
  await page.locator('.inspector').getByLabel('Color', { exact: true }).first().fill('#f7f7f7')
  await call(page, 'studio.record("Pick a color"); studio.setBackground("#fefefe")')
  expect((await layers(page))[0].pattern).toMatchObject({ color: '#f7f7f7' })
  expect((await layers(page))[0].pattern.auto).toBeFalsy()
})

test('letting go beside the canvas still adds the item, and Escape adds nothing', async ({ page }) => {
  await canvas(page)
  const stage = await page.locator('.stage').boundingBox()
  const frame = await page.locator('.frame').boundingBox()
  await drag(page, await grab(card(page, 'Mesh Gradients')), { x: frame.x + frame.width / 2, y: stage.y + stage.height - 90 })
  const [added] = await layers(page)
  expect(added).toMatchObject({ name: 'Mesh Gradients', x: 960 })
  expect(added.y + added.h / 2).toBeCloseTo(1080, 0)
  await drag(page, await grab(card(page, 'Gradients')), await spot(page, 0.5, 0.5), { release: false })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  expect(await layers(page)).toHaveLength(1)
  expect(await read(page, 'ui', 'store.drag')).toBeNull()
  // The next click works as usual.
  await card(page, 'Gradients').click()
  expect(await layers(page)).toHaveLength(2)
})

test('text and pictures can be placed by dragging their buttons', async ({ page }) => {
  await canvas(page)
  await drag(page, await middle(button(page, 'Text')), await spot(page, 0.25, 0.3))
  const [text] = await layers(page)
  expect(text.type).toBe('text')
  expect(text.x).toBeCloseTo(480, -1)
  expect(text.y).toBeCloseTo(324, -1)
  const buffer = Buffer.from(await page.evaluate(() => {
    const picture = document.createElement('canvas')
    picture.width = 60
    picture.height = 40
    picture.getContext('2d').fillRect(0, 0, 60, 40)
    return picture.toDataURL().split(',')[1]
  }), 'base64')
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.adders label').filter({ hasText: 'Image' }).boundingBox().then(async box => drag(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, await spot(page, 0.7, 0.6))),
  ])
  await chooser.setFiles({ name: 'flag.png', mimeType: 'image/png', buffer })
  await expect.poll(async () => (await layers(page)).length).toBe(2)
  const [, image] = await layers(page)
  expect(image).toMatchObject({ type: 'image', name: 'flag' })
  expect(image.x).toBeCloseTo(1344, -1)
  expect(image.y).toBeCloseTo(648, -1)
})

test('colors change the layer they land on, or the whole design on empty canvas', async ({ page }) => {
  await canvas(page, 'Gradients')
  await call(page, 'Object.assign(studio.design.layers[0], { x: 480, y: 540, w: 700, h: 700 }); studio.record("Place")')
  await tab(page, 'Design')
  const palette = await read(page, 'studio', 'store.design.palette')
  const curated = page.locator('.inspector .curated button')
  await curated.nth(4).scrollIntoViewIfNeeded()
  await drag(page, await middle(curated.nth(2)), await spot(page, 0.25, 0.5))
  const own = (await layers(page))[0].palette
  expect(own).toHaveLength(5)
  expect(own).not.toEqual(palette)
  expect(await read(page, 'studio', 'store.design.palette')).toEqual(palette)

  // On empty canvas, the design changes and the layer keeps its own colors.
  await drag(page, await middle(curated.nth(4)), await spot(page, 0.85, 0.2))
  expect(await read(page, 'studio', 'store.design.palette')).not.toEqual(palette)
  expect((await layers(page))[0].palette).toEqual(own)
  const color = (await read(page, 'studio', 'store.design.palette'))[1]
  await page.locator('.inspector .swatch').nth(1).scrollIntoViewIfNeeded()
  const swatch = await page.locator('.inspector .swatch').nth(1).boundingBox()
  await drag(page, { x: swatch.x + swatch.width / 2, y: swatch.y + 8 }, await spot(page, 0.85, 0.2))
  expect(await read(page, 'studio', 'store.design.background')).toBe(color)

  // The same drag works on a row, after resting on the Layers tab.
  await drag(page, { x: swatch.x + swatch.width / 2, y: swatch.y + 8 }, await middle(page.locator('[data-drop="inspector-layers"]')), { hold: 750, release: false })
  const to = await middle(row(page, 'Gradients'))
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await expect(row(page, 'Gradients')).toHaveClass(/recolor/)
  await page.mouse.up()
  expect((await layers(page))[0].palette).not.toEqual(own)

  // The switch does the same without dragging.
  await row(page, 'Gradients').locator('.layer-name').click()
  await page.getByRole('switch', { name: 'Own colors' }).click()
  expect((await layers(page))[0].palette).toBeNull()
})

test('a layer row can be reordered, moved, saved, mixed, and deleted', async ({ page }) => {
  await canvas(page, 'Gradients', 'Clay Morphism', 'Curved Torus Rings')
  expect(await names(page)).toEqual(['Gradients', 'Clay Morphism', 'Curved Torus Rings'])
  await settled(page)
  const over = async (name, part) => { await settled(page); const box = await row(page, name).boundingBox(); return { x: box.x + box.width / 3, y: box.y + box.height * part } }
  await drag(page, await over('Curved Torus Rings', 0.5), await over('Gradients', 0.8))
  expect(await names(page)).toEqual(['Curved Torus Rings', 'Gradients', 'Clay Morphism'])
  await undo(page)
  await settled(page)
  await drag(page, await over('Gradients', 0.5), await over('Clay Morphism', 0.2))
  expect(await names(page)).toEqual(['Clay Morphism', 'Gradients', 'Curved Torus Rings'])
  await settled(page)

  // A library item can go straight between two rows.
  await drag(page, await grab(card(page, 'Mesh Gradients')), await over('Gradients', 0.8))
  expect(await names(page)).toEqual(['Clay Morphism', 'Mesh Gradients', 'Gradients', 'Curved Torus Rings'])
  await settled(page)

  await drag(page, await over('Curved Torus Rings', 0.5), await spot(page, 0.2, 0.25))
  const moved = (await layers(page))[3]
  expect(moved.x).toBeCloseTo(384, -1)
  expect(moved.y).toBeCloseTo(270, -1)

  await drag(page, await over('Clay Morphism', 0.5), await middle(page.locator('[data-drop="tray-assets"]')))
  expect(await read(page, 'assets', 'store.items.filter(item => item.kind === "patch").map(item => item.name)')).toEqual(['Clay Morphism'])
  expect(await layers(page)).toHaveLength(4)

  await drag(page, await over('Clay Morphism', 0.5), await spot(page, 0.5, 0.95), { release: false })
  const trash = page.locator('[data-drop="trash"]')
  await expect(trash).toBeVisible()
  const { x, y } = await middle(trash)
  await page.mouse.move(x, y, { steps: 5 })
  await expect(trash).toHaveClass(/over/)
  await page.mouse.up()
  expect(await names(page)).not.toContain('Clay Morphism')
  await expect(trash).toHaveCount(0)
  await page.locator('.toasts').getByRole('button', { name: 'Undo' }).click()
  expect(await names(page)).toContain('Clay Morphism')
  await settled(page)

  for (const [name, slot] of [['Gradients', 'First'], ['Clay Morphism', 'Second']]) {
    await tab(page, 'Layers')
    await settled(page)
    await drag(page, await over(name, 0.5), await middle(page.locator('[data-drop="inspector-mix"]')), { hold: 750, release: false })
    const to = await middle(page.locator(`[data-drop="mix-${slot === 'First' ? 'a' : 'b'}"]`))
    await page.mouse.move(to.x, to.y, { steps: 6 })
    await page.mouse.up()
    await tab(page, 'Mix')
  }
  await page.getByLabel('First style').selectOption({ label: 'Argyle' })
  await page.getByRole('button', { name: 'Use Clay Morphism' }).first().click()
  await button(page, 'Add mix to canvas').click()
  const mix = (await layers(page)).at(-1).mix
  expect([mix.a.pattern?.variant ?? mix.b.pattern?.variant, mix.a.style ?? mix.b.style]).toEqual(['argyle', 'clay-morphism'])
})

test('a layer on the canvas can be dropped on the trash or Assets', async ({ page }) => {
  await canvas(page, 'Clay Morphism', 'Silky Fluid Flow')
  const [, before] = await layers(page)
  await drag(page, await spot(page, 0.5, 0.5), await middle(page.locator('[data-drop="tray-assets"]')))
  expect((await layers(page))[1]).toEqual(before)
  expect(await read(page, 'assets', 'store.items.filter(item => item.kind === "patch").map(item => item.name)')).toEqual(['Silky Fluid Flow'])
  await drag(page, await spot(page, 0.5, 0.5), await spot(page, 0.6, 0.6), { release: false })
  const { x, y } = await middle(page.locator('[data-drop="trash"]'))
  await page.mouse.move(x, y, { steps: 5 })
  await page.mouse.up()
  expect(await names(page)).toEqual(['Clay Morphism'])
  await undo(page)
  expect((await layers(page))[1]).toEqual(before)
  // Escape puts a layer back where it was.
  await drag(page, await spot(page, 0.5, 0.5), await spot(page, 0.6, 0.6), { release: false })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  expect((await layers(page))[1]).toEqual(before)
  // A locked layer says why it can't be deleted.
  await call(page, 'studio.design.layers[1].locked = true; studio.record("Lock")')
  const from = await middle(row(page, 'Silky Fluid Flow'))
  await drag(page, from, await spot(page, 0.5, 0.9), { release: false })
  await page.mouse.move(x, y, { steps: 5 })
  await page.mouse.up()
  await expect(page.getByText('Unlock this layer to delete it.')).toBeVisible()
  expect(await layers(page)).toHaveLength(2)
})

test('mosaic tiles trade places, and saved tiles drop into a square', async ({ page }) => {
  await openStudio(page, 'mosaic')
  const look = async key => {
    const { seed, palette, motif } = await page.evaluate(async key => {
      const { tileAt } = await import('/src/engine/mosaic/tiles.js')
      const studio = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('studio')
      return JSON.parse(JSON.stringify(tileAt(studio.mosaic, key)))
    }, key)
    return { seed, palette, motif }
  }
  const locks = () => read(page, 'studio', 'Object.keys(store.mosaic.locks)')
  const tile = key => page.locator(`[data-tile="${key}"]`)
  await call(page, 'studio.toggleLock("0,1")')
  const [first, second] = [await look('0,1'), await look('2,2')]
  await drag(page, await middle(tile('0,1')), await middle(tile('2,2')))
  expect([await look('0,1'), await look('2,2')]).toEqual([second, first])
  expect(await locks()).toEqual(['2,2'])
  await expect(page.getByRole('dialog', { name: 'Mosaic tile' })).toHaveCount(0)
  await undo(page)
  expect([await look('0,1'), await look('2,2')]).toEqual([first, second])

  // The same with the keyboard. Focus follows the tile.
  const beside = await look('0,2')
  await tile('0,1').focus()
  await page.keyboard.press('Shift+ArrowRight')
  expect([await look('0,1'), await look('0,2')]).toEqual([beside, first])
  await expect(tile('0,2')).toBeFocused()
  await undo(page)

  await pick(page.locator('.tray'), 'Assets')
  await drag(page, await grab(page.locator('.tray .asset').first()), await middle(tile('3,3')))
  expect(await look('3,3')).toEqual(first)
  expect((await locks()).sort()).toEqual(['0,1', '3,3'])
  await tile('1,4').click()
  await page.getByRole('button', { name: 'Put Locked tile 1-2 here' }).click()
  expect(await look('1,4')).toEqual(first)
})

test('a saved project goes onto the canvas from its window or from Assets', async ({ page }) => {
  await canvas(page, 'Silky Fluid Flow')
  await page.waitForTimeout(700)
  await page.reload()
  await setMode(page, 'canvas')
  await card(page, 'Clay Morphism').click()
  await button(page, 'Projects').click()
  const dialog = page.getByRole('dialog', { name: 'Projects' })
  await page.waitForTimeout(400)
  await drag(page, await middle(dialog.getByRole('button', { name: /^Open / }).last()), { x: 640, y: 500 }, { steps: 6, release: false })
  await expect(dialog).toHaveCount(0)
  const { x, y } = await spot(page, 0.3, 0.4)
  await page.mouse.move(x, y, { steps: 6 })
  await page.mouse.up()
  const added = (await layers(page))[1]
  expect(added).toMatchObject({ type: 'design', fill: false })
  expect(added.x).toBeCloseTo(576, -1)
  expect(added.design.layers.map(layer => layer.name)).toEqual(['Silky Fluid Flow'])
  await pick(page.locator('.tray'), 'Assets')
  await page.locator('.tray .asset').first().click()
  expect(await layers(page)).toHaveLength(3)
})

test('styles and palettes drop on the wallpaper prompt, and pins drag back out', async ({ page }) => {
  await openStudio(page, 'wallpaper')
  const draft = () => read(page, 'studio', '[store.draft.pinned, store.draft.palette]')
  const prompt = page.locator('.prompt-bar')
  await drag(page, await grab(card(page, 'Mesh Gradients')), await middle(prompt), { release: false })
  await expect(prompt).toHaveClass(/landing/)
  await page.mouse.up()
  expect((await draft())[0]).toEqual(['mesh-gradients'])
  await drag(page, await grab(card(page, 'Mesh Gradients')), await middle(prompt))
  await expect(page.getByText('Mesh Gradients is already pinned.')).toBeVisible()
  const chip = button(page, 'Unpin Mesh Gradients')
  await drag(page, await middle(chip), { x: 640, y: 640 })
  expect((await draft())[0]).toEqual([])
  await card(page, 'Mesh Gradients').click()
  await chip.click()
  expect((await draft())[0]).toEqual([])

  await page.evaluate(() => document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('assets').savePalette(['#112233', '#335577', '#6688aa', '#99bbdd', '#eef4ff'], 'Sea'))
  await pick(page.locator('.tray'), 'Assets')
  await drag(page, await grab(button(page, 'Use Sea')), await middle(prompt))
  expect((await draft())[1]).toEqual(['#112233', '#335577', '#6688aa', '#99bbdd', '#eef4ff'])
  await button(page, 'Go back to colors from the prompt').click()
  expect((await draft())[1]).toBeNull()

  // A pattern has no background, so the gallery sends it to Canvas.
  await pick(page.locator('.tray'), 'Patterns')
  await drag(page, await grab(card(page, 'Cubes')), { x: 640, y: 500 })
  expect(await read(page, 'studio', 'store.mode')).toBe('canvas')
  expect(await names(page)).toEqual(['Cubes'])
})

test('resting on a closed panel button opens it, so one drag can go from the canvas to a panel', async ({ page }) => {
  await canvas(page, 'Silky Fluid Flow')
  await button(page, 'Close inspector').click()
  await page.waitForTimeout(450)
  await drag(page, await grab(card(page, 'Clay Morphism')), await middle(button(page, 'Open inspector')), { hold: 1000, release: false })
  await expect(page.locator('.inspector-body')).toBeVisible()
  const box = await row(page, 'Silky Fluid Flow').boundingBox()
  await page.mouse.move(box.x + 60, box.y + box.height * 0.8, { steps: 6 })
  await expect(row(page, 'Silky Fluid Flow')).toHaveClass(/below/)
  await page.mouse.up()
  expect(await names(page)).toEqual(['Clay Morphism', 'Silky Fluid Flow'])
})

test('resting on another mode on the way never changes what a drop means', async ({ page }) => {
  const modes = page.locator('.modes button')
  const go = async point => page.mouse.move(point.x, point.y, { steps: 6 })
  // A pin only ever comes off, wherever it is let go.
  await openStudio(page, 'wallpaper')
  await card(page, 'Mesh Gradients').click()
  await drag(page, await grab(button(page, 'Unpin Mesh Gradients')), await middle(modes.nth(2)), { hold: 750 })
  expect(await read(page, 'studio', '[store.mode, store.draft.pinned, store.docs.canvas.layers.length]')).toEqual(['wallpaper', [], 0])

  // A poster tile goes onto the canvas from its button, or anywhere on the canvas once that opens.
  await setMode(page, 'mosaic')
  await page.waitForTimeout(400)
  await drag(page, await middle(page.locator('[data-tile="1,1"]')), await middle(modes.nth(2)), { hold: 750 })
  await expect.poll(async () => (await layers(page)).map(layer => layer.type)).toEqual(['tile'])
  await setMode(page, 'mosaic')
  await page.waitForTimeout(400)
  await drag(page, await middle(page.locator('[data-tile="1,2"]')), await middle(modes.nth(2)), { hold: 750, release: false })
  await go(await spot(page, 0.25, 0.3))
  await page.mouse.up()
  const placed = (await layers(page)).at(-1)
  expect(await layers(page)).toHaveLength(2)
  expect(placed.type).toBe('tile')
  // Within a screen pixel or two of where it was let go.
  expect(Math.hypot(placed.x - 480, placed.y - 324)).toBeLessThan(4)

  // A layer row can still be saved after the gallery opens, and there is nothing there to delete.
  await tab(page, 'Layers')
  await call(page, 'studio.removeLayers(studio.design.layers.map(layer => layer.id)); studio.addStyle("clay-morphism")')
  for (const place of ['trash', 'tray-assets']) {
    await setMode(page, 'canvas')
    await settled(page)
    await drag(page, await grab(row(page, 'Clay Morphism')), await middle(modes.nth(1)), { hold: 750, release: false })
    expect(await read(page, 'studio', 'store.context')).toBe('gallery')
    const target = page.locator(`[data-drop="${place}"]`)
    if (place === 'trash') await expect(target).toHaveCount(0)
    else await go(await middle(target))
    await page.mouse.up()
  }
  expect(await read(page, 'assets', 'store.items.filter(item => item.kind === "patch").map(item => item.name)')).toEqual(['Clay Morphism'])
  expect(await read(page, 'studio', 'store.docs.canvas.layers.map(layer => layer.name)')).toEqual(['Clay Morphism'])
})

test('a tile from a mosaic on the canvas is copied into the poster, never swapped inside it', async ({ page }) => {
  await canvas(page)
  await page.getByRole('button', { name: 'Add mosaic' }).click()
  await call(page, 'studio.changeMosaic("New look", mosaic => { mosaic.seed = "other-seed-9" })')
  await button(page, 'Edit tiles').click()
  await button(page, 'Full grid').click()
  await page.waitForTimeout(400)
  const poster = () => read(page, 'studio', 'store.docs.mosaic.layers.find(layer => layer.type === "mosaic").mosaic')
  const before = await poster()
  expect(before.seed).not.toBe('other-seed-9')
  await drag(page, await middle(page.locator('[data-tile="1,1"]')), await middle(page.locator('.modes button').first()), { hold: 750, release: false })
  expect(await read(page, 'studio', 'store.mode')).toBe('mosaic')
  const { x, y } = await grab(page.locator('[data-tile="2,3"]'))
  await page.mouse.move(x, y, { steps: 6 })
  await expect(page.locator('.ghost')).toContainText('Put the tile here')
  await page.mouse.up()
  const after = await poster()
  expect(Object.keys(after.locks)).toEqual(['2,3'])
  expect(after.overrides).toEqual(before.overrides)
})

test.describe('by touch', () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true })
  const finger = async page => {
    const client = await page.context().newCDPSession(page)
    const touch = (type, point) => client.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ ...point, id: 1 }] : [] })
    return async (...stops) => {
      await touch('touchStart', stops[0])
      for (let i = 1; i < stops.length; i++) {
        const [from, to] = [stops[i - 1], stops[i]]
        for (let k = 1; k <= 10; k++) {
          await touch('touchMove', { x: from.x + ((to.x - from.x) * k) / 10, y: from.y + ((to.y - from.y) * k) / 10 })
          await page.waitForTimeout(16)
        }
        // Lifting a moving finger is a flick, and Chrome ignores a tap that comes right after one.
        await page.waitForTimeout(to.rest ?? 150)
      }
      await touch('touchEnd')
    }
  }

  test('patterns, layer rows, text, and tiles all drag with a finger', async ({ page }) => {
    await openStudio(page, 'canvas')
    const swipe = await finger(page)
    await button(page, 'Open asset tray').tap()
    await page.waitForTimeout(500)
    await pick(page.locator('.tray'), 'Patterns')
    await page.waitForTimeout(300)
    await swipe(await grab(card(page, 'Checkerboard').locator('.grip')), await spot(page, 0.5, 0.5))
    await expect.poll(() => names(page)).toEqual(['Checkerboard'])
    await button(page, 'Open inspector').tap()
    await page.waitForTimeout(500)
    await tab(page, 'Layers')
    await swipe(await middle(button(page, 'Text')), await spot(page, 0.5, 0.3))
    await expect.poll(() => layers(page)).toHaveLength(2)
    expect((await layers(page)).at(-1).type).toBe('text')
    await page.waitForTimeout(300)
    const target = await row(page, 'Checkerboard').boundingBox()
    await swipe(await middle(page.locator('.layers .layer').first().locator('.grip')), { x: target.x + 90, y: target.y + target.height * 0.85 })
    await expect.poll(async () => (await layers(page)).map(layer => layer.type)).toEqual(['text', 'pattern'])
    await button(page, 'Close inspector').tap()
    await setMode(page, 'mosaic')
    await page.waitForTimeout(500)
    const steps = await read(page, 'studio', 'store.history.length')
    await swipe(await middle(page.locator('[data-tile="0,0"]')), await middle(page.locator('[data-tile="2,2"]')))
    await expect.poll(() => read(page, 'studio', 'store.history.length')).toBeGreaterThan(steps)
    expect(await read(page, 'studio', 'Object.keys(store.mosaic.overrides).sort()')).toEqual(['0,0', '2,2'])
  })
})
