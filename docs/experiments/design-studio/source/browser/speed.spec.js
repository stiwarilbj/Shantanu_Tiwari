import { drag, expect, grab, middle, openStudio, read, setMode, tab, test } from './helpers.js'

// Shortcuts that keep the studio quick. None of them may change what ends up on the canvas.
const call = (page, script) => page.evaluate(script => new Function('studio', script)(document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('studio')), script)
const button = (page, name) => page.getByRole('button', { name, exact: true })

/** The most any pixel on the canvas differs from the same design drawn from scratch, all at once. */
async function offBy(page) {
  await expect(page.locator('canvas.picture')).toHaveAttribute('data-detail', '1', { timeout: 15000 })
  return page.evaluate(async () => {
    const { createCompositor } = await import('/src/engine/studio-engine.js')
    const studio = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('studio')
    const shown = document.querySelector('canvas.picture')
    const frame = document.querySelector('.frame').getBoundingClientRect()
    const fresh = createCompositor().render(JSON.parse(JSON.stringify(studio.design)), { width: shown.width, height: shown.height })
    const pixels = canvas => {
      const copy = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height })
      const ctx = copy.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(canvas, 0, 0)
      return ctx.getImageData(0, 0, copy.width, copy.height).data
    }
    const [a, b] = [pixels(shown), pixels(fresh)]
    const fits = Math.abs(shown.width - Math.min(1800, frame.width * Math.min(devicePixelRatio, 2))) < 2
    return { fits, most: a.reduce((most, value, i) => Math.max(most, Math.abs(value - b[i])), 0) }
  })
}
/** `blur` is missing while a panel only has the soft glow behind it. */
const blurred = page => page.evaluate(() => ['.tray-body', '.strip.glass', '.mode-pill', '.inspector-body']
  .map(name => document.querySelector(name)).filter(Boolean).map(panel => getComputedStyle(panel).backdropFilter.includes('blur')))

test('the canvas ends up right after changes that land on a half-drawn picture', async ({ page }) => {
  await openStudio(page, 'canvas')
  await call(page, "for (const id of ['mesh-gradients', 'aurora-glow', 'floating-glass-orbs', 'glass-morphism']) studio.addStyle(id)")
  for (let i = 0; i < 6; i++) {
    await call(page, `studio.change('Move', design => { design.layers[${i % 4}].x += 30 })`)
    await page.waitForTimeout(35)
  }
  expect(await offBy(page)).toEqual({ fits: true, most: expect.any(Number) })
  expect((await offBy(page)).most).toBeLessThan(3)
  await page.keyboard.press('Control+z')
  expect((await offBy(page)).most).toBeLessThan(3)
})

test('the picture is sharp at its new size after zooming, panning, and opening the settings', async ({ page }) => {
  await page.goto('/')
  await setMode(page, 'canvas')
  await call(page, "studio.addStyle('mesh-gradients'); studio.addPattern('retro', 'flowers'); studio.addStyle('glass-morphism')")
  await page.waitForTimeout(500)
  const check = async () => {
    await page.waitForTimeout(700)
    const { fits, most } = await offBy(page)
    expect(fits).toBe(true)
    expect(most).toBeLessThan(3)
  }
  await button(page, 'Open inspector').click()
  await check()
  const { x, y } = await middle(page.locator('.frame'))
  await page.mouse.move(x, y)
  await page.keyboard.down('Control')
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -60)
  await page.keyboard.up('Control')
  await check()
  await page.mouse.wheel(60, 40)
  await check()
  await button(page, 'Fit to screen').click()
  await button(page, 'Close inspector').click()
  await check()
  await page.setViewportSize({ width: 1000, height: 700 })
  await check()
})

test('panels only blur what is behind them when there is something to blur', async ({ page }) => {
  await page.goto('/')
  await setMode(page, 'canvas')
  await call(page, "studio.addStyle('mesh-gradients')")
  await button(page, 'Open inspector').click()
  await expect.poll(() => blurred(page)).toEqual([false, false, false, false])
  // Zoomed artwork reaches under the panels.
  for (let i = 0; i < 4; i++) await button(page, 'Zoom in').click()
  await expect.poll(() => blurred(page)).toEqual([true, true, true, true])
  await button(page, 'Fit to screen').click()
  await expect.poll(() => blurred(page)).toEqual([false, false, false, false])
  // So does the outline of a layer that hangs off the canvas.
  await call(page, 'Object.assign(studio.design.layers[0], { x: 0 })')
  await expect.poll(() => blurred(page)).toEqual([true, true, true, true])
  await call(page, 'studio.select(null)')
  await expect.poll(() => blurred(page)).toEqual([false, false, false, false])
  // Cutting darkens everything, and its buttons can reach under a panel too.
  await tab(page, 'Layers')
  await button(page, 'Cut patch').click()
  await expect.poll(() => blurred(page)).toEqual([true, true, true, true])
  await button(page, 'Cancel cut').click()
  await setMode(page, 'wallpaper')
  await expect.poll(async () => (await blurred(page)).every(Boolean)).toBe(true)
})

test('pointing at a style gets it ready without adding it', async ({ page }) => {
  // Count the styles handed to the graphics card, and how many of those have been drawn.
  await page.addInitScript(() => {
    const { linkProgram, drawArrays, useProgram } = WebGL2RenderingContext.prototype
    const drawn = new Set()
    let current
    window.styles = { linked: 0, get drawn() { return drawn.size } }
    Object.assign(WebGL2RenderingContext.prototype, {
      linkProgram(program) { window.styles.linked++; linkProgram.call(this, program) },
      useProgram(program) { current = program; useProgram.call(this, program) },
      drawArrays(...all) { drawn.add(current); drawArrays.apply(this, all) },
    })
  })
  await page.goto('/')
  await setMode(page, 'canvas')
  await page.waitForTimeout(400)
  const before = await read(page, 'studio', '[store.design, store.history.length, store.step]')
  const styles = () => page.evaluate(() => [window.styles.linked, window.styles.drawn])
  const [start] = await styles()
  await page.getByTitle('Glass Morphism', { exact: true }).hover()
  await expect.poll(styles).toEqual([start + 1, start + 1])
  await page.getByTitle('Vibrant Color Cloud', { exact: true }).focus()
  await expect.poll(styles).toEqual([start + 2, start + 2])
  expect(await read(page, 'studio', '[store.design, store.history.length, store.step]')).toEqual(before)
  // The card still works both ways afterward.
  await page.getByTitle('Glass Morphism', { exact: true }).click()
  const to = await middle(page.locator('.frame'))
  await drag(page, await grab(page.getByTitle('Vibrant Color Cloud', { exact: true })), to)
  await expect.poll(() => read(page, 'studio', 'store.design.layers.map(layer => layer.style)')).toEqual(['glass-morphism', 'vibrant-color-cloud'])
  await expect(page.locator('canvas.picture')).toHaveAttribute('data-detail', '1')
  expect(await styles()).toEqual([start + 2, start + 2])
})
