export const glassStyles = [
  {
    id: 'glass-morphism', name: 'Glass Morphism', backdrop: true,
    words: ['glass', 'glassy', 'translucent', 'modern', 'panel', 'interface', 'app'],
    glsl: `
vec4 pane(vec4 under, vec2 uv, vec2 p, vec2 at, vec2 size, float r, float turn, vec3 tint) {
  vec2 q = rot(turn) * (p - at);
  float d = sdBox(q, size, r);
  float shadow = 0.34 * smoothstep(0.11, -0.05, sdBox(rot(turn) * (p - at - vec2(0.0, 0.035)), size, r)) * step(0.0, d);
  vec4 c = over(vec4(pal(0) * 0.5, shadow), under);
  float edge = smoothstep(-0.03, 0.0, d);
  vec2 bend = normalize(q + 1e-4) * edge * 0.03;
  vec4 back = backdropBlur(uv - toUv(bend), mix(0.012, 0.055, uSoft));
  vec2 away = normalize(lightPoint() - at + 1e-4);
  float facing = sat(0.5 + 0.5 * dot(normalize(q + 1e-4), rot(turn) * away));
  float rim = smoothstep(0.0024, 0.0, abs(d + 0.0016)) * mix(0.2, 0.95, facing);
  float wash = 0.16 * sat(1.0 - length(p - lightPoint()) * 0.9) * uLight.z;
  vec4 g = glass(back, tint, 0.15 * uIntensity, vec3(rim * 0.8 + wash + 0.05 * edge));
  return over(vec4(g.rgb, g.a * aa(d)), c);
}
vec4 style(vec2 uv, vec2 p) {
  vec2 h = halfSize();
  float s = uScale;
  vec4 c = vec4(0);
  float bob = 0.012 * sin(TAU * uPhase);
  c = pane(c, uv, p, h * vec2(0.36, -0.34) + vec2(0.0, bob), vec2(0.21) * s, 0.21 * s, 0.0, mix(VIVID, vec3(1), 0.55));
  c = pane(c, uv, p, h * vec2(-0.10, 0.06) - vec2(0.0, bob), vec2(min(h.x * 0.62, 0.46), 0.25) * s, 0.055 * s, uAngle, vec3(1));
  return c;
}`,
  },
  {
    id: 'orbital-glass-rings', name: 'Orbital Glass Rings', added: { scale: 1.25, intensity: 1.4 }, backdrop: true, angle: -18,
    words: ['orbital', 'orbit', 'ring', 'rings', 'saturn', 'planetary', 'futuristic'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec4 c = vec4(0);
  for (int i = 0; i < 5; i++) {
    vec3 h = hashItem(i, 2);
    float radius = (0.20 + 0.098 * float(i)) * uScale;
    float tilt = mix(0.28, 0.40, h.x);
    vec2 q = rot(-uAngle - (h.y - 0.5) * 0.36) * p;
    vec2 e = vec2(q.x, q.y / tilt);
    float r = length(e);
    float near = 0.5 + 0.5 * e.y / max(r, 1e-3);
    float tube = mix(0.007, 0.021, near) * uScale * (0.7 + 0.6 * h.z);
    float squash = length(vec2(e.x, e.y / tilt)) / max(r, 1e-3);
    float d = (r - radius) / squash;
    float u = d / tube;
    if (abs(u) < 1.35) {
      vec2 dir = normalize(vec2(q.x, q.y / (tilt * tilt)));
      vec2 world = rot(uAngle + (h.y - 0.5) * 0.36) * dir;
      float z = sqrt(max(0.0, 1.0 - u * u));
      vec3 n = vec3(world * u, z);
      vec4 back = backdrop(uv - toUv(n.xy * 0.05), 1.0);
      vec3 tint = mix(ramp(0.45 + 0.5 * h.z), VIVID, 0.35);
      float rim = pow(1.0 - z, 1.6);
      vec3 glow = vec3(0.9 * shine(n, p, 26.0)) + tint * rim * 0.45 + 0.10 * near;
      vec4 g = glass(back, tint, 0.34 * uIntensity, glow * uIntensity);
      c = over(vec4(g.rgb, g.a * smoothstep(1.0, 1.0 - 1.4 * px() / tube, abs(u))), c);
    }
    float turn = TAU * (uPhase * (i % 2 == 0 ? 1.0 : -1.0) + h.x + h.z);
    vec2 bead = rot(uAngle + (h.y - 0.5) * 0.36) * vec2(cos(turn) * radius, sin(turn) * radius * tilt);
    float size = 0.022 * uScale * (0.6 + 0.6 * h.y);
    vec2 b = (p - bead) / size;
    float bd = length(b);
    if (bd < 1.2) {
      vec3 n = vec3(b, sqrt(max(0.0, 1.0 - bd * bd)));
      vec3 tint = mix(VIVID, pal(3), h.z);
      vec3 col = tint * (0.55 + 0.6 * max(dot(n, lightFrom(p)), 0.0)) + shine(n, p, 40.0);
      c = over(vec4(col, smoothstep(1.0, 1.0 - 1.5 * px() / size, bd)), c);
    }
  }
  return c;
}`,
  },
  {
    id: 'fluted-ribbed-glass', name: 'Fluted Ribbed Glass', backdrop: true,
    words: ['fluted', 'ribbed', 'reeded', 'architectural', 'column', 'bathroom'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 q = rot(-uAngle) * p;
  float w = 0.062 * uScale;
  float x = q.x / w;
  float f = fract(x) * 2.0 - 1.0;
  float bulge = f * abs(f) * 0.5 + f * 0.5;
  vec2 shift = rot(uAngle) * vec2(-bulge * w * 2.6 * uIntensity, 0.0);
  vec4 back = backdropBlur(uv + toUv(shift), mix(0.002, 0.035, uSoft));
  vec3 n = normalize(vec3(rot(uAngle) * vec2(f * 0.95, 0.0), sqrt(1.0 - 0.8 * f * f)));
  float crest = 0.20 * pow(1.0 - abs(f - 0.35 * sign(lightPoint().x - p.x)), 5.0);
  float groove = smoothstep(0.80, 1.0, abs(f));
  vec4 c = glass(back, vec3(1), 0.07, vec3(crest * uLight.z + 0.55 * shine(n, vec2(p.x, lightPoint().y), 34.0)) * (0.4 + 0.6 * uIntensity));
  return over(vec4(pal(0) * 0.4, groove * 0.26 * uIntensity), c);
}`,
  },
  {
    id: 'frosted-translucency', name: 'Frosted Translucency', backdrop: true, angle: 60, soft: 0.7,
    words: ['frosted', 'frost', 'frosty', 'ice', 'icy', 'cold', 'winter', 'condensation'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 dir = vec2(cos(uAngle), sin(uAngle));
  float edge = dot(p, dir) + 0.22 * fbm(p * 2.4 / uScale, 4, 1) + 0.16;
  float frost = smoothstep(-0.12, 0.26, edge);
  vec4 back = backdropBlur(uv + toUv(0.006 * frost * vec2(noise(p * 90.0, 3), noise(p * 90.0 + 9.0, 4))), 0.09 * frost * uSoft + 0.001);
  vec2 cell = p * 210.0 / uScale;
  float ice = hashCell(floor(cell), 6).x;
  float needles = pow(sat(1.0 - abs(2.6 * fbm(rot(0.7) * p * vec2(6.0, 15.0) / uScale, octaves(3, 5), 5))), 6.0) * frost;
  vec3 glow = vec3(0.10 * needles + 0.05 * ice * frost) * uIntensity;
  float rim = exp(-pow((frost - 0.12) * 9.0, 2.0));
  glow += vec3(0.16 * rim * uLight.z);
  vec4 c = glass(back, mix(vec3(1), pal(4), 0.4), 0.40 * frost * uIntensity, glow);
  return c;
}`,
  },
  {
    id: 'prismatic-refraction', name: 'Prismatic Refraction', backdrop: true,
    words: ['prism', 'prismatic', 'crystal', 'diamond', 'rainbow', 'faceted', 'gem'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 q = rot(uAngle + 0.2) * p * 2.1 / uScale;
  q += 0.16 * vec2(noise(q * 0.8, 1), noise(q * 0.8 + 3.0, 2));
  vec2 s = vec2(q.x - q.y * 0.57735, q.y * 1.1547);
  vec2 cell = floor(s), f = fract(s);
  float upper = step(1.0, f.x + f.y);
  vec3 h = hashCell(cell, int(upper) + 3);
  vec3 bary = upper > 0.5 ? vec3(1.0 - f, f.x + f.y - 1.0) : vec3(f, 1.0 - f.x - f.y);
  float edge = min(bary.x, min(bary.y, bary.z));
  vec2 tilt = (h.xy - 0.5) * 0.24 * uIntensity;
  float spread = 0.35 + 0.65 * uDetail;
  vec4 r = backdrop(uv + toUv(tilt * (1.0 - 0.28 * spread)), 1.5 * uSoft);
  vec4 g = backdrop(uv + toUv(tilt), 1.5 * uSoft);
  vec4 b = backdrop(uv + toUv(tilt * (1.0 + 0.28 * spread)), 1.5 * uSoft);
  vec4 back = vec4(r.r, g.g, b.b, g.a);
  vec3 n = normalize(vec3((h.xy - 0.5) * 1.5, 1.0));
  float along = dot(p, normalize(h.xy - 0.5 + 1e-3)) * 2.6 + h.z + 0.4 * shine(n, p, 3.0);
  vec3 light = spectrum(along) * (0.10 + 0.34 * pow(sat(0.5 + 0.5 * sin(along * 5.0 + TAU * uPhase)), 5.0)) * uIntensity;
  light += 0.6 * shine(n, p, 60.0) + 0.45 * smoothstep(0.02, 0.0, edge) * (0.4 + 0.6 * h.z);
  return glass(back, mix(vec3(1), pal(3), 0.4), 0.06 + 0.10 * h.z, light * 0.8);
}`,
  },
  {
    id: 'beveled-glass-prisms', name: 'Beveled Glass Prisms', backdrop: true,
    words: ['bevel', 'beveled', 'block', 'blocks', 'brick', 'deco', 'geometric'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  float size = 0.235 * uScale;
  vec2 q = rot(uAngle) * p / size;
  q.x += 0.5 * mod(floor(q.y), 2.0);
  vec2 cell = floor(q);
  vec2 f = fract(q) - 0.5;
  vec3 h = hashCell(cell, 4);
  float bevel = mix(0.10, 0.24, uSoft);
  vec2 a = abs(f);
  float side = max(a.x, a.y);
  float slope = smoothstep(0.5 - bevel, 0.5 - bevel + 0.012, side);
  vec2 face = a.x > a.y ? vec2(sign(f.x), 0.0) : vec2(0.0, sign(f.y));
  vec2 dir = rot(-uAngle) * face;
  vec3 n = normalize(vec3(dir * slope * 1.1 + (h.xy - 0.5) * 0.12, 1.0));
  vec2 lens = rot(-uAngle) * f * size;
  vec4 back = backdropBlur(uv - toUv(lens * 0.5 * (1.0 - slope) + n.xy * 0.10 * uIntensity * slope), 0.006 + 0.01 * h.z);
  float facing = dot(n, lightFrom(p));
  float light = slope * (0.42 * sat(facing - 0.35) * uLight.z + 0.06) + 0.45 * shine(n, p, 30.0) * uIntensity;
  float ridge = smoothstep(0.018, 0.0, abs(side - 0.5 + bevel)) * 0.30;
  vec4 c = glass(back, mix(pal(3), VIVID, h.z * 0.7), 0.10 + 0.12 * h.x, vec3(light + ridge));
  float dark = slope * sat(0.45 - facing) * 0.75;
  c = over(vec4(pal(0) * 0.5, dark), c);
  float seam = smoothstep(0.5, 0.488, side);
  return vec4(c.rgb, c.a * mix(0.35, 1.0, seam));
}`,
  },
  {
    id: 'floating-glass-orbs', name: 'Floating Glass Orbs', added: { scale: 1.35 }, backdrop: true,
    words: ['orb', 'orbs', 'sphere', 'spheres', 'bubble', 'bubbles', 'marbles', 'ball'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec4 c = vec4(0);
  for (int i = 0; i < 8; i++) {
    vec3 h = hashItem(i, 3), k = hashItem(i, 4);
    float turn = TAU * (uPhase + h.z);
    float size = mix(0.045, 0.19, k.x * k.x + 0.12 * float(i == 7)) * uScale;
    vec2 at = (h.xy - 0.5) * 2.0 * halfSize() * 0.86 + vec2(0.012 * cos(turn), 0.026 * sin(turn)) + uPointer * size * 0.25;
    vec2 q = (p - at) / size;
    vec2 away = normalize(at - lightPoint() + 1e-4);
    float shadow = smoothstep(1.35, 0.3, length(q - away * 0.42 - vec2(0.0, 0.2)));
    c = over(vec4(pal(0) * 0.45, 0.26 * shadow * shadow), c);
    float d = length(q);
    if (d < 1.05) {
      float z = sqrt(max(0.0, 1.0 - d * d));
      vec3 n = vec3(q, z);
      vec2 flip = at - q * size * (1.15 + 1.5 * d * d) * uIntensity;
      vec4 back = backdrop(flip * min(uFull.x, uFull.y) / uFull + 0.5, 2.0 + 2.0 * uSoft);
      float rim = pow(1.0 - z, 2.4);
      vec3 tint = mix(pal(1 + int(k.y * 3.99)), VIVID, 0.3 * k.z);
      vec3 glow = tint * rim * 0.75 + vec3(1.1 * shine(n, p, 90.0));
      glow += mix(tint, vec3(1), 0.4) * 0.42 * pow(sat(dot(n.xy, away)), 3.0) * d * uLight.z;
      glow += vec3(0.35 * smoothstep(0.16, 0.0, length(q + away * vec2(0.42, 0.5) + vec2(0.0, 0.1)) - 0.10) * uLight.z);
      vec4 g = glass(back, tint, 0.18 + 0.42 * rim, glow);
      c = over(vec4(g.rgb, g.a * smoothstep(1.0, 1.0 - 2.0 * px() / size, d)), c);
    }
  }
  return c;
}`,
  },
  {
    id: 'frosted-acrylic-sheets', name: 'Frosted Acrylic Sheets', backdrop: true, angle: -12,
    words: ['acrylic', 'sheet', 'sheets', 'plexiglass', 'plastic', 'stack'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec4 back = backdropBlur(uv, mix(0.02, 0.075, uSoft));
  vec4 c = vec4(0);
  for (int i = 0; i < 4; i++) {
    vec3 h = hashItem(i, 6), k = hashItem(i, 7);
    vec2 at = (h.xy - 0.5) * 1.15 * halfSize() + 0.012 * vec2(sin(TAU * (uPhase + h.z)), cos(TAU * (uPhase + h.z)));
    float turn = uAngle + (h.z - 0.5) * 1.5;
    vec2 size = vec2(mix(0.24, 0.42, k.x), mix(0.16, 0.30, k.y)) * uScale;
    vec2 q = rot(turn) * (p - at);
    float d = sdBox(q, size, 0.018);
    float shade = smoothstep(0.07, -0.02, sdBox(rot(turn) * (p - at - vec2(0.012, 0.03)), size, 0.018)) * step(0.0, d);
    c = over(vec4(pal(0) * 0.5, 0.20 * shade), c);
    if (d < px()) {
      vec3 tint = i == 1 ? VIVID : pal(1 + int(k.z * 3.99));
      vec4 under = c.a > 0.02 ? vec4(mix(back.rgb, c.rgb, c.a), max(back.a, c.a)) : back;
      float edge = smoothstep(-0.014, -0.002, d);
      float lit = sat(0.5 + 0.5 * dot(normalize(q + 1e-4), rot(turn) * normalize(lightPoint() - at + 1e-4)));
      vec3 glow = mix(tint, vec3(1), 0.55) * edge * (0.22 + 0.65 * lit * uLight.z) + 0.03 * hashCell(floor(p * 420.0), 2).x;
      vec4 g = glass(under, tint, 0.46 * uIntensity, glow);
      c = over(vec4(g.rgb, g.a * aa(d)), c);
    }
  }
  return c;
}`,
  },
]
