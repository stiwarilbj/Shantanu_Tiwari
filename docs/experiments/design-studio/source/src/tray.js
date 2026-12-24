import { computed } from 'vue'
import { useAssets } from './stores/assets.js'
import { useStudio } from './stores/studio.js'

/** Everything in the asset tray, grouped, in the shape that dragging and exporting both use. */
export function useTray() {
  const assets = useAssets()
  const studio = useStudio()
  return computed(() => [
    {
      id: 'tiles', title: 'Tiles', empty: 'Lock a mosaic tile and it appears here.',
      items: [
        ...studio.lockedTiles.map(({ key, tile }) => ({ id: `lock:${key}`, kind: 'tile', name: `Locked tile ${key.split(',').map(n => Number(n) + 1).join('-')}`, tile, lock: key })),
        ...assets.ofKind('tile'),
      ],
    },
    {
      id: 'wallpapers', title: 'Favorite wallpapers', empty: 'Favorite a wallpaper to keep it close.',
      items: assets.wallpapers.filter(item => item.favorite).map(item => ({ id: item.id, kind: 'wallpaper', name: item.design.name, design: item.design })),
    },
    { id: 'canvases', title: 'Saved designs', empty: 'Save the open design to reuse it later.', items: assets.ofKind('canvas') },
    {
      id: 'projects', title: 'Projects', empty: 'Your other projects show up here, ready to add as a layer.',
      items: assets.projects.filter(item => item.id !== studio.design?.id).map(item => ({ id: item.id, kind: 'project', name: item.design.name, design: item.design })),
    },
    { id: 'patches', title: 'Patches', empty: 'Drop a layer here, or use Cut patch in the Layers panel.', items: assets.ofKind('patch') },
    { id: 'palettes', title: 'Palettes', empty: 'Save a palette from the color panel.', items: assets.ofKind('palette') },
    { id: 'images', title: 'Images', empty: 'Add a picture to use as a layer.', items: assets.ofKind('image') },
  ])
}
