import { artwork, difference, expect, openStudio, read, reopen, tab, test } from './helpers.js'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const opacities = page => read(page, 'studio', 'store.design.layers.map(layer => layer.opacity)')
async function percent(scope, name, value) {
  const input = scope.getByRole('textbox', { name: name + ' value', exact: true })
  await input.fill(String(value))
  await input.press('Enter')
}

test('quick opacity works without the inspector, including zero, undo, and reopening', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.frame')).toBeVisible()
  const quick = button(page, 'Opacity')
  await expect(quick).toHaveCount(0)
  await page.getByTitle('Mesh Gradients').click()
  await expect(quick).toContainText('100%')
  await quick.click()
  const slider = page.getByRole('slider', { name: 'Opacity', exact: true })
  await expect(slider).toBeFocused()
  await slider.press('Home')
  await expect.poll(() => artwork(page).then(data => data.every(v => v === 255))).toBe(true)
  await percent(page, 'Opacity', 42)
  await expect(quick).toContainText('42%')
  await expect.poll(() => artwork(page).then(data => difference(data, data.map(() => 255)))).toBeGreaterThan(1)
  await slider.press('Escape')
  await expect(slider).toHaveCount(0)
  await expect(quick).toBeFocused()
  await button(page, 'Undo').click()
  expect(await opacities(page)).toEqual([1])
  await button(page, 'Redo').click()
  await page.reload()
  await reopen(page, 'Open My composition')
  expect(await opacities(page)).toEqual([0.42])
})

test('mixed selections change together and locked layers keep their opacity', async ({ page }) => {
  await openStudio(page, 'canvas')
  await button(page, 'Add mosaic').click()
  await percent(page, 'Opacity', 25)
  await button(page, 'Text').click()
  await page.locator('.layer-name').last().click({ modifiers: ['Shift'] })
  await expect(button(page, 'Opacity')).toContainText('Mixed')
  await percent(page, 'Opacity', 61)
  expect(await opacities(page)).toEqual([0.61, 0.61])
  await button(page, 'Undo').click()
  expect(await opacities(page)).toEqual([0.25, 1])
  await page.locator('.layer').last().getByRole('button', { name: /^Lock / }).click()
  await percent(page, 'Opacity', 34)
  expect(await opacities(page)).toEqual([0.25, 0.34])
})

test('a tile fades as a unit and stays adjustable as a separate canvas layer', async ({ page }) => {
  await openStudio(page)
  await percent(page, 'Mosaic opacity', 80)
  await page.locator('[data-tile="0,0"]').click()
  await percent(page, 'Tile opacity', 37)
  const alpha = () => page.locator('dialog canvas').evaluate(c => {
    const ctx = new OffscreenCanvas(900, 1).getContext('2d')
    ctx.drawImage(c, 0, -420)
    const row = ctx.getImageData(0, 0, 900, 1).data
    return [200, 450, 675].map(x => row[x * 4 + 3])
  })
  await expect.poll(alpha).toEqual([94, 94, 94])
  await button(page, 'Unlock tile').click()
  await expect.poll(alpha).toEqual([94, 94, 94])
  await button(page, 'Add to canvas').click()
  await expect(button(page, 'Opacity')).toContainText('37%')
  await percent(page, 'Opacity', 100)
  expect(await opacities(page)).toEqual([1])
  expect(await read(page, 'studio', 'store.layer.tile.opacity')).toBeNull()
})

test('background and layer transparency match in the scene, PNG and SVG', async ({ page }) => {
  await openStudio(page, 'canvas')
  await tab(page, 'Design')
  await percent(page, 'Background opacity', 25)
  await expect(page.locator('.frame')).toHaveClass(/transparent/)
  await expect.poll(() => artwork(page).then(data => data[3])).toBe(64)
  await button(page, 'Add mosaic').click()
  await percent(page, 'Opacity', 50)
  const samples = await page.evaluate(async () => {
    const { designSubject } = await import('/src/export/subjects.js')
    const store = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('studio')
    const subject = designSubject(JSON.parse(JSON.stringify(store.design)))
    const size = { width: 320, height: 180 }
    const picture = subject.draw(size)
    const png = await new Promise(resolve => picture.toBlob(resolve))
    const svg = new Blob([await subject.svg(size)], { type: 'image/svg+xml' })
    const result = []
    for (const file of [png, svg]) {
      const image = new Image()
      image.src = URL.createObjectURL(file)
      await image.decode()
      const ctx = new OffscreenCanvas(size.width, size.height).getContext('2d')
      ctx.drawImage(image, 0, 0)
      const row = ctx.getImageData(0, 90, size.width, 1).data
      result.push([row[3], row[160 * 4 + 3]])
      URL.revokeObjectURL(image.src)
    }
    return result
  })
  for (const [background, mosaic] of samples) {
    expect(Math.abs(background - 64)).toBeLessThanOrEqual(1)
    expect(Math.abs(mosaic - 160)).toBeLessThanOrEqual(1)
  }
})

test('seamless pattern exports use the layer opacity, even with overlapping strokes', async ({ page }) => {
  await openStudio(page, 'canvas')
  await tab(page, 'Layers')
  await page.getByLabel('Add a pattern layer').selectOption({ label: 'Polka dots' })
  await percent(page, 'Opacity', 30)
  const result = await page.evaluate(async () => {
    const { findSubject } = await import('/src/export/subjects.js')
    const studio = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('studio')
    const subject = findSubject('pattern:' + studio.layer.id, { studio })
    const size = { width: 64, height: 64 }
    const pixels = subject.draw(size).getContext('2d').getImageData(0, 0, 64, 64).data
    const maximum = Math.max(...pixels.filter((_, i) => i % 4 === 3))
    return { maximum, svg: subject.svg(size) }
  })
  expect(Math.abs(result.maximum - 76.5)).toBeLessThan(1)
  expect(result.svg).toContain('<g opacity="0.3">')
})

test.describe('small touch screen', () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true })
  test('the opacity button stays reachable next to the mosaic controls', async ({ page }) => {
    await page.goto('/')
    await button(page, 'Open asset tray').tap()
    await button(page, 'Add mosaic').tap()
    await button(page, 'Close asset tray').tap()
    await page.waitForTimeout(450)
    const quick = button(page, 'Opacity')
    const inspector = await button(page, 'Open inspector').boundingBox()
    const box = await quick.boundingBox()
    expect(box.y).toBeGreaterThanOrEqual(inspector.y + inspector.height)
    expect(box.y + box.height).toBeLessThan(568)
    await quick.tap()
    const slider = page.getByRole('slider', { name: 'Opacity' })
    await slider.tap()
    expect(await opacities(page)).toEqual([0.5])
    await quick.tap()
    await expect(slider).toHaveCount(0)
    await button(page, 'Edit tiles').tap()
    await expect(button(page, 'Done')).toBeVisible()
  })
})
