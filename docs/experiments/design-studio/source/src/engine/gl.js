import { hexToOklab, paletteRamp, parseHex, sortByLightness } from './color.js'
import { hashSeed } from './random.js'
import { epilogue, prelude, vertexShader } from './styles/common.js'
import { glows, styleById } from './styles/index.js'

/** A one-color picture to practice on */
const speck = () => Object.assign(document.createElement('canvas'), { width: 8, height: 8 })

const finishingShader = `#version 300 es
precision highp float;
uniform sampler2D uBackdrop;
uniform vec2 uFull, uOffset;
uniform float uTileHeight;
uniform vec4 uFinish; // hue in radians, saturation, contrast, warmth
out vec4 outColor;
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 fromLinear(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 frag = vec2(gl_FragCoord.x, uTileHeight - gl_FragCoord.y) + uOffset;
  vec4 s = texture(uBackdrop, frag / uFull);
  vec3 rgb = toLinear(clamp(s.rgb / max(s.a, 1e-4), 0.0, 1.0));
  vec3 lms = pow(max(mat3(0.4122214708, 0.2119034982, 0.0883024619, 0.5363325363, 0.6806995451, 0.2817188376, 0.0514459929, 0.1073969566, 0.6299787005) * rgb, 0.0), vec3(1.0 / 3.0));
  vec3 lab = mat3(0.2104542553, 1.9779984951, 0.0259040371, 0.793617785, -2.428592205, 0.7827717662, -0.0040720468, 0.4505937099, -0.808675766) * lms;
  float c = cos(uFinish.x), k = sin(uFinish.x);
  lab.yz = mat2(c, k, -k, c) * lab.yz * uFinish.y;
  lab.x = clamp((lab.x - 0.6) * uFinish.z + 0.6, 0.0, 1.0);
  lab.yz += uFinish.w * vec2(0.022, 0.055) * smoothstep(0.0, 0.5, lab.x);
  lms = mat3(1.0, 1.0, 1.0, 0.3963377774, -0.1055613458, -0.0894841775, 0.2158037573, -0.0638541728, -1.291485548) * lab;
  lms = lms * lms * lms;
  rgb = mat3(4.0767416621, -1.2684380046, -0.0041960863, -3.3077115913, 2.6097574011, -0.7034186147, 0.2309699292, -0.3413193965, 1.707614701) * lms;
  outColor = vec4(fromLinear(rgb) * s.a, s.a);
}`

const tones = { auto: 1, light: 2, dark: 3 }

export const neutralFinishing = { hue: 0, saturation: 0, contrast: 0, temperature: 0 }
export const isNeutral = finishing => !finishing || Object.values(finishing).every(value => !value)

/** Five palette colors from dark to light, plus the most vivid one as an accent. */
export function shaderPalette(palette) {
  const sorted = sortByLightness(palette)
  const five = sorted.length === 5 ? sorted.map(parseHex) : paletteRamp(palette, 5)
  const vividness = hex => {
    const [l, a, b] = hexToOklab(hex)
    return Math.hypot(a, b) * (1 - Math.abs(l - 0.66))
  }
  const vivid = [...palette].sort((a, b) => vividness(b) - vividness(a))[0]
  return [...five, parseHex(vivid)]
}

export class StyleRenderer {
  piece = 2048
  // Holds the small copy of the picture under a layer while things are moving
  shrunk = document.createElement('canvas')

  constructor() {
    this.canvas = document.createElement('canvas')
    this.canvas.width = this.canvas.height = 8
    this.canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault()
      this.available = false
      this.onLost?.()
    })
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.setUp()
      this.onRestored?.()
    })
    this.gl = this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false })
    this.available = Boolean(this.gl)
    if (this.gl) this.setUp()
  }

  setUp() {
    const { gl } = this
    this.programs = new Map()
    // Styles that have been drawn, so the graphics card has them ready
    this.warm = new Set()
    this.patient = gl.getExtension('KHR_parallel_shader_compile')
    this.ramps = new Map()
    this.available = true
    this.limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), ...gl.getParameter(gl.MAX_VIEWPORT_DIMS))
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    this.backdropTexture = gl.createTexture()
    this.sent = null
  }

  /** Hand a style to the graphics driver without waiting for it. */
  link(id) {
    const started = this.programs.get(id)
    if (started) return started
    const { gl } = this
    const compile = (type, source) => {
      const shader = gl.createShader(type)
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      return shader
    }
    const source = id === 'finishing' ? finishingShader : prelude + (glows(styleById.get(id)) ? '#define GLOWS\n' : '') + styleById.get(id).glsl + epilogue
    const program = gl.createProgram()
    const vertex = compile(gl.VERTEX_SHADER, vertexShader)
    const fragment = compile(gl.FRAGMENT_SHADER, source)
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.bindAttribLocation(program, 0, 'aPosition')
    gl.linkProgram(program)
    const entry = { program, fragment, uniforms: null }
    this.programs.set(id, entry)
    return entry
  }

  program(id) {
    const entry = this.link(id)
    if (entry.uniforms) return entry
    const { gl } = this
    const { program, fragment } = entry
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      this.programs.delete(id)
      throw new Error(`The ${id} style could not start: ${gl.getShaderInfoLog(fragment) || gl.getProgramInfoLog(program)}`)
    }
    const uniforms = {}
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const { name } = gl.getActiveUniform(program, i)
      uniforms[name.replace('[0]', '')] = gl.getUniformLocation(program, name)
    }
    entry.uniforms = uniforms
    return entry
  }

  /** Draw a style once at a tiny size, because the first time is slow. Returns false while the driver is still working on it. */
  prepare(id) {
    if (this.warm.has(id) || !this.available || this.gl.isContextLost()) return true
    const { program } = this.link(id)
    if (this.patient && !this.gl.getProgramParameter(program, this.patient.COMPLETION_STATUS_KHR)) return false
    const style = styleById.get(id)
    this.render(null, {
      style: id, params: { scale: 1, intensity: 1, detail: 0.5, angle: 0, soft: 0.5 }, palette: ['#000000', '#444444', '#888888', '#cccccc', '#ffffff'], seed: id,
      light: { x: 0.5, y: 0.5, intensity: 1 }, nodes: [{ x: 0.5, y: 0.5, index: 0 }], width: 8, height: 8, tone: 'auto',
      backdrop: style.base && !style.backdrop ? null : { canvas: speck(), matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1] },
    })
    this.gl.flush()
    return true
  }

  rampTexture(palette) {
    const key = palette.join()
    if (this.ramps.has(key)) return this.ramps.get(key)
    const { gl } = this
    if (this.ramps.size > 40) {
      const [oldest, texture] = this.ramps.entries().next().value
      gl.deleteTexture(texture)
      this.ramps.delete(oldest)
    }
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    const pixels = new Uint8Array(paletteRamp(palette, 256).flatMap(rgb => [...rgb.map(c => Math.round(c * 255)), 255]))
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    for (const [name, value] of [['MIN_FILTER', 'LINEAR'], ['MAG_FILTER', 'LINEAR'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']]) {
      gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${name}`], gl[value])
    }
    this.ramps.set(key, texture)
    return texture
  }

  uploadBackdrop(canvas, mipmaps, share = 1) {
    const { gl } = this
    this.sent = null
    let source = canvas
    const scale = Math.min(share, this.limit / Math.max(canvas.width, canvas.height))
    if (scale < 1) {
      // An export can be huge, so its copy isn't kept.
      source = share < 1 ? this.shrunk : document.createElement('canvas')
      source.width = Math.max(1, Math.floor(canvas.width * scale))
      source.height = Math.max(1, Math.floor(canvas.height * scale))
      const ctx = source.getContext('2d')
      if (share < 1) ctx.imageSmoothingQuality = 'medium'
      ctx.drawImage(canvas, 0, 0, source.width, source.height)
    }
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.backdropTexture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
    if (mipmaps) gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }

  /** Draw in pieces so a large export never asks the graphics card for one huge frame. `rows` limits it to part of the picture. */
  drawPieces(ctx, uniforms, width, height, [from, to] = [0, height]) {
    const { gl, canvas } = this
    const step = Math.min(this.piece, this.limit)
    const w = Math.min(width, step)
    const h = Math.min(to - from, step)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    gl.viewport(0, 0, w, h)
    gl.uniform2f(uniforms.uFull, width, height)
    gl.uniform1f(uniforms.uTileHeight, h)
    for (let y = from; y < to; y += h) {
      for (let x = 0; x < width; x += w) {
        gl.uniform2f(uniforms.uOffset, x, y)
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        // Rows past the end belong to the next part. Drawing them twice would make see-through colors too strong.
        const rows = Math.min(h, to - y)
        ctx?.drawImage(canvas, 0, 0, w, rows, x, y, w, rows)
      }
    }
  }

  render(ctx, { style, params, palette, seed, light, nodes = [], width, height, phase = 0, pointer = [0, 0], backdrop, tone, rows }) {
    if (!this.available || this.gl.isContextLost()) return false
    const { gl } = this
    const { program, uniforms: u } = this.program(style)
    gl.useProgram(program)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.rampTexture(palette))
    gl.uniform1i(u.uRamp, 0)
    gl.uniform1i(u.uBackdrop, 1)
    if (backdrop && u.uBackdrop) {
      // The picture below is the same for every part of a layer, so it's only sent once.
      if (!backdrop.part || this.sent !== backdrop.part) this.uploadBackdrop(backdrop.canvas, true, backdrop.share)
      this.sent = backdrop.part
      gl.uniformMatrix3fv(u.uBackdropMatrix, false, backdrop.matrix)
    }
    gl.uniform1f(u.uHasBackdrop, backdrop ? 1 : 0)
    gl.uniform3fv(u.uPal, shaderPalette(palette).flat())
    gl.uniform1ui(u.uSeed, hashSeed(String(seed)))
    gl.uniform1f(u.uPhase, phase)
    gl.uniform3f(u.uLight, light.x, light.y, light.on === false ? 0 : light.intensity)
    gl.uniform2f(u.uPointer, ...pointer)
    gl.uniform1f(u.uScale, params.scale)
    gl.uniform1f(u.uIntensity, params.intensity)
    gl.uniform1f(u.uDetail, params.detail)
    gl.uniform1f(u.uAngle, (params.angle * Math.PI) / 180)
    gl.uniform1f(u.uSoft, params.soft)
    gl.uniform1f(u.uTone, tones[tone] ?? 0)
    if (u.uNodes) {
      const list = nodes.slice(0, 8)
      gl.uniform1i(u.uNodeCount, list.length)
      gl.uniform4fv(u.uNodes, list.flatMap(node => [node.x, node.y, 0, 0]))
      gl.uniform3fv(u.uNodeColors, list.flatMap(node => parseHex(node.color) ?? parseHex(palette[node.index % palette.length])))
    }
    this.drawPieces(ctx, u, width, height, rows)
    this.warm.add(style)
    return true
  }

  /** Hue, saturation, contrast, and temperature over a finished picture. */
  finish(source, target, { hue, saturation, contrast, temperature }) {
    if (!this.available || this.gl.isContextLost()) return false
    const { gl } = this
    const { program, uniforms: u } = this.program('finishing')
    gl.useProgram(program)
    this.uploadBackdrop(source, false)
    gl.uniform1i(u.uBackdrop, 1)
    gl.uniform4f(u.uFinish, (hue * Math.PI) / 180, 1 + saturation / 100, 1 + contrast / 125, temperature / 100)
    this.drawPieces(target, u, source.width, source.height)
    return true
  }
}
