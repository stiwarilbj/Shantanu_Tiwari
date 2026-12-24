// Shared shader code. Styles receive `uv` (0 to 1, top left origin) and `p` (centered, the short side is 1 long)
// and return a color with straight alpha. All motion comes from uPhase, which runs 0 to 1 once per loop.
export const vertexShader = `#version 300 es
in vec2 aPosition;
void main() { gl_Position = vec4(aPosition, 0.0, 1.0); }`

export const prelude = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec2 uFull;
uniform vec2 uOffset;
uniform float uTileHeight;
uniform float uPhase;
uniform uint uSeed;
uniform vec3 uPal[6];
uniform sampler2D uRamp;
uniform vec3 uLight;
uniform vec2 uPointer;
uniform float uScale;
uniform float uIntensity;
uniform float uDetail;
uniform float uAngle;
uniform float uSoft;
uniform vec4 uNodes[8];
uniform vec3 uNodeColors[8];
uniform int uNodeCount;
uniform sampler2D uBackdrop;
uniform mat3 uBackdropMatrix;
uniform float uHasBackdrop;
uniform float uTone; // 0 draws the style as is, 1 reads the artwork below, 2 expects light artwork, 3 expects dark
out vec4 outColor;

const float TAU = 6.28318530718;
const int LOOP_CELLS = 3;
#define VIVID uPal[5]

float px() { return 1.0 / min(uFull.x, uFull.y); }
vec2 halfSize() { return 0.5 * uFull * px(); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
float sat(float x) { return clamp(x, 0.0, 1.0); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 ramp(float t) { return texture(uRamp, vec2(clamp(t, 0.0, 1.0) * 0.996 + 0.002, 0.5)).rgb; }
vec3 pal(int i) { return uPal[((i % 5) + 5) % 5]; }

// Integer hashing keeps results the same on every graphics card.
uvec3 pcg3(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 hash3(ivec3 v) { return vec3(pcg3(uvec3(v) + uvec3(uSeed, uSeed >> 7, uSeed >> 13)) >> 8u) / 16777216.0; }
vec3 hashCell(vec2 cell, int k) { return hash3(ivec3(ivec2(floor(cell + 0.5)), k)); }
vec3 hashItem(int i, int k) { return hash3(ivec3(i, k, 91)); }

// Gradient noise whose third axis repeats once per loop, so animation closes without a seam.
float gradientAt(ivec3 cell, vec3 offset, int k) {
  cell.z = ((cell.z % LOOP_CELLS) + LOOP_CELLS) % LOOP_CELLS + k * 17;
  return dot(hash3(cell) * 2.0 - 1.0, offset);
}
float noise(vec2 q, int k) {
  vec3 p = vec3(q, uPhase * float(LOOP_CELLS));
  vec3 f = fract(p);
  ivec3 i = ivec3(floor(p));
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec4 low = vec4(
    gradientAt(i, f, k), gradientAt(i + ivec3(1, 0, 0), f - vec3(1, 0, 0), k),
    gradientAt(i + ivec3(0, 1, 0), f - vec3(0, 1, 0), k), gradientAt(i + ivec3(1, 1, 0), f - vec3(1, 1, 0), k));
  vec4 high = vec4(
    gradientAt(i + ivec3(0, 0, 1), f - vec3(0, 0, 1), k), gradientAt(i + ivec3(1, 0, 1), f - vec3(1, 0, 1), k),
    gradientAt(i + ivec3(0, 1, 1), f - vec3(0, 1, 1), k), gradientAt(i + ivec3(1, 1, 1), f - vec3(1, 1, 1), k));
  vec4 z = mix(low, high, u.z);
  return mix(mix(z.x, z.y, u.x), mix(z.z, z.w, u.x), u.y) * 1.25;
}
float fbm(vec2 q, int octaves, int k) {
  float sum = 0.0, amplitude = 0.5;
  float gain = mix(0.36, 0.58, uDetail);
  for (int i = 0; i < octaves; i++) {
    sum += amplitude * noise(q, k + i);
    q = rot(0.6) * q * 2.03 + 11.7;
    amplitude *= gain;
  }
  return sum;
}
int octaves(int low, int high) { return low + int(float(high - low) * uDetail + 0.5); }

vec2 lightPoint() { return (uLight.xy - 0.5) * 2.0 * halfSize() + uPointer * 0.05; }
vec3 lightFrom(vec2 p) { return normalize(vec3(lightPoint() - p, 0.55)); }
float shine(vec3 normal, vec2 p, float power) {
  vec3 h = normalize(lightFrom(p) + vec3(0, 0, 1));
  return pow(max(dot(normal, h), 0.0), power) * uLight.z;
}
float aa(float d) { return smoothstep(px() * 0.75, -px() * 0.75, d); }
float sdBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
vec3 spectrum(float t) { return 0.5 + 0.5 * cos(TAU * (t + vec3(0.0, 0.33, 0.67))); }

// Layer one straight-alpha color over another.
vec4 over(vec4 top, vec4 under) {
  float a = top.a + under.a * (1.0 - top.a);
  return vec4((top.rgb * top.a + under.rgb * under.a * (1.0 - top.a)) / max(a, 1e-4), a);
}

// What is already on the canvas under this layer. Alpha is 0 when the layer is drawn by itself.
vec4 backdrop(vec2 uv, float lod) {
  if (uHasBackdrop < 0.5) return vec4(0);
  vec2 at = (uBackdropMatrix * vec3(uv, 1.0)).xy;
  vec4 c = textureLod(uBackdrop, clamp(at, 0.001, 0.999), lod);
  return vec4(c.rgb / max(c.a, 1e-4), c.a);
}
vec4 backdropBlur(vec2 uv, float radius) {
  if (uHasBackdrop < 0.5) return vec4(0);
  float texels = radius * float(min(textureSize(uBackdrop, 0).x, textureSize(uBackdrop, 0).y));
  float lod = max(0.0, log2(max(texels, 1.0)) - 1.6);
  vec4 sum = vec4(0);
  vec2 unit = radius * min(uFull.x, uFull.y) / uFull;
  for (int i = 0; i < 20; i++) {
    float a = float(i) * 2.399963, r = sqrt((float(i) + 0.5) / 20.0);
    vec4 c = backdrop(uv + unit * r * vec2(cos(a), sin(a)), lod);
    sum += vec4(c.rgb * c.a, c.a);
  }
  sum /= 20.0;
  return vec4(sum.rgb / max(sum.a, 1e-4), sum.a);
}
// How light the artwork under a see-through layer is. Light needs ink to show up, and dark needs glow.
float paper(vec4 under) {
  if (uTone < 0.5 || uTone > 2.5) return 0.0;
  if (uTone > 1.5) return 1.0;
  return mix(1.0, smoothstep(0.44, 0.54, luma(under.rgb)), under.a);
}
vec3 deepen(vec3 c, float most) { return c * min(1.0, most / max(luma(c), 1e-3)); }
vec3 inkColor() { return deepen(pal(0), 0.26); }
// Turn a glow into ink where the artwork below is light. Colored parts keep their hue and white parts take the palette's.
vec4 inked(vec4 c, float light) {
  float white = min(c.r, min(c.g, c.b));
  vec3 ink = deepen(mix(c.rgb, inkColor(), smoothstep(0.3, 0.8, white)), 0.32);
  return vec4(mix(c.rgb, ink, light), 1.0 - pow(1.0 - c.a, mix(1.7, 2.4, light)));
}
vec2 toUv(vec2 offset) { return offset * min(uFull.x, uFull.y) / uFull; }

// Glass keeps the refracted backdrop where there is one, and only its tint and shine where there is not.
vec4 glass(vec4 back, vec3 tint, float amount, vec3 glow) {
  // Give glass a visible tint even over plain white paper.
  float blank = smoothstep(0.92, 1.0, min(back.r, min(back.g, back.b))) * back.a;
  if (uTone < 0.5) tint = mix(tint, pal(0), 0.62 * blank);
  float light = paper(back);
  if (light > 0.0) {
    // White shine disappears on light artwork, so the shine becomes a deep edge and the tint gets stronger.
    float white = smoothstep(0.55, 0.95, min(tint.r, min(tint.g, tint.b)));
    // Mid tones leave less room to darken, so aim further below them and cover a little more.
    float ground = mix(1.0, luma(back.rgb), back.a);
    float mid = smoothstep(0.85, 0.55, ground);
    tint = mix(tint, deepen(mix(tint, pal(2), white), min(0.5, ground - mix(0.3, 0.42, mid))), light);
    amount = mix(amount, min(0.78, 0.2 + amount * 1.4 + 0.2 * mid), light);
    float edge = sat(max(glow.r, max(glow.g, glow.b)) * 1.1);
    vec3 body = back.rgb * back.a * (1.0 - amount) + tint * amount;
    float cover = back.a * (1.0 - amount) + amount;
    vec4 pane = over(vec4(inkColor(), edge), vec4(body / max(cover, 1e-4), cover));
    if (light > 0.999) return pane;
    vec3 lit = body + glow;
    float shown = cover + edge * (1.0 - cover);
    return mix(vec4(clamp(lit / max(shown, 1e-4), 0.0, 1.0), shown), pane, light);
  }
  vec3 c = back.rgb * back.a * (1.0 - amount) + tint * amount;
  float a = back.a * (1.0 - amount) + amount;
  float g = sat(max(glow.r, max(glow.g, glow.b)));
  a = a + g * (1.0 - a);
  c += glow;
  return vec4(clamp(c / max(a, 1e-4), 0.0, 1.0), a);
}
`

export const epilogue = `
void main() {
  vec2 frag = vec2(gl_FragCoord.x, uTileHeight - gl_FragCoord.y) + uOffset;
  vec2 uv = frag / uFull;
  vec2 p = (frag - 0.5 * uFull) * px();
  vec4 c = style(uv, p);
  c = clamp(c, 0.0, 1.0);
#ifdef GLOWS
  // Judge a wide area, so a busy pattern below doesn't flip the layer between glow and ink spot by spot.
  if (uTone > 0.5) c = inked(c, paper(backdropBlur(uv, 0.09)));
#endif
  // A half-step of noise hides banding in slow gradients.
  float dither = (float(pcg3(uvec3(uvec2(frag), 7u)).x >> 8u) / 16777216.0 - 0.5) / 255.0;
  c.rgb = clamp(c.rgb + dither, 0.0, 1.0);
  outColor = vec4(c.rgb * c.a, c.a);
}`
