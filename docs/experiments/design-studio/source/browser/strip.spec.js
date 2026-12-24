import { drag, expect, middle, openStudio, read, setMode, tab, test } from './helpers.js'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const layers = page => read(page, 'studio', 'store.design.layers')
const call = (page, script) => page.evaluate(script => new Function('studio', script)(document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('studio')), script)
const box = locator => locator.boundingBox()

test('the strip sits beside the canvas and moves over when the settings open', async ({ page }) => {
  await page.goto('/')
  await setMode(page, 'canvas')
  await page.getByTitle('Mesh Gradients', { exact: true }).click()
  await page.waitForTimeout(500)
  const strip = page.getByRole('group', { name: 'Canvas tools' })
  const beside = async () => {
    const [tools, frame] = [await box(strip), await box(page.locator('.frame'))]
    expect(tools.x).toBeGreaterThan(frame.x + frame.width)
    return tools
  }
  const closed = await beside()
  await button(page, 'Open inspector').click()
  await page.waitForTimeout(700)
  const open = await beside()
  const settings = await box(page.locator('.inspector-body'))
  expect(open.x).toBeLessThan(closed.x)
  expect(open.x + open.width).toBeLessThan(settings.x)
  await expect(button(page, 'Open inspector')).toHaveCount(0)

  await button(page, 'Fill canvas').click()
  expect((await layers(page))[0].fill).toBe(true)
  await button(page, 'Unpin').click()
  await button(page, 'Zoom in').click()
  await expect(button(page, 'Fit to screen')).toHaveText('125%')
})

test('the strip works from the keyboard, and its opacity slider opens beside it', async ({ page }) => {
  await page.goto('/')
  await setMode(page, 'canvas')
  await page.getByTitle('Mesh Gradients', { exact: true }).click()
  await button(page, 'Open inspector').focus()
  await page.keyboard.press('Tab')
  await expect(button(page, 'Fill canvas')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(button(page, 'Opacity')).toBeFocused()
  await page.keyboard.press('Enter')
  const slider = page.getByRole('slider', { name: 'Opacity', exact: true })
  await expect(slider).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  expect((await layers(page))[0].opacity).toBeCloseTo(0.99, 2)
  const [panel, strip] = [await box(page.locator('.opacity-panel')), await box(page.getByRole('group', { name: 'Canvas tools' }))]
  expect(panel.x + panel.width).toBeLessThan(strip.x)
  await page.keyboard.press('Escape')
  await expect(slider).toHaveCount(0)
  await expect(button(page, 'Opacity')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(button(page, 'Zoom in')).toBeFocused()
  await page.keyboard.press('Space')
  await expect(button(page, 'Fit to screen')).toHaveText('125%')
})

test('the artwork is in full detail again after a drag', async ({ page }) => {
  await openStudio(page, 'canvas')
  await tab(page, 'Layers')
  await call(page, "studio.addStyle('mesh-gradients'); studio.addStyle('glass-morphism')")
  // The color points and the light can land right where the drag starts.
  await page.evaluate(() => Object.assign(document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('ui'), { showNodes: false, showLight: false }))
  await page.waitForTimeout(600)
  const from = await middle(page.locator('.frame'))
  await drag(page, from, { x: from.x + 90, y: from.y + 40 }, { steps: 30 })
  expect((await layers(page))[1].x).not.toBe(960)
  await page.waitForTimeout(1200)
  const off = await page.evaluate(async () => {
    const { createCompositor } = await import('/src/engine/studio-engine.js')
    const studio = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('studio')
    const shown = document.querySelector('canvas.picture')
    const fresh = createCompositor().render(JSON.parse(JSON.stringify(studio.design)), { width: shown.width, height: shown.height })
    const pixels = canvas => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
    const [a, b] = [pixels(shown), pixels(fresh)]
    return a.reduce((most, value, i) => Math.max(most, Math.abs(value - b[i])), 0)
  })
  expect(off).toBeLessThan(3)
})

test('the cut buttons stay on screen when the box reaches the bottom of the canvas', async ({ page }) => {
  await openStudio(page, 'canvas')
  await tab(page, 'Layers')
  await page.getByTitle('Gradients', { exact: true }).click()
  await button(page, 'Cut patch').click()
  const frame = await box(page.locator('.frame'))
  const at = (x, y) => ({ x: frame.x + frame.width * x, y: frame.y + frame.height * y })
  for (const [from, to] of [[at(0.3, 0.6), at(0.7, 0.99)], [at(0.3, 0.02), at(0.7, 0.99)]]) {
    await drag(page, from, to)
    const actions = await box(page.locator('.region-actions'))
    expect(actions.y).toBeGreaterThan(0)
    expect(actions.y + actions.height).toBeLessThan(page.viewportSize().height)
  }
  await button(page, 'Place on canvas').click()
  expect(await layers(page)).toHaveLength(2)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true })
  test('every tool is in the strip, and a layer dropped on it is deleted', async ({ page }) => {
    await page.goto('/')
    await setMode(page, 'canvas')
    await call(page, "studio.addStyle('mesh-gradients')")
    await page.waitForTimeout(500)
    const [strip, frame] = [await box(page.getByRole('group', { name: 'Canvas tools' })), await box(page.locator('.frame'))]
    expect(strip.x).toBeGreaterThan(frame.x + frame.width)
    for (const name of ['Open asset tray', 'Open inspector', 'Fill canvas', 'Opacity', 'Zoom in', 'Fit to screen', 'Zoom out']) await expect(button(page, name)).toBeVisible()
    await button(page, 'Opacity').tap()
    const panel = await box(page.locator('.opacity-panel'))
    expect(panel.x).toBeGreaterThan(0)
    await button(page, 'Opacity').tap()

    const client = await page.context().newCDPSession(page)
    const touch = (type, point) => client.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ ...point, id: 1 }] : [] })
    const [from, to] = [await middle(page.locator('.frame')), { x: strip.x + strip.width / 2, y: strip.y + strip.height / 2 }]
    await touch('touchStart', from)
    for (let k = 1; k <= 10; k++) {
      await touch('touchMove', { x: from.x + ((to.x - from.x) * k) / 10, y: from.y + ((to.y - from.y) * k) / 10 })
      await page.waitForTimeout(16)
    }
    await expect(page.locator('[data-drop="trash"]')).toHaveClass(/over/)
    await page.waitForTimeout(150)
    await touch('touchEnd')
    expect(await layers(page)).toHaveLength(0)
    await expect(button(page, 'Open asset tray')).toBeVisible()
  })
})
