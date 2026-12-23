import { copyProject, forgetProject, loadProjects, storeProject } from './projects.js'
import { defineStore } from 'pinia'
import { markRaw, toRaw } from 'vue'
import { images } from '../engine/studio-engine.js'
import { clone, readDesign, readPalette } from '../engine/design.js'
import { newId } from '../engine/random.js'
import { createSamples } from '../engine/samples.js'
import { deleteItem, putItem, readState, writeState } from './database.js'

/**
 * Everything the visitor keeps. Includes autosaved projects and assets in the tray.
 * Locked mosaic tiles are not copied here; the tray reads them from the poster itself.
 */
export const useAssets = defineStore('assets', {
  state: () => ({ items: [], samples: createSamples(), sampleFavorites: [], ready: false, saves: true }),
  getters: {
    projects: state => state.items.filter(item => item.kind === 'project').sort((a, b) => b.created - a.created),
    ofKind: state => kind => state.items.filter(item => item.kind === kind && !item.hidden),
    wallpapers: state => [
      ...state.items.filter(item => item.kind === 'wallpaper').map(item => ({ id: item.id, design: item.design, favorite: item.favorite, sample: false, created: item.created, resolution: item.resolution })),
      ...state.samples.map(design => ({ id: design.id, design, favorite: state.sampleFavorites.includes(design.id), sample: true, created: 0 })),
    ],
    /** Wallpapers in one gallery filter: all, mine, samples, or favorites. */
    wallpapersIn() {
      return filter => this.wallpapers.filter(item => ({ all: true, mine: !item.sample, samples: item.sample, favorites: item.favorite })[filter])
    },
  },
  actions: {
    async load(defaults) {
      try {
        const items = await this.withoutLeftovers(await loadProjects(defaults))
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
    /** Drop pictures that were removed from the tray earlier, once no design needs them. */
    async withoutLeftovers(items) {
      if (!items.some(item => item.hidden)) return items
      const designs = JSON.stringify(items.filter(item => item.kind !== 'image'))
      return items.filter(item => {
        if (!item.hidden || designs.includes(item.id)) return true
        deleteItem(item.id).catch(() => {})
        return false
      })
    },
    saveProject(item) {
      const index = this.items.findIndex(entry => entry.id === item.id)
      if (index < 0) this.items.unshift(item)
      else this.items[index] = item
      return storeProject(item).catch(() => { this.saves = false })
    },
    duplicateProject(item) {
      this.saveProject(copyProject(item))
    },
    async deleteProject(id) {
      try {
        await forgetProject(id)
        this.items = this.items.filter(item => item.id !== id)
        return true
      } catch {
        this.saves = false
        return false
      }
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
      // Designs and undo steps point to pictures by id, so a picture only leaves the tray for now.
      if (this.items.find(item => item.id === id)?.kind === 'image') return this.change(id, { hidden: true })
      this.items = this.items.filter(item => item.id !== id)
      deleteItem(id).catch(() => {})
    },
    restore(item) {
      if (this.items.some(entry => entry.id === item.id)) return this.change(item.id, { hidden: false })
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
