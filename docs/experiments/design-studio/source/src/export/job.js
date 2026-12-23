import { reactive } from 'vue'
import { saveBlob } from './files.js'
import { useUi } from '../stores/ui.js'

/** One export at a time, with progress, a cancel button, and a message when it ends. */
export function useJob() {
  const ui = useUi()
  const job = reactive({ running: false, progress: null })
  let controller
  async function run(work, done) {
    if (job.running) return
    controller = new AbortController()
    Object.assign(job, { running: true, progress: 0 })
    // Let the button change before heavy drawing starts.
    await new Promise(resolve => { requestAnimationFrame(() => setTimeout(resolve)) })
    try {
      const file = await work({ signal: controller.signal, onProgress: value => { job.progress = value } })
      if (file?.blob) saveBlob(file.blob, file.name)
      ui.toast(done ?? `${file.name} downloaded`)
    } catch (error) {
      if (error.name === 'AbortError') ui.toast('Export canceled')
      else ui.toast(error.message, 'bad')
    }
    Object.assign(job, { running: false, progress: null })
  }
  return { job, run, cancel: () => controller?.abort() }
}
