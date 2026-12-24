import { useAssets } from './stores/assets.js'
import { useStudio } from './stores/studio.js'
import { useUi } from './stores/ui.js'

/** Pictures become tray images. Recipe files and Style Pack folders open as designs. */
export async function openFiles(files, { place = false, at } = {}) {
  const assets = useAssets()
  const studio = useStudio()
  const ui = useUi()
  for (const file of files) {
    if (/\.(json|zip)$/i.test(file.name)) {
      try {
        const { importRecipe } = await import('./export/recipe.js')
        await importRecipe(file)
        ui.toast('Recipe opened. Undo brings back what you had.')
      } catch (error) {
        ui.toast(error.message, 'bad')
      }
      continue
    }
    try {
      const image = await assets.addImage(file, (file.name || 'Pasted image').replace(/\.[^.]+$/, '').slice(0, 60))
      studio.revision++
      if (place) studio.place(image, at)
    } catch {
      ui.toast(`${file.name || 'That file'} isn’t an image this browser can open. Try a PNG, JPG, or WebP.`, 'bad')
    }
  }
}

/** Ask for a picture and place it. A long drag can outlast the browser's permission to open its picker, so a button asks again. */
export function pickImage(at) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', hidden: true })
  input.addEventListener('change', () => { openFiles([...input.files], { place: true, at }); input.remove() })
  input.addEventListener('cancel', () => input.remove())
  document.body.append(input)
  if (navigator.userActivation && !navigator.userActivation.isActive) useUi().toast('Choose a picture for that spot', 'good', { label: 'Choose', run: () => input.click() })
  else input.click()
}
