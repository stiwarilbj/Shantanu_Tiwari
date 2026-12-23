import { strFromU8, strToU8, deflateSync, inflateSync } from 'fflate'
import { readDesign } from './design.js'

const toUrl = bytes => btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join('')).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
const fromUrl = value => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
const largestDesign = 400_000

const trimNumbers = (key, value) => {
  if (key === 'id') return undefined
  return typeof value === 'number' ? Math.round(value * 10000) / 10000 : value
}
const withoutImages = layers => layers.filter(layer => layer.type !== 'image' && !(layer.type === 'mix' && [layer.mix.a, layer.mix.b].some(s => s.type === 'image')))
  .map(layer => (layer.type === 'design' ? { ...layer, design: { ...layer.design, layers: withoutImages(layer.design.layers) } } : layer))

/** A whole design packed into a link. Uploaded images stay behind because they are too big for one. */
export function encodeDesign(design) {
  const json = JSON.stringify({ ...design, layers: withoutImages(design.layers) }, trimNumbers)
  return toUrl(deflateSync(strToU8(json), { level: 9 }))
}

export function decodeDesign(code) {
  try {
    const bytes = inflateSync(fromUrl(code), { out: new Uint8Array(largestDesign) })
    return readDesign(JSON.parse(strFromU8(bytes)))
  } catch {
    return null
  }
}

export const shareLink = design => `${location.origin}${location.pathname}#design=${encodeDesign(design)}`
