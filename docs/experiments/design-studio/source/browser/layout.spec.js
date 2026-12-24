import { expect, openExport, pick, setMode, test } from './helpers.js'

/** Everything on screen that sticks out, gets cut off, or sits under something else. */
const problemsOn = page => page.evaluate(() => {
  const found = new Set()
  const root = document.querySelector('dialog[open]') ?? document.querySelector('#app')
  const name = element => (element.getAttribute('aria-label') || element.textContent.trim() || element.placeholder || element.className || element.tagName).toString().slice(0, 40)
  const scroller = element => {
    for (let at = element.parentElement; at; at = at.parentElement) if (/auto|scroll/.test(getComputedStyle(at).overflow)) return at.getBoundingClientRect()
    return null
  }
  const within = (x, y, box) => x > box.left && x < box.right && y > box.top && y < box.bottom
  const screen = { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
  // On a phone an open panel is a sheet, and what it covers is out of reach on purpose.
  const ui = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('ui')
  const sheet = ui.compact ? root.querySelector('.inspector-body, .tray-body')?.getBoundingClientRect() : null
  for (const element of root.querySelectorAll('*')) {
    const box = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    if (box.width <= 1 || box.height <= 1 || style.visibility === 'hidden' || element.closest('.sr-only, [inert]')) continue
    if (/auto|scroll/.test(style.overflowY) && style.overflowX === 'hidden' && element.scrollWidth > element.clientWidth + 1) found.add(`"${element.className}" is ${element.scrollWidth - element.clientWidth}px too wide`)
    // A panel or scrolling area that ends past the screen has a part nobody can reach.
    if (element.matches('.glass, .scroll, .picture') && !element.closest('.wall') && !scroller(element) && (box.top < -1 || box.bottom > innerHeight + 1)) found.add(`"${element.className}" goes ${Math.round(Math.max(-box.top, box.bottom - innerHeight))}px past the screen`)
    const words = [...element.childNodes].filter(node => node.nodeType === 3 && node.textContent.trim())
    if (words.length && style.opacity !== '0' && !element.matches('option, select')) {
      const range = document.createRange()
      range.setStart(words[0], 0)
      range.setEnd(words.at(-1), words.at(-1).length)
      const text = range.getBoundingClientRect()
      const holder = (element.closest('button, label, li, p, .glass, .section') ?? element.parentElement).getBoundingClientRect()
      if (style.textOverflow !== 'ellipsis' && (text.right > holder.right + 2 || text.left < holder.left - 2)) found.add(`"${name(element)}" sticks out of its box`)
      if (element.matches('button, .segment-name, h2, h3') && text.height > parseFloat(style.fontSize) * 2.1) found.add(`"${name(element)}" wraps onto a second line`)
    }
    if (!element.matches('button, input, select, textarea, a') || element.disabled || element.matches('.tile, .badge, .orb, .node')) continue
    // The gallery scrolls behind the dock, and there is room to bring the last card out.
    if (element.closest('.wall, .filters')) continue
    const view = scroller(element)
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    if (!view && (box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1)) found.add(`"${name(element)}" runs off the screen`)
    if (!within(x, y, screen) || (view && !within(x, y, view)) || (sheet && within(x, y, sheet) && !element.closest('.inspector-body, .tray-body'))) continue
    const top = document.elementFromPoint(x, y)
    if (top && !top.matches('.segment-pill') && !element.contains(top) && !top.contains(element) && (!top.closest('label') || top.closest('label') !== element.closest('label'))) found.add(`"${name(element)}" is under "${name(top)}"`)
  }
  // Controls sit beside the artwork, never on it or under it. A phone's open sheet is the one thing that comes up from below.
  const frame = root.querySelector('.frame')?.getBoundingClientRect()
  for (const panel of frame ? root.querySelectorAll('.glass:not(.region-actions)') : []) {
    const box = panel.getBoundingClientRect()
    if (!box.width || box.right <= frame.left + 0.5 || box.left >= frame.right - 0.5 || (ui.compact && panel.matches('.inspector-body, .tray-body'))) continue
    if (box.bottom > frame.bottom + 0.5) found.add(`"${panel.className}" is under the canvas`)
    else if (box.bottom > frame.top + 0.5) found.add(`"${panel.className}" covers the canvas`)
  }
  const [strip, zone] = ['.strip-zone > .glass', '.strip-zone'].map(part => root.querySelector(part)?.getBoundingClientRect())
  if (strip && (strip.top < zone.top - 0.5 || strip.bottom > zone.bottom + 0.5)) found.add(`The strip is ${Math.round(strip.height - zone.height)}px too tall`)
  const page = document.scrollingElement
  if (page.scrollHeight > innerHeight || page.scrollWidth > innerWidth) found.add(`The page scrolls: ${page.scrollWidth} by ${page.scrollHeight}`)
  return [...found]
})

const sizes = [[1440, 900], [1280, 720], [1280, 640], [1024, 768], [900, 700], [768, 1024], [600, 900], [390, 844], [360, 640], [320, 568], [844, 390], [720, 450]]
for (const [width, height] of sizes) {
  test.describe(`${width} by ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: width < 800 || height < 400 })
    test('nothing overlaps, wraps badly, or runs off', async ({ page }) => {
      await page.addInitScript(() => {
        window.resizeErrors = []
        window.addEventListener('error', event => {
          if (event.message?.includes('ResizeObserver')) window.resizeErrors.push(event.message)
        })
      })
      const report = {}
      const look = async place => {
        await page.waitForTimeout(500)
        const found = await problemsOn(page)
        if (found.length) report[place] = found
      }
      const inspector = async open => {
        const button = page.getByRole('button', { name: open ? 'Open inspector' : 'Close inspector' })
        if (await button.count()) await button.click()
        if (!open) await expect(page.locator('.inspector-body')).toHaveCount(0)
      }
      await page.goto('/')
      await expect(page.locator('.frame')).toBeVisible()
      await look('blank canvas')
      const opener = page.getByRole('button', { name: 'Open asset tray' })
      if (await opener.count()) await opener.click()
      await look('styles')
      await pick(page.locator('.tray'), 'Patterns')
      await look('patterns')
      await pick(page.locator('.tray'), 'Styles')
      await page.getByRole('button', { name: 'Add mosaic' }).click()
      await look('placed mosaic')
      await page.getByRole('button', { name: 'Close asset tray' }).click()
      for (const mode of ['mosaic', 'wallpaper', 'canvas']) {
        await setMode(page, mode)
        if (mode === 'wallpaper') await page.getByRole('textbox', { name: 'Describe a wallpaper' }).fill('Misty teal dawn behind fluted glass with golden sunset clouds over a calm stormy ocean and soft velvet mountains in a warm desert at night')
        if (mode === 'canvas') {
          await page.evaluate(() => {
            const studio = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('studio')
            studio.change('Long name', design => { design.layers[0].name = 'A very long layer name that goes on and on without stopping anywhere' })
            studio.select(studio.design.layers[0].id)
          })
        }
        await inspector(true)
        await page.waitForTimeout(400)
        const tabs = page.locator('.inspector .tabs label')
        for (let i = 0; i < Math.max(1, await tabs.count()); i++) {
          if (await tabs.count()) await tabs.nth(i).click()
          await look(`${mode} ${await tabs.count() ? await tabs.nth(i).textContent() : 'colors'}`)
        }
        if (mode === 'canvas') {
          for (const [name, add] of [['pattern', "addPattern('retro', 'flowers')"], ['glass', "addStyle('glass-morphism')"]]) {
            await page.evaluate(add => new Function('studio', `studio.${add}`)(document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('studio')), add)
            await pick(page.locator('.inspector'), 'Layers')
            await look(`${name} settings`)
            await page.locator('.inspector-scroll').evaluate(scroll => { scroll.scrollTop = 420 })
            await look(`more ${name} settings`)
          }
        }
        await inspector(false)
        await look(`${mode} with panels closed`)
      }
      await page.getByRole('button', { name: 'Open asset tray' }).click()
      await pick(page.locator('.tray'), 'Assets')
      await look('tray')
      await page.getByRole('button', { name: 'Close asset tray' }).click()
      await page.waitForTimeout(400)
      const dialog = await openExport(page)
      for (const label of await dialog.locator('.tabs label').all()) {
        await label.click()
        await look(`export ${await label.textContent()}`)
      }
      await dialog.getByRole('button', { name: 'Close' }).click()
      await setMode(page, 'mosaic')
      await page.waitForTimeout(500)
      await page.locator('[data-tile="0,0"]').click()
      await look('tile editor')
      await page.keyboard.press('Escape')
      await setMode(page, 'wallpaper')
      await page.waitForTimeout(500)
      await page.locator('.card .open').first().click()
      await look('wallpaper details')
      expect(report).toEqual({})
      expect(await page.evaluate(() => window.resizeErrors)).toEqual([])
    })
  })
}
