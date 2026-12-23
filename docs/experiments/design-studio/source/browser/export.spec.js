import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { artwork, difference, download, expect, lockTile, openExport, openStudio, pick, read, setMode, tab, test } from './helpers.js'

/** Decode a picture in the page and report its size, how much is see-through, and its rough look. */
const look = (page, bytes, type = 'image/png') => page.evaluate(async ([data, type]) => {
  const blob = new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type })
  const image = new Image()
  image.src = URL.createObjectURL(blob)
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 40
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingQuality = 'high'
  // Draw at full size first, because a browser smooths a tiny SVG differently from a tiny photo.
  const full = document.createElement('canvas')
  full.width = image.naturalWidth
  full.height = image.naturalHeight
  full.getContext('2d').drawImage(image, 0, 0)
  ctx.drawImage(full, 0, 0, 64, 40)
  const pixels = [...ctx.getImageData(0, 0, 64, 40).data]
  return { width: image.naturalWidth, height: image.naturalHeight, clear: pixels.filter((value, i) => i % 4 === 3 && value < 8).length / 2560, solid: pixels.every((value, i) => i % 4 !== 3 || value === 255), pixels }
}, [Buffer.from(bytes).toString('base64'), type])

test('a poster exports as PNG, JPG, WebP, and real SVG shapes', async ({ page }) => {
  await openStudio(page)
  const screen = await artwork(page)
  const dialog = await openExport(page)
  const types = { PNG: ['png', [0x89, 0x50, 0x4e, 0x47]], JPG: ['jpeg', [0xff, 0xd8, 0xff]], WebP: ['webp', [0x52, 0x49, 0x46, 0x46]] }
  await pick(dialog, '2K')
  for (const [name, [type, magic]] of Object.entries(types)) {
    await pick(dialog, name)
    const file = await download(page, () => dialog.getByRole('button', { name: `Download ${name}` }).click())
    const bytes = readFileSync(file.path)
    expect([...bytes.subarray(0, magic.length)]).toEqual(magic)
    const seen = await look(page, bytes, `image/${type}`)
    expect(seen.width).toBe(2560)
    expect(difference(seen.pixels, screen)).toBeLessThan(6)
  }
  await pick(dialog, 'SVG')
  const file = await download(page, () => dialog.getByRole('button', { name: 'Download SVG' }).click())
  const svg = readFileSync(file.path, 'utf8')
  expect(svg).not.toContain('<image')
  expect(svg).toContain('<path')
  expect(difference((await look(page, svg, 'image/svg+xml')).pixels, screen)).toBeLessThan(6)
})

test('one tile, one layer, a pattern tile, and a cluster export alone', async ({ page }) => {
  await openStudio(page)
  await page.locator('[data-tile="0,1"]').click()
  await page.locator('dialog').getByRole('button', { name: 'Export tile' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export Studio' })
  await pick(dialog, 'Custom')
  await dialog.getByRole('spinbutton', { name: 'Width' }).fill('640')
  await dialog.getByRole('spinbutton', { name: 'Width' }).press('Tab')
  const tile = await look(page, readFileSync((await download(page, () => dialog.getByRole('button', { name: 'Download PNG' }).click())).path))
  expect([tile.width, tile.height, tile.solid]).toEqual([640, 640, false])
  await dialog.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: 'Choose tiles' }).click()
  for (const key of ['1,1', '1,2', '2,2']) await page.locator(`[data-tile="${key}"]`).click()
  await page.locator('.inspector').getByRole('button', { name: 'Export', exact: true }).click()
  await pick(dialog, '2x')
  const cluster = await look(page, readFileSync((await download(page, () => dialog.getByRole('button', { name: 'Download PNG' }).click())).path))
  expect(cluster.width).toBe(cluster.height)
  // One of the four squares in this L shape was never chosen, so a quarter stays clear.
  expect(cluster.clear).toBeGreaterThan(0.2)
  expect(cluster.clear).toBeLessThan(0.35)
  await dialog.getByRole('button', { name: 'Close' }).click()

  await setMode(page, 'canvas')
  await page.getByTitle('Floating Glass Orbs').click()
  await page.getByLabel('Style category').selectOption({ label: 'Patterns' })
  await page.locator('.dock .style').nth(1).click()
  await page.getByRole('button', { name: 'Export seamless tile' }).click()
  await pick(dialog, 'SVG')
  const pattern = readFileSync((await download(page, () => dialog.getByRole('button', { name: 'Download SVG' }).click())).path, 'utf8')
  expect(pattern).not.toContain('<image')
  await dialog.getByRole('combobox', { name: 'What to export' }).selectOption({ label: await dialog.getByRole('combobox', { name: 'What to export' }).locator('option').filter({ hasText: 'Floating Glass Orbs' }).first().textContent() })
  await pick(dialog, 'PNG')
  await pick(dialog, '1x')
  const orbs = await look(page, readFileSync((await download(page, () => dialog.getByRole('button', { name: 'Download PNG' }).click())).path))
  expect(orbs.clear).toBeGreaterThan(0.3)
})

const probe = path => {
  const report = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_name,width,height,r_frame_rate,nb_read_frames:format=duration', '-of', 'json', path]))
  const [stream] = report.streams
  const [top, bottom] = stream.r_frame_rate.split('/').map(Number)
  return { codec: stream.codec_name, width: stream.width, height: stream.height, rate: top / bottom, frames: Number(stream.nb_read_frames), seconds: Number(report.format.duration) }
}

for (const [name, codec, rate] of [['MP4', 'h264', 60], ['WebM', 'vp9', 30], ['GIF', 'gif', 50]]) {
  test(`${name} exports loop at the chosen speed and length`, async ({ page }) => {
    test.setTimeout(170000)
    await openStudio(page, 'canvas')
    await page.getByTitle('Gradients', { exact: true }).click()
    const dialog = await openExport(page, 'Motion')
    await dialog.getByRole('button', { name: 'Turn on Ambient Motion' }).click()
    await pick(dialog, name)
    await dialog.locator('.segments').filter({ has: page.locator(name === 'GIF' ? 'input[aria-label*="480"]' : 'input[aria-label="720p"]') }).locator('label').first().click()
    await pick(dialog.getByRole('radiogroup', { name: 'Frames per second' }), `${rate}`)
    await dialog.getByRole('slider', { name: 'Loop length' }).fill('2')
    const file = await download(page, () => dialog.getByRole('button', { name: `Download ${name}` }).click(), 150000)
    const video = probe(file.path)
    expect(video.codec).toBe(codec)
    expect(video.frames).toBe(rate * 2)
    expect(video.rate).toBeCloseTo(rate, 0)
    expect(video.seconds).toBeCloseTo(2, 1)
    expect(video.width / video.height).toBeCloseTo(16 / 9, 1)
    if (name !== 'GIF') expect(video.height).toBe(720)
  })
}

test('a Style Pack has all five folders, and opening it brings the design back', async ({ page }) => {
  test.setTimeout(120000)
  await openStudio(page)
  for (const key of ['0,0', '2,3']) await lockTile(page, key)
  await setMode(page, 'canvas')
  await page.getByTitle('Silky Fluid Flow').click()
  await page.getByTitle('Floating Glass Orbs').click()
  await page.waitForTimeout(400)
  const [original, layers] = [await artwork(page), await read(page, 'studio', 'store.design.layers')]
  const dialog = await openExport(page, 'Style Pack')
  await pick(dialog, '2K')
  const file = await download(page, () => dialog.getByRole('button', { name: 'Download Style Pack' }).click())
  const zip = unzipSync(readFileSync(file.path))
  const names = Object.keys(zip).map(name => name.split('/').slice(1).join('/')).filter(name => name && !name.endsWith('/'))
  const inside = folder => names.filter(name => name.startsWith(`${folder}/`)).map(name => name.slice(folder.length + 1))
  const get = name => Object.entries(zip).find(([path]) => path.endsWith(name))[1]
  expect(inside('Wallpapers').sort()).toEqual(['desktop-16x9.png', 'mobile-9x16.png', 'square-1x1.png', 'ultrawide-21x9.png'])
  expect(inside('Individual_Tiles')).toHaveLength(3)
  expect(inside('Individual_Tiles')).toContain('poster.png')
  expect(inside('Separated_Layers')).toHaveLength(layers.length)
  expect(inside('Color_Palettes').some(name => name.endsWith('.ase'))).toBe(true)
  expect(inside('Color_Palettes')).toHaveLength(6)
  expect(inside('Project_Recipe')).toHaveLength(1)
  for (const [name, ratio] of [['desktop-16x9.png', 16 / 9], ['mobile-9x16.png', 9 / 16], ['square-1x1.png', 1], ['ultrawide-21x9.png', 21 / 9]]) {
    const { width, height, solid } = await look(page, get(name))
    expect(width / height).toBeCloseTo(ratio, 2)
    expect(Math.max(width, height)).toBe(2560)
    expect(solid).toBe(true)
  }
  const orbs = await look(page, get(inside('Separated_Layers').find(name => name.includes('orbs'))))
  expect(orbs.clear).toBeGreaterThan(0.3)

  // Start over, then open the pack itself.
  await dialog.getByRole('button', { name: 'Close' }).click()
  await page.keyboard.press('Escape')
  await page.locator('.dock .style').first().click()
  await page.waitForTimeout(400)
  expect(difference(original, await artwork(page))).toBeGreaterThan(5)
  await openExport(page, 'Style Pack')
  await dialog.locator('input[type=file]').setInputFiles({ name: 'pack.zip', mimeType: 'application/zip', buffer: readFileSync(file.path) })
  await expect(dialog).toBeHidden()
  await page.waitForTimeout(600)
  expect(difference(original, await artwork(page))).toBeLessThan(0.3)
})

test('every ready-made kit has its promised files and sizes', async ({ page }) => {
  test.setTimeout(120000)
  await openStudio(page)
  const dialog = await openExport(page, 'Kits')
  for (const [name, count] of [['Device Pack', 4], ['Brand and Social Kit', 5], ['Slide Deck Pack', 6]]) {
    await dialog.locator('.kits label').filter({ hasText: name }).click()
    const file = await download(page, () => dialog.getByRole('button', { name: `Download ${name}` }).click())
    const files = Object.entries(unzipSync(readFileSync(file.path))).filter(([path]) => path.endsWith('.png'))
    expect(files).toHaveLength(count)
    for (const [path, bytes] of files) {
      const [, width, height] = path.match(/-(\d+)x(\d+)\.png$/).map(Number)
      const seen = await look(page, bytes)
      expect([seen.width, seen.height]).toEqual([width, height])
    }
  }
})

test('chosen tray items export together', async ({ page }) => {
  await openStudio(page)
  for (const key of ['0,0', '0,1']) await lockTile(page, key)
  await setMode(page, 'wallpaper')
  await page.locator('.heart').first().click()
  await pick(page.locator('.tray'), 'Assets')
  await page.getByRole('button', { name: 'Choose items to export together' }).click()
  for (const item of await page.locator('.tray .asset').all()) await item.click()
  await page.getByRole('button', { name: 'Export 3 items' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export Studio' })
  await pick(dialog.getByRole('radiogroup', { name: 'Size' }), '2K')
  const file = await download(page, () => dialog.getByRole('button', { name: 'Download 3 items' }).click())
  const names = Object.keys(unzipSync(readFileSync(file.path))).filter(name => !name.endsWith('/'))
  expect(names.filter(name => name.includes('/Tiles/'))).toHaveLength(2)
  expect(names.filter(name => name.includes('/Wallpapers/'))).toHaveLength(1)
  expect(names.some(name => name.includes('/Project_Recipe/'))).toBe(true)
})

test('copy buttons fill the clipboard, and a shared link opens the same design', async ({ page, context }) => {
  await openStudio(page, 'canvas')
  await tab(page, 'Layers')
  await page.getByRole('button', { name: 'Text', exact: true }).click()
  await page.waitForTimeout(500)
  const original = await artwork(page)
  const dialog = await openExport(page, 'Copy')
  const clip = () => page.evaluate(() => navigator.clipboard.readText())
  await dialog.getByRole('button', { name: /^Copy #/ }).first().click()
  expect(await clip()).toMatch(/^#[0-9a-f]{6}$/)
  for (const [name, part] of [['CSS variables', '--'], ['Tailwind 4 theme', '@theme'], ['Tailwind 3 config', 'colors'], ['JSON tokens', '$value']]) {
    await dialog.getByRole('button', { name: `Copy ${name}` }).click()
    await expect.poll(clip).toContain(part)
  }
  await dialog.getByRole('button', { name: /Copy .*[Gg]radient/ }).first().click()
  await expect.poll(clip).toMatch(/gradient\(/)
  await dialog.getByRole('button', { name: /Copy .*[Gg]lass/ }).first().click()
  await expect.poll(clip).toContain('backdrop-filter')
  await dialog.getByRole('button', { name: 'Copy image' }).click()
  await expect.poll(() => page.evaluate(async () => (await navigator.clipboard.read())[0].types.join())).toContain('image/png')
  await dialog.getByRole('button', { name: 'Copy share link' }).click()
  await expect.poll(clip).toContain('#design=')
  const link = await clip()
  const other = await (await context.browser().newContext({ viewport: { width: 1280, height: 820 } })).newPage()
  await other.goto(link)
  await expect(other.getByText(/Shared design opened/)).toBeVisible()
  await other.waitForTimeout(700)
  expect(difference(original, await artwork(other))).toBeLessThan(0.3)
  await other.context().close()
})
