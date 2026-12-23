import { colorNames, contrast, hexToOklch, parseHex, readableOn } from '../engine/color.js'
import { createCanvas } from '../engine/compositor.js'
import { fontFamily } from '../engine/design.js'

export const cssVariables = palette => `:root {\n${colorNames(palette).map((name, i) => `  --${name}: ${palette[i]};`).join('\n')}\n}\n`

export const tailwindConfig = palette => `/** Tailwind CSS 3: merge this into tailwind.config.js. For version 4, use tailwind.theme.css instead. */
export default {
  theme: {
    extend: {
      colors: {
${colorNames(palette).map((name, i) => `        '${name}': '${palette[i]}',`).join('\n')}
      },
    },
  },
}
`
export const tailwindTheme = palette => `@theme {\n${colorNames(palette).map((name, i) => `  --color-${name}: ${palette[i]};`).join('\n')}\n}\n`

export const jsonTokens = palette => `${JSON.stringify({
  color: { $type: 'color', ...Object.fromEntries(colorNames(palette).map((name, i) => [name, { $value: palette[i] }])) },
}, null, 2)}\n`

/** Adobe Swatch Exchange: big-endian blocks with UTF-16 names and 32-bit float channels. */
export function aseFile(palette, group = 'Design Studio') {
  const names = colorNames(palette)
  const nameBytes = name => 2 + (name.length + 1) * 2
  const size = 12 + 6 + nameBytes(group) + palette.reduce((sum, _, i) => sum + 6 + nameBytes(names[i]) + 4 + 12 + 2, 0) + 6
  const view = new DataView(new ArrayBuffer(size))
  let at = 0
  const u16 = value => { view.setUint16(at, value); at += 2 }
  const u32 = value => { view.setUint32(at, value); at += 4 }
  const f32 = value => { view.setFloat32(at, value); at += 4 }
  const ascii = value => { for (const c of value) view.setUint8(at++, c.charCodeAt(0)) }
  const name = value => {
    u16(value.length + 1)
    for (let i = 0; i < value.length; i++) u16(value.charCodeAt(i))
    u16(0)
  }
  ascii('ASEF')
  u16(1)
  u16(0)
  u32(palette.length + 2)
  u16(0xc001)
  u32(nameBytes(group))
  name(group)
  palette.forEach((hex, i) => {
    u16(0x0001)
    u32(nameBytes(names[i]) + 4 + 12 + 2)
    name(names[i])
    ascii('RGB ')
    parseHex(hex).forEach(f32)
    u16(0)
  })
  u16(0xc002)
  u32(0)
  return new Uint8Array(view.buffer)
}

/** A 5 by 7 inch card at 300 dots per inch. */
export async function swatchCard(palette, title) {
  await Promise.all([600, 500].map(weight => document.fonts.load(`${weight} 40px ${fontFamily('instrument')}`)))
  const canvas = createCanvas(1500, 2100)
  const ctx = canvas.getContext('2d')
  const names = colorNames(palette)
  const font = (weight, size) => { ctx.font = `${weight} ${size}px ${fontFamily('instrument')}` }
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, 1500, 2100)
  const [left, top, width, height] = [110, 110, 1280, 1660]
  const each = height / palette.length
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(left, top, width, height, 56)
  ctx.clip()
  palette.forEach((hex, i) => {
    const y = top + i * each
    ctx.fillStyle = hex
    ctx.fillRect(left, y - 1, width, each + 2)
    ctx.fillStyle = readableOn(hex)
    ctx.textBaseline = 'middle'
    const middle = y + each / 2
    font(600, 58)
    ctx.textAlign = 'left'
    ctx.fillText(hex.toUpperCase(), left + 64, middle - 30)
    font(500, 36)
    ctx.fillText(names[i].replaceAll('-', ' '), left + 64, middle + 36)
    ctx.textAlign = 'right'
    ctx.fillText(`RGB ${parseHex(hex).map(c => Math.round(c * 255)).join(' ')}`, left + width - 64, middle - 26)
    const { l, c, h } = hexToOklch(hex)
    ctx.fillText(`OKLCH ${Math.round(l * 100)}% ${c.toFixed(2)} ${Math.round(h)}`, left + width - 64, middle + 32)
  })
  ctx.restore()
  ctx.fillStyle = '#14233b'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  font(600, 64)
  let name = title
  while (ctx.measureText(name).width > width && name.length > 4) name = `${name.slice(0, -2).trimEnd()}…`
  ctx.fillText(name, left, 1896)
  font(500, 36)
  ctx.fillStyle = '#475973'
  const pairs = palette.flatMap((a, i) => palette.slice(i + 1).map((b, j) => ({ ratio: contrast(a, b), i, j: i + 1 + j }))).sort((a, b) => b.ratio - a.ratio)[0]
  ctx.fillText(`Best text pair: ${palette[pairs.i].toUpperCase()} with ${palette[pairs.j].toUpperCase()}, ${pairs.ratio.toFixed(1)} to 1`, left, 1962)
  return canvas
}

export const paletteText = {
  css: ['colors.css', cssVariables, 'text/css'],
  tailwind: ['tailwind.config.js', tailwindConfig, 'text/javascript'],
  theme: ['tailwind.theme.css', tailwindTheme, 'text/css'],
  json: ['tokens.json', jsonTokens, 'application/json'],
}
