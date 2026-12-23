import { defineStore } from 'pinia'

let toastCount = 0

export const useUi = defineStore('ui', {
  state: () => ({
    // Phones show one sheet at a time, and medium screens show one side panel at a time.
    compact: false,
    narrow: false,
    panels: { tray: false, inspector: true, dock: true },
    tab: { mosaic: 'mosaic', gallery: 'generate', wallpaper: 'layers', canvas: 'layers' },
    dockGroup: 'all',
    // Measured by the dock, so the artwork can stay clear of it.
    dockHeight: 176,
    compare: { on: false, at: 0.5, step: 0 },
    snapping: true,
    showLight: true,
    showNodes: true,
    safeZone: 'none',
    tool: 'move',
    guides: [],
    zoom: 1,
    exporting: null,
    tileOpen: null,
    wallpaperOpen: null,
    wallpaperFilter: 'all',
    choosingTiles: false,
    drag: null,
    toasts: [],
  }),
  actions: {
    toggle(panel) {
      const open = !this.panels[panel]
      if (open && this.narrow && panel !== 'dock') this.panels.tray = this.panels.inspector = false
      this.panels[panel] = open
    },
    /** `action` adds a button, such as { label: 'Undo', run }. */
    toast(message, tone = 'good', action = null) {
      const id = ++toastCount
      this.toasts = [...this.toasts.slice(-2), { id, message, tone, action }]
      setTimeout(() => this.dismiss(id), tone === 'bad' || action ? 6500 : 3200)
    },
    dismiss(id) {
      this.toasts = this.toasts.filter(toast => toast.id !== id)
    },
    openExport(options = {}) {
      this.exporting = { tab: 'image', ...options }
    },
  },
})
