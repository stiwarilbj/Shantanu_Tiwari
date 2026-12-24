import { expect, lockTile, openExport, openStudio, pick, read, reopen, setMode, tab, test } from './helpers.js'

const toast = (page, text) => page.locator('.toast', { hasText: text })
/** True when a person can see and select this, because nothing is drawn over it. */
const onTop = locator => locator.evaluate(element => {
  const box = element.getBoundingClientRect()
  return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
})
const picture = async page => ({
  name: 'photo.png', mimeType: 'image/png',
  buffer: Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 40
    canvas.getContext('2d').fillRect(0, 0, 40, 20)
    return canvas.toDataURL('image/png').split(',')[1]
  }), 'base64'),
})
async function createWallpapers(page, prompt = 'teal fog') {
  await setMode(page, 'wallpaper')
  await page.locator('#wallpaper-prompt').fill(prompt)
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await expect.poll(() => read(page, 'assets', 'store.ofKind("wallpaper").length')).toBe(4)
}

test('mosaic tiles respond unless the Layers panel is open', async ({ page }) => {
  await openStudio(page)
  await tab(page, 'Finish')
  await page.locator('[data-tile="0,0"]').click()
  await expect(page.getByRole('dialog', { name: 'Mosaic tile' })).toBeVisible()
  await page.keyboard.press('Escape')
  await tab(page, 'Layers')
  await expect(page.locator('[data-tile]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Close inspector' }).click()
  await page.locator('[data-tile="0,0"]').click()
  await expect(page.getByRole('dialog', { name: 'Mosaic tile' })).toBeVisible()
})

test('undo and redo stay where the change was made', async ({ page }) => {
  await openStudio(page)
  await page.getByRole('slider', { name: 'Columns' }).fill('9')
  await setMode(page, 'canvas')
  await page.locator('.dock .style').nth(12).click()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await read(page, 'studio', '[store.mode, store.docs.canvas.layers.length]')).toEqual(['canvas', 0])
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await read(page, 'studio', '[store.mode, store.mosaic.cols]')).toEqual(['mosaic', 8])
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  expect(await read(page, 'studio', '[store.mode, store.mosaic.cols]')).toEqual(['mosaic', 9])
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  expect(await read(page, 'studio', 'store.mode')).toBe('canvas')
})

test('undo keys work right after using a slider or a menu, but not while typing', async ({ page }) => {
  await openStudio(page)
  const columns = page.getByRole('slider', { name: 'Columns' })
  await columns.focus()
  await page.keyboard.press('ArrowRight')
  expect(await read(page, 'studio', 'store.mosaic.cols')).toBe(9)
  await page.keyboard.press('Control+z')
  expect(await read(page, 'studio', 'store.mosaic.cols')).toBe(8)
  await expect(columns).toHaveValue('8')
  await page.keyboard.press('Control+Shift+z')
  expect(await read(page, 'studio', 'store.mosaic.cols')).toBe(9)
  await page.locator('.inspector input[type="text"]').first().focus()
  await page.keyboard.press('Control+z')
  expect(await read(page, 'studio', 'store.mosaic.cols')).toBe(9)
  // A slider's own arrow keys don't also nudge the selected layer.
  await setMode(page, 'canvas')
  await page.getByRole('button', { name: 'Text', exact: true }).click()
  const x = await read(page, 'studio', 'store.layer.x')
  await page.getByRole('slider', { name: 'Letter spacing' }).focus()
  await page.keyboard.press('ArrowRight')
  expect(await read(page, 'studio', 'store.layer.x')).toBe(x)
})

test('locking several chosen tiles is one step', async ({ page }) => {
  await openStudio(page)
  await page.getByRole('button', { name: 'Choose tiles' }).click()
  for (const key of ['0,0', '0,1', '1,1']) await page.locator(`[data-tile="${key}"]`).click()
  const before = await read(page, 'studio', 'store.history.length')
  await page.locator('.inspector').getByRole('button', { name: 'Lock', exact: true }).click()
  expect(await read(page, 'studio', '[Object.keys(store.mosaic.locks).length, store.history.length]')).toEqual([3, before + 1])
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await read(page, 'studio', 'Object.keys(store.mosaic.locks).length')).toBe(0)
})

test('choosing tiles ends with the mode, and undo forgets tiles that are gone', async ({ page }) => {
  await openStudio(page)
  await page.getByRole('button', { name: 'Choose tiles' }).click()
  await setMode(page, 'canvas')
  await setMode(page, 'mosaic')
  await expect(page.getByRole('button', { name: 'Choose tiles' })).toBeVisible()
  await page.getByRole('slider', { name: 'Rows' }).fill('7')
  await page.getByRole('button', { name: 'Choose tiles' }).click()
  await page.locator('[data-tile="6,0"]').click()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await read(page, 'studio', '[store.mosaic.rows, store.chosenTiles.length]')).toEqual([5, 0])
})

test('an edited wallpaper is kept when you go back to the gallery', async ({ page }) => {
  await openStudio(page, 'wallpaper')
  await page.locator('.card .open').first().click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'All wallpapers' }).click()
  // Nothing changed, so there is nothing to keep.
  expect(await read(page, 'assets', 'store.ofKind("wallpaper").length')).toBe(0)
  await page.locator('.card .open').first().click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.locator('.dock .style').nth(12).click()
  await page.reload()
  await reopen(page, /^Open /)
  await page.getByRole('button', { name: 'All wallpapers' }).click()
  await expect(toast(page, 'saved under Yours')).toBeVisible()
  expect(await read(page, 'assets', 'store.ofKind("wallpaper")[0].design.layers.length')).toBeGreaterThan(1)
  await toast(page, 'saved under Yours').getByRole('button', { name: 'Undo' }).click()
  expect(await read(page, 'studio', '[store.context, store.docs.wallpaper !== null]')).toEqual(['wallpaper', true])
  expect(await read(page, 'assets', 'store.ofKind("wallpaper").length')).toBe(0)
})

test('a change made right before leaving is kept', async ({ page }) => {
  await openStudio(page)
  await page.getByRole('slider', { name: 'Columns' }).fill('11')
  await page.reload()
  await reopen(page, 'Open Mosaic poster')
  await expect(page.locator('.tile').first()).toBeVisible()
  expect(await read(page, 'studio', 'store.mosaic.cols')).toBe(11)
  // The kept copy moves into the database, so it can't bring back old work later.
  await expect.poll(() => page.evaluate(() => localStorage.length)).toBe(0)
  await page.getByRole('slider', { name: 'Columns' }).fill('6')
  await page.waitForTimeout(700)
  await page.reload()
  await reopen(page, 'Open Mosaic poster')
  await expect(page.locator('.tile').first()).toBeVisible()
  expect(await read(page, 'studio', 'store.mosaic.cols')).toBe(6)
})

test('removing a tray picture can be undone and never blanks a design that uses it', async ({ page }) => {
  await openStudio(page, 'canvas')
  await page.locator('.inspector input[type="file"]').setInputFiles(await picture(page))
  await expect.poll(() => read(page, 'studio', 'store.docs.canvas.layers.at(-1)?.type')).toBe('image')
  await pick(page.locator('.tray'), 'Assets')
  const remove = page.getByRole('button', { name: /^Remove photo/ })
  await remove.click()
  await expect(remove).toHaveCount(0)
  await toast(page, 'removed').getByRole('button', { name: 'Undo' }).click()
  await remove.click()
  await expect(remove).toHaveCount(0)
  await page.waitForTimeout(700)
  await page.reload()
  await reopen(page, 'Open My composition')
  await expect(page.locator('.frame .picture')).toBeVisible()
  const id = await read(page, 'studio', 'store.docs.canvas.layers.at(-1).assetId')
  expect(await read(page, 'assets', `store.items.some(item => item.id === "${id}")`)).toBe(true)
  await expect(page.getByRole('button', { name: /^Remove photo/ })).toHaveCount(0)
  // Once no design needs it, the next visit clears it out.
  await page.evaluate(() => {
    const { $pinia } = document.querySelector('#app').__vue_app__.config.globalProperties
    const studio = $pinia._s.get('studio')
    studio.change('Delete image', design => { design.layers.pop() })
    studio.save()
  })
  await page.waitForTimeout(300)
  await page.reload()
  await expect(page.locator('.frame .picture')).toBeVisible()
  expect(await read(page, 'assets', `store.items.some(item => item.id === "${id}")`)).toBe(false)
})

test('other tray items can be brought back after removing them', async ({ page }) => {
  await openStudio(page, 'canvas')
  await pick(page.locator('.tray'), 'Assets')
  await page.getByRole('button', { name: 'Save design' }).click()
  await page.getByRole('button', { name: 'Remove My composition' }).click()
  expect(await read(page, 'assets', 'store.ofKind("canvas").length')).toBe(0)
  await toast(page, 'removed').getByRole('button', { name: 'Undo' }).click()
  expect(await read(page, 'assets', 'store.ofKind("canvas").length')).toBe(1)
})

test('new wallpapers keep their order after a reload, with the exact seed first', async ({ page }) => {
  await openStudio(page, 'wallpaper')
  const seed = await read(page, 'studio', 'store.draft.seed')
  await createWallpapers(page)
  const order = () => read(page, 'assets', 'store.wallpapers.slice(0, 4).map(item => item.design.seed)')
  const wanted = [seed, `${seed}-2`, `${seed}-3`, `${seed}-4`]
  expect(await order()).toEqual(wanted)
  await page.waitForTimeout(700)
  await page.reload()
  await setMode(page, 'wallpaper')
  await expect(page.locator('.card').first()).toBeVisible()
  expect(await order()).toEqual(wanted)
})

test('next and previous follow the gallery filter', async ({ page }) => {
  await openStudio(page, 'wallpaper')
  for (const i of [1, 4, 7]) await page.evaluate(i => {
    const assets = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('assets')
    assets.toggleFavorite(assets.samples[i].id)
  }, i)
  await page.getByRole('button', { name: /^Favorites/ }).click()
  await expect(page.locator('.card')).toHaveCount(3)
  await page.locator('.card .open').first().click()
  const open = () => read(page, 'ui', 'store.wallpaperOpen')
  const seen = [await open()]
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Next wallpaper' }).click()
    seen.push(await open())
  }
  const favorites = await read(page, 'assets', 'store.sampleFavorites')
  expect(seen.every(id => favorites.includes(id))).toBe(true)
  expect(seen[3]).toBe(seen[0])
  // Removing the open one from the favorites still leaves a way to the others.
  await page.getByRole('button', { name: 'Favorite', exact: true }).click()
  await page.getByRole('button', { name: 'Next wallpaper' }).click()
  expect(await read(page, 'assets', 'store.sampleFavorites')).toContain(await open())
})

test('messages show on top of an open dialog', async ({ page }) => {
  await openStudio(page, 'wallpaper')
  await page.locator('.card .open').first().click()
  await page.getByRole('button', { name: 'Copy link' }).click()
  await expect(toast(page, 'Link copied')).toHaveCount(1)
  await page.waitForTimeout(300)
  expect(await onTop(toast(page, 'Link copied'))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await openExport(page, 'Copy')
  await page.getByRole('button', { name: 'Copy share link' }).click()
  await page.waitForTimeout(400)
  expect(await onTop(toast(page, 'Link copied').last())).toBe(true)
})

test('a closing dialog ignores clicks and frees the page at once', async ({ page }) => {
  await openStudio(page, 'wallpaper')
  await page.locator('.card .open').first().click()
  await expect(page.getByRole('button', { name: 'Next wallpaper' })).toBeVisible()
  await page.waitForTimeout(600)
  // Everything happens in one go, so this lands while the dialog is still fading.
  const during = await page.evaluate(async () => {
    const dialog = document.querySelector('dialog')
    const controls = [...dialog.querySelectorAll('button')]
    const middle = [innerWidth / 2, innerHeight / 2]
    controls.find(button => button.ariaLabel === 'Close').click()
    await new Promise(resolve => { setTimeout(resolve) })
    const present = dialog.isConnected
    return { present, blocked: dialog.matches(':modal'), covered: dialog.contains(document.elementFromPoint(...middle)), focusInside: dialog.contains(document.activeElement) }
  })
  expect(during).toMatchObject({ present: true, blocked: false, covered: false, focusInside: false })
  await page.locator('.modes button').first().click()
  await expect(page.locator('dialog')).toHaveCount(0)
  // The export dialog closes just as cleanly, and can open again right away.
  await openExport(page, 'Style Pack')
  await page.keyboard.press('Escape')
  await page.locator('.export').first().click()
  await expect(page.locator('dialog[open]')).toHaveCount(1)
  await pick(page.locator('dialog[open]'), 'Kits')
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).toHaveCount(0)
  await lockTile(page, '1,1')
})

test('undo leaves the prompt, shape, and size you picked alone', async ({ page }) => {
  await openStudio(page, 'wallpaper')
  await page.getByRole('textbox', { name: 'Describe a wallpaper' }).fill('Misty teal dawn')
  await page.locator('.prompt-bar .segments label').filter({ hasText: 'Phone' }).click()
  await page.locator('.dock .style').nth(2).click()
  const draft = () => read(page, 'studio', '[store.draft.prompt, store.draft.aspect, store.draft.pinned.length]')
  expect(await draft()).toEqual(['Misty teal dawn', '9:16', 1])
  await page.getByRole('button', { name: 'Undo' }).click()
  expect(await draft()).toEqual(['Misty teal dawn', '9:16', 0])
  await page.getByRole('button', { name: 'Redo' }).click()
  expect(await draft()).toEqual(['Misty teal dawn', '9:16', 1])
})
