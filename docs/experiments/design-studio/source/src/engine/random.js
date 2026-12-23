// Seeded random numbers. The same text seed always gives the same sequence.

export function hashSeed(text) {
  let h = 1779033703 ^ text.length
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507)
  h = Math.imul(h ^ (h >>> 13), 3266489909)
  return (h ^ (h >>> 16)) >>> 0
}

export function createRandom(...seed) {
  let a = hashSeed(seed.join('|'))
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    range: (min, max) => min + next() * (max - min),
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    chance: probability => next() < probability,
    pick: list => list[Math.floor(next() * list.length)],
    weighted(entries) {
      const total = entries.reduce((sum, [, weight]) => sum + weight, 0)
      let at = next() * total
      for (const [value, weight] of entries) {
        at -= weight
        if (at < 0) return value
      }
      return entries.at(-1)[0]
    },
    shuffle(list) {
      const copy = [...list]
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]]
      }
      return copy
    },
  }
}

const seedWords = [
  'amber', 'atlas', 'birch', 'breeze', 'cedar', 'cinder', 'clover', 'cobalt', 'comet', 'coral', 'dune', 'ember',
  'fable', 'fern', 'flint', 'harbor', 'hazel', 'indigo', 'juniper', 'kite', 'lagoon', 'lantern', 'linen', 'lumen',
  'maple', 'marble', 'meadow', 'mica', 'moss', 'north', 'ochre', 'olive', 'opal', 'orbit', 'pebble', 'pine',
  'plume', 'poppy', 'quartz', 'reef', 'ripple', 'saffron', 'sage', 'solar', 'sparrow', 'tide', 'tulip', 'velvet',
  'willow', 'zephyr',
]

// New seeds come from the browser's own randomness, then everything after that is repeatable.
export function newSeed() {
  const [a, b, c] = crypto.getRandomValues(new Uint32Array(3))
  return `${seedWords[a % seedWords.length]}-${seedWords[b % seedWords.length]}-${100 + (c % 900)}`
}

let idCount = 0
export function newId(prefix = 'id') {
  idCount += 1
  return `${prefix}-${Date.now().toString(36)}${idCount.toString(36)}${crypto.getRandomValues(new Uint16Array(1))[0].toString(36)}`
}
