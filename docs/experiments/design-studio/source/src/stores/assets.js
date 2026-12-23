import { defineStore } from 'pinia'
import { markRaw, toRaw } from 'vue'
import { images } from '../engine/studio-engine.js'
import { clone, readDesign, readPalette } from '../engine/design.js'
import { newId } from '../engine/random.js'
import { createSamples } from '../engine/samples.js'
import { allItems, deleteItem, putItem, readState, writeState } from './database.js'

/**
 * Everything the visitor keeps. Kinds are wallpaper, canvas, palette, patch, tile, and image.
 * Locked mosaic tiles are not copied here; the tray reads them from the poster itself.
 */
export const useAssets = defineStore('assets', {
  state: () => ({ items: [], samples: createSamples(), sampleFavorites: [], ready: false, saves: true }),
  getters: {
    ofKind: state => kind => state.items.filter(item => item.kind === kind),
    wallpapers: state => [
      ...state.items.filter(item => item.kind === 'wallpaper').map(item => ({ id: item.id, design: item.design, favorite: item.favorite, sample: false, created: item.created, resolution: item.resolution })),
      ...state.samples.map(design => ({ id: design.id, design, favorite: state.sampleFavorites.includes(design.id), sample: true, created: 0 })),
    ],
  },
  actions: {
    async load() {
      try {
        const items = await allItems()
        this.sampleFavorites = (await readState('sample-favorites')) ?? []
        for (const item of items) {
          if (item.kind !== 'image') continue
          images.set(item.id, await createImageBitmap(item.blob).catch(() => null))
        }
        this.items = items.map(item => (item.blob ? { ...item, blob: markRaw(item.blob) } : item)).sort((a, b) => b.created - a.created)
      } catch {
        this.saves = false
      }
      this.ready = true
    },
    async keep(item) {
      try {
        await putItem({ ...clone({ ...toRaw(item), blob: undefined }), ...(item.blob && { blob: toRaw(item.blob) }) })
      } catch {
        this.saves = false
      }
    },
    add(kind, data) {
      const item = { id: newId(kind), kind, created: Date.now(), ...data }
      this.items = [item, ...this.items]
      this.keep(item)
      return item
    },
    change(id, data) {
      const item = this.items.find(entry => entry.id === id)
      if (!item) return
      Object.assign(item, data)
      this.keep(item)
    },
    remove(id) {
      this.items = this.items.filter(item => item.id !== id)
      deleteItem(id).catch(() => {})
    },
    restore(item) {
      this.items = [item, ...this.items].sort((a, b) => b.created - a.created)
      this.keep(item)
    },
    async addImage(blob, name = 'Image', id = newId('image')) {
      const bitmap = await createImageBitmap(blob)
      images.set(id, bitmap)
      if (this.items.some(item => item.id === id)) return this.items.find(item => item.id === id)
      const item = { id, kind: 'image', created: Date.now(), name, blob: markRaw(blob), width: bitmap.width, height: bitmap.height }
      this.items = [item, ...this.items]
      this.keep(item)
      return item
    },
    toggleFavorite(id) {
      if (id.startsWith('sample-')) {
        const on = this.sampleFavorites.includes(id)
        this.sampleFavorites = on ? this.sampleFavorites.filter(other => other !== id) : [...this.sampleFavorites, id]
        writeState('sample-favorites', [...this.sampleFavorites]).catch(() => { this.saves = false })
        return !on
      }
      const item = this.items.find(entry => entry.id === id)
      this.change(id, { favorite: !item.favorite })
      return item.favorite
    },
    savePalette(colors, name) {
      const palette = readPalette(colors)
      const same = this.items.find(item => item.kind === 'palette' && item.colors.join() === palette.join())
      return same ?? this.add('palette', { name, colors: palette })
    },
    findWallpaper(id) {
      return this.wallpapers.find(item => item.id === id)
    },
    /** Designs read back from storage go through the same checks as files and links. */
    readStored: input => readDesign(input),
  },
})
