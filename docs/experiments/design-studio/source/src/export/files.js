export const slug = name => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'design'

export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob)
  const link = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export const textBlob = (text, type = 'text/plain') => new Blob([text], { type: `${type};charset=utf-8` })
/** Give the page a moment to update between heavy steps. */
export const breathe = () => new Promise(resolve => { setTimeout(resolve) })

export function readableSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
}

/** Pack files into a ZIP. Pictures and videos are already compressed, so they are stored as they are. */
export async function zipFiles(entries) {
  const { Zip, ZipDeflate, ZipPassThrough } = await import('fflate')
  const chunks = []
  let failure
  const zip = new Zip((error, chunk) => {
    if (error) failure = error
    else chunks.push(chunk)
  })
  for (const { path, blob } of entries) {
    const file = /\.(svg|css|json|js|txt|html)$/.test(path) ? new ZipDeflate(path, { level: 6 }) : new ZipPassThrough(path)
    zip.add(file)
    file.push(new Uint8Array(await blob.arrayBuffer()), true)
    await breathe()
  }
  zip.end()
  if (failure) throw failure
  return new Blob(chunks, { type: 'application/zip' })
}
