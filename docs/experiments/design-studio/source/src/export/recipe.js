import { blendModes, imageIds, layerLabel, readDesign } from '../engine/design.js'
import { styleById } from '../engine/styles/index.js'
import { newId } from '../engine/random.js'
import { useAssets } from '../stores/assets.js'
import { useStudio } from '../stores/studio.js'

const LARGEST_FILE = 80 * 1024 * 1024
const blendNames = Object.fromEntries(blendModes)
const toDataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result)
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})

function stylesIn(design) {
  const names = new Set()
  const visit = source => {
    if (source.type === 'style') names.add(styleById.get(source.style).name)
    if (source.type === 'design') source.design.layers.forEach(visit)
    if (source.type === 'mix') [source.mix.a, source.mix.b].forEach(visit)
  }
  design.layers.forEach(visit)
  return [...names]
}
function promptsIn(design) {
  const prompts = new Set(design.prompt ? [design.prompt] : [])
  const visit = source => {
    if (source.type === 'design') promptsIn(source.design).forEach(prompt => prompts.add(prompt))
    if (source.type === 'mix') [source.mix.a, source.mix.b].forEach(visit)
  }
  design.layers.forEach(visit)
  return [...prompts]
}

/** The top of the file is for people to read. `design` is what the studio opens again. */
export async function recipeFor(design, assets = useAssets()) {
  const images = {}
  for (const id of imageIds(design)) {
    const item = assets.items.find(entry => entry.id === id)
    if (item?.blob) images[id] = { name: item.name, data: await toDataUrl(item.blob) }
  }
  return {
    format: 'design-studio-recipe',
    version: 1,
    name: design.name,
    created: new Date().toISOString(),
    seed: design.seed,
    prompts: promptsIn(design),
    styles: stylesIn(design),
    palette: design.palette,
    layers: design.layers.map((layer, i) => ({
      order: i + 1, name: layerLabel(layer), type: layer.type, opacity: layer.opacity, blendMode: blendNames[layer.blend], mask: layer.mask, visible: layer.visible,
    })),
    design,
    images,
  }
}

async function recipeText(file) {
  if (file.size > LARGEST_FILE) throw new Error('That file is too large to be a recipe.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return new TextDecoder().decode(bytes)
  const { unzipSync } = await import('fflate')
  const found = unzipSync(bytes, { filter: entry => /(^|\/)Project_Recipe\/[^/]+\.json$/.test(entry.name) && entry.originalSize < LARGEST_FILE })
  const [recipe] = Object.values(found)
  if (!recipe) throw new Error('That folder has no Project_Recipe file inside. Choose a Style Pack made here.')
  return new TextDecoder().decode(recipe)
}

export async function readRecipe(file) {
  const text = await recipeText(file)
  let recipe
  try {
    recipe = JSON.parse(text)
  } catch {
    throw new Error('That file isn’t a Design Studio recipe.')
  }
  const design = readDesign(recipe?.design ?? recipe)
  if (!design) throw new Error('That file isn’t a Design Studio recipe, or it comes from a newer version.')
  return { design, images: recipe.images && typeof recipe.images === 'object' ? recipe.images : {} }
}

/** Open a recipe or a whole Style Pack folder in the mode it came from. */
export async function importRecipe(file) {
  const assets = useAssets()
  const studio = useStudio()
  const { design, images } = await readRecipe(file)
  const renamed = new Map()
  for (const id of imageIds(design)) {
    if (assets.items.some(item => item.id === id)) continue
    const { data, name } = images[id] ?? {}
    if (typeof data !== 'string' || !/^data:image\/(png|jpeg|webp|gif|avif|bmp);base64,/.test(data)) continue
    const item = await assets.addImage(await (await fetch(data)).blob(), typeof name === 'string' ? name.slice(0, 60) : 'Image', newId('image')).catch(() => null)
    if (item) renamed.set(id, item.id)
  }
  if (renamed.size) {
    const visit = source => {
      if (source.type === 'image') source.assetId = renamed.get(source.assetId) ?? source.assetId
      if (source.type === 'design') source.design.layers.forEach(visit)
      if (source.type === 'mix') [source.mix.a, source.mix.b].forEach(visit)
    }
    design.layers.forEach(visit)
  }
  const mode = design.kind === 'mosaic' && design.layers.some(layer => layer.type === 'mosaic') ? 'mosaic' : design.kind === 'wallpaper' ? 'wallpaper' : 'canvas'
  studio.openDesign(design, mode, 'Open recipe')
  studio.revision++
}
