export const surfaceStyles = [
  {
    id: 'iridescent-sheen', name: 'Iridescent Sheen',
    words: ['iridescent', 'opal', 'oilslick', 'beetle', 'butterfly', 'shimmer'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 q = rot(uAngle) * p * 1.35 / uScale;
  vec2 w = vec2(noise(q, 1), noise(q + 6.0, 2));
  float e = 0.01;
  int o = octaves(1, 3);
  float h = fbm(q + 1.1 * w, o, 3);
  vec2 g = vec2(fbm(q + 1.1 * w + vec2(e, 0), o, 3) - h, fbm(q + 1.1 * w + vec2(0, e), o, 3) - h) / e;
  vec3 n = normalize(vec3(-g * 0.75, 1.0));
  float view = 1.0 - n.z;
  float film = 1.5 * h + 0.9 * view + 0.30 * dot(n.xy, normalize(lightPoint() - p + 1e-4)) + 0.22 * q.x;
  vec3 c = mix(spectrum(film), ramp(0.35 + 0.6 * sat(0.5 + h)), 0.34);
  c = mix(c, vec3(luma(c)), 0.12) * (0.62 + 0.55 * n.z);
  c += 0.75 * shine(n, p, 38.0);
  float a = sat((0.55 + 0.9 * view + 0.25 * shine(n, p, 8.0)) * uIntensity);
  return vec4(c, a);
}`,
  },
  {
    id: 'clay-morphism', name: 'Clay Morphism',
    words: ['clay', 'puffy', 'cute', 'toy', 'friendly', 'kids', 'playful'],
    glsl: `
float clayShape(vec2 q, int kind, float s) {
  if (kind == 0) return length(q) - s;
  if (kind == 1) { q.x -= clamp(q.x, -s * 0.42, s * 0.42); return length(q) - s * 0.62; }
  if (kind == 2) { vec2 a = abs(q); return pow(pow(a.x, 3.2) + pow(a.y, 3.2), 1.0 / 3.2) - s * 0.86; }
  float a = atan(q.y, q.x);
  return length(q) - s * (0.86 + 0.15 * cos(a * 5.0));
}
vec4 style(vec2 uv, vec2 p) {
  vec4 c = vec4(0);
  vec2 toLight = normalize(lightPoint() + 1e-4);
  for (int i = 0; i < 8; i++) {
    vec3 h = hashItem(i, 4), k = hashItem(i, 5);
    vec2 spot = vec2(mod(float(i), 4.0), floor(float(i) / 4.0));
    vec2 at = ((spot + 0.5 + 0.55 * (h.xy - 0.5)) / vec2(4.0, 2.0) - 0.5) * 2.0 * halfSize();
    at.y += 0.010 * sin(TAU * (uPhase + h.z));
    float s = mix(0.075, 0.165, k.x) * uScale;
    int kind = int(k.y * 3.99);
    vec2 q = rot(h.z * 1.2 - 0.6 + uAngle) * (p - at);
    float d = clayShape(q, kind, s);
    float drop = clayShape(rot(h.z * 1.2 - 0.6 + uAngle) * (p - at + toLight * 0.03 - vec2(0.0, 0.02)), kind, s);
    vec3 tint = mix(k.z < 0.3 ? VIVID : pal(1 + int(k.z * 3.99)), vec3(1), 0.16);
    c = over(vec4(mix(pal(0), tint, 0.35) * 0.6, 0.38 * smoothstep(0.06, -0.05, drop) * step(0.0, d)), c);
    float e = 0.004;
    vec2 g = vec2(clayShape(rot(h.z * 1.2 - 0.6 + uAngle) * (p + vec2(e, 0) - at), kind, s) - d,
                  clayShape(rot(h.z * 1.2 - 0.6 + uAngle) * (p + vec2(0, e) - at), kind, s) - d) / e;
    float round_ = sat(1.0 + d / (s * mix(0.55, 0.95, uSoft)));
    vec3 n = normalize(vec3(g * pow(round_, 1.7), sqrt(max(0.05, 1.0 - pow(round_, 3.4)))));
    float lit = dot(n.xy, toLight);
    vec3 col = tint * (0.96 + 0.30 * lit * uIntensity);
    col += 0.26 * smoothstep(0.25, 1.0, lit) * round_ * uLight.z;
    col = mix(col, tint * tint * 0.72, 0.55 * smoothstep(0.1, 1.0, -lit) * round_ * uIntensity);
    col += 0.16 * shine(n, p, 14.0);
    c = over(vec4(col, aa(d)), c);
  }
  return c;
}`,
  },
  {
    id: 'soft-holographic', name: 'Soft Holographic', base: true, angle: 28,
    words: ['holographic', 'hologram', 'foil', 'unicorn', 'y2k', 'pastel', 'vaporwave'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 dir = vec2(cos(uAngle), sin(uAngle));
  vec2 w = vec2(noise(p * 1.1 / uScale, 1), noise(p * 1.1 / uScale + 8.0, 2));
  float t = dot(p, dir) * 1.25 / uScale + 0.75 * w.x + 0.5 * dot(p - lightPoint(), dir) * uLight.z;
  vec3 foil = mix(vec3(1), spectrum(t), 0.27 * uIntensity);
  vec3 tint = mix(vec3(1), ramp(0.5 + 0.5 * sin(t * 2.7 + w.y * 3.0)), 0.30);
  vec3 c = foil * tint * 1.05;
  float crease = abs(fract(dot(p, vec2(-dir.y, dir.x)) * 2.2 / uScale + 0.6 * w.y) - 0.5);
  c += 0.20 * pow(1.0 - crease * 2.0, mix(9.0, 3.0, uSoft)) - 0.05;
  float lines = 0.5 + 0.5 * sin(dot(p, dir) * 620.0 / uScale);
  c += 0.022 * (lines - 0.5) * uDetail * 2.0;
  return vec4(c, 1.0);
}`,
  },
  {
    id: 'minimal-neo-morphism', name: 'Minimal Neo Morphism', base: true, added: { intensity: 1.5 }, light: [0.1, 0.05],
    words: ['minimal', 'minimalist', 'neumorphic', 'neomorphic', 'clean', 'quiet', 'office', 'embossed'],
    glsl: `
float relief(vec2 q, vec3 h, float s) {
  if (h.x < 0.34) return length(q) - s * 0.36;
  if (h.x < 0.68) return sdBox(q, vec2(s * 0.35), s * 0.12);
  return sdBox(q, vec2(s * 0.36, s * 0.13), s * 0.13);
}
vec4 style(vec2 uv, vec2 p) {
  vec3 base = mix(mix(pal(4), pal(3), 0.22), vec3(0.93), 0.35);
  float s = 0.34 * uScale;
  vec2 q = rot(uAngle) * p + vec2(0.17, 0.0) * uScale;
  vec2 toLight = rot(uAngle + 0.4 * sin(TAU * uPhase)) * normalize(lightPoint() + 1e-4);
  float shift = s * 0.045 * uIntensity;
  float blur = s * mix(0.07, 0.17, uSoft);
  vec2 cell = floor(q / s);
  float hi = 0.0, lo = 0.0, inHi = 0.0, inLo = 0.0, accent = 0.0, lift = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = cell + vec2(x, y);
    vec3 h = hashCell(c, 5);
    vec2 f = q - (c + 0.5) * s;
    float d = relief(f, h, s);
    float up = relief(f - toLight * shift, h, s), down = relief(f + toLight * shift, h, s);
    float outside = 1.0 - aa(d), inside = aa(d);
    if (h.y < 0.62) {
      hi += smoothstep(blur, -blur, up) * outside;
      lo += smoothstep(blur, -blur, down) * outside;
      lift += inside * dot(f, toLight) / s;
    } else {
      inLo += inside * smoothstep(-blur, blur * 0.6, relief(f + toLight * shift, h, s));
      inHi += inside * smoothstep(-blur, blur * 0.6, relief(f - toLight * shift, h, s));
    }
    if (h.z > 0.86 && h.y < 0.62) accent += inside;
  }
  vec3 c = mix(base, VIVID, 0.72 * sat(accent));
  c += 0.14 * lift;
  c = mix(c, vec3(1), sat(hi * 0.85 + inHi * 0.5) * uLight.z * 0.8);
  c = mix(c, base * 0.62 * mix(vec3(1), pal(1), 0.35), sat(lo * 0.55 + inLo * 0.45) * uLight.z * 0.75);
  return vec4(c, 1.0);
}`,
  },
  {
    id: 'silky-fluid-flow', name: 'Silky Fluid Flow', base: true, angle: 20,
    words: ['silk', 'silky', 'satin', 'velvet', 'fabric', 'elegant', 'luxury', 'luxurious', 'drape'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 q = rot(-uAngle) * p / uScale;
  float bend = 0.55 * noise(q * vec2(0.9, 0.6), 1) + 0.22 * noise(q * vec2(1.9, 1.2) + 5.0, 2);
  float v = q.y + bend + 0.16 * sin(q.x * 2.6 + 2.0 * bend);
  float folds = 0.0, shine_ = 0.0;
  for (int i = 0; i < 3; i++) {
    float f = float(i);
    float freq = 8.0 + 7.0 * f + 5.0 * uDetail * f;
    float a = v * freq + 3.4 * noise(vec2(q.x * 0.7 + f * 3.0, v * 1.5), 4 + i);
    folds += sin(a) / (1.0 + f * 1.2);
    shine_ += pow(0.5 + 0.5 * cos(a - 0.7), mix(16.0, 5.0, uSoft)) / (1.5 + f * 2.0);
  }
  float t = 0.44 + 0.21 * folds * uIntensity + 0.24 * bend;
  vec3 c = ramp(t);
  float near = 0.35 + 0.85 * uLight.z * exp(-1.6 * length(p - lightPoint()));
  c = mix(c, mix(pal(4), vec3(1), 0.35), sat(shine_ * 0.62 * near));
  c *= 0.86 + 0.14 * smoothstep(-1.2, 0.8, folds);
  return vec4(c, 1.0);
}`,
  },
  {
    id: 'text-image-overlays', name: 'Text-Image Overlays', text: true, angle: 90,
    words: ['text', 'quote', 'headline', 'editorial', 'magazine', 'caption', 'title'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 dir = vec2(cos(uAngle), sin(uAngle));
  float reach = dot(abs(dir), halfSize());
  float t = dot(p, dir) / reach;
  float veil = smoothstep(mix(-0.1, -0.9, uSoft), 1.05, t / uScale);
  veil = veil * veil * (3.0 - 2.0 * veil);
  float grain = 0.05 * noise(p * 3.0, 2);
  vec3 shade = mix(pal(0) * 0.55, pal(0), 0.4);
  if (uTone > 0.5) shade = mix(mix(pal(2), pal(3), 0.4), shade, paper(backdropBlur(uv, 0.09)));
  vec4 c = vec4(shade, sat((veil * 0.86 + grain * veil) * uIntensity));
  float glow = 0.22 * sat(-t) * exp(-1.8 * length(p - lightPoint())) * uLight.z;
  return over(vec4(mix(VIVID, vec3(1), 0.3), glow * uIntensity), c);
}`,
  },
]
