import { createCanvas } from '../engine/compositor.js'
import { breathe } from './files.js'
import { loadFonts } from './raster.js'

export const motionFormats = {
  mp4: { name: 'MP4', rates: [30, 60], codecs: ['avc', 'hevc'] },
  webm: { name: 'WebM', rates: [30, 60], codecs: ['vp9', 'av1', 'vp8'] },
  // GIF timing works in hundredths of a second, and browsers slow down anything faster than 50.
  gif: { name: 'GIF', rates: [20, 25, 50] },
}
export const motionSizes = [['720', '720p', 1280], ['1080', '1080p', 1920], ['1440', '1440p', 2560], ['2160', '4K', 3840]]
export const gifSizes = [['360', '360 px', 360], ['480', '480 px', 480], ['720', '720 px', 720], ['960', '960 px', 960]]

const even = value => Math.max(2, Math.round(value / 2) * 2)
export function motionSize(subject, format, longest) {
  const k = longest / Math.max(subject.width, subject.height)
  const round = format === 'gif' ? Math.round : even
  return { width: round(subject.width * k), height: round(subject.height * k) }
}

/** Which codec can write this video here, or null if none can. */
export async function findCodec(format, { width, height, fps }) {
  if (format === 'gif') return 'gif'
  if (typeof VideoEncoder === 'undefined') return null
  const { getFirstEncodableVideoCodec, Quality } = await import('mediabunny')
  return getFirstEncodableVideoCodec(motionFormats[format].codecs, { width, height, frameRate: fps, quality: new Quality('high') }).catch(() => null)
}

/**
 * Draw one full loop and save it. Every style repeats after phase 1, so the frame after the last
 * one is the first one again and the loop has no seam.
 */
export async function renderMotion(subject, { format, width, height, fps, seconds, onProgress = () => {}, signal }) {
  await loadFonts(subject.design)
  const frames = Math.max(2, Math.round(fps * seconds))
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: format === 'gif' })
  const drawFrame = i => {
    signal?.throwIfAborted()
    // Video has no transparency here, so clear areas become white.
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(subject.draw({ width, height, phase: i / frames }), 0, 0, width, height)
  }
  return format === 'gif'
    ? renderGif({ ctx, width, height, frames, fps, drawFrame, onProgress })
    : renderVideo({ canvas, format, width, height, frames, fps, drawFrame, onProgress })
}

async function renderVideo({ canvas, format, width, height, frames, fps, drawFrame, onProgress }) {
  const { BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, WebMOutputFormat } = await import('mediabunny')
  const codec = await findCodec(format, { width, height, fps })
  if (!codec) throw new Error(`This browser can’t make ${motionFormats[format].name} files at this size. Try a smaller size or GIF.`)
  const output = new Output({ format: format === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target: new BufferTarget() })
  const source = new CanvasSource(canvas, { codec, quality: new Quality('high') })
  output.addVideoTrack(source, { frameRate: fps })
  try {
    await output.start()
    for (let i = 0; i < frames; i++) {
      drawFrame(i)
      await source.add(i / fps, 1 / fps)
      onProgress((i + 1) / frames)
      await breathe()
    }
    await output.finalize()
  } catch (error) {
    await output.cancel().catch(() => {})
    throw error
  }
  return new Blob([output.target.buffer], { type: format === 'mp4' ? 'video/mp4' : 'video/webm' })
}

const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v / 16 - 0.47) * 14)

async function renderGif({ ctx, width, height, frames, fps, drawFrame, onProgress }) {
  const { GIFEncoder, applyPalette, quantize } = await import('gifenc')
  const gif = GIFEncoder()
  for (let i = 0; i < frames; i++) {
    drawFrame(i)
    const { data } = ctx.getImageData(0, 0, width, height)
    const palette = quantize(data, 256, { format: 'rgb565' })
    // A fixed dot pattern hides the bands that 256 colors leave in smooth gradients, without flicker.
    for (let y = 0, at = 0; y < height; y++) {
      for (let x = 0; x < width; x++, at += 4) {
        const shift = bayer[(y & 3) * 4 + (x & 3)]
        data[at] += shift
        data[at + 1] += shift
        data[at + 2] += shift
      }
    }
    gif.writeFrame(applyPalette(data, palette, 'rgb565'), width, height, { palette, delay: 1000 / fps, repeat: 0 })
    onProgress((i + 1) / frames)
    await breathe()
  }
  gif.finish()
  return new Blob([gif.bytes()], { type: 'image/gif' })
}
