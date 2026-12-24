export const lightStyles = [
  {
    id: 'specular-highlights', name: 'Specular Highlights', added: { intensity: 2, soft: 0.9, scale: 1.2, detail: 0.7 }, blend: 'screen',
    words: ['shiny', 'glossy', 'gloss', 'specular', 'wet', 'polished', 'chrome', 'metal', 'metallic'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 q = rot(uAngle) * p * 1.7 / uScale;
  float e = 0.012;
  vec2 w = 0.7 * vec2(noise(q * 0.7, 1), noise(q * 0.7 + 4.0, 2));
  float h0 = fbm(q + w, 3, 3), hx = fbm(q + w + vec2(e, 0), 3, 3), hy = fbm(q + w + vec2(0, e), 3, 3);
  vec3 n = normalize(vec3(-vec2(hx - h0, hy - h0) / e * 0.85 * (0.6 + uDetail), 1.0));
  float tight = shine(n, p, mix(220.0, 34.0, uSoft));
  float wide = shine(n, p, 9.0);
  float v = (tight * 1.1 + 0.16 * wide * wide) * uIntensity;
  vec3 c = mix(vec3(1), mix(pal(4), VIVID, 0.3), 1.0 - sat(tight * 1.4));
  return vec4(c, sat(v));
}`,
  },
  {
    id: 'subtle-light-leak', name: 'Subtle Light Leak', blend: 'screen', light: [0.95, 0.2],
    words: ['leak', 'film', 'analog', 'nostalgic', 'warm', 'polaroid', 'camera', 'summer'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 h = halfSize();
  float side = lightPoint().x < 0.0 ? -1.0 : 1.0;
  float inwards = (h.x - side * p.x) / uScale;
  float wave = 0.32 * noise(vec2(p.y * 1.5, 2.0), 1) + 0.12 * noise(vec2(p.y * 4.0, 7.0), 2);
  float main_ = exp(-pow(max(inwards - 0.10 - wave, 0.0) * mix(7.0, 3.4, uSoft), 1.25));
  float streak = exp(-pow((inwards - 0.44 - 0.6 * wave - 0.2 * p.y) * 11.0, 2.0)) * smoothstep(0.6, -0.2, abs(p.y - lightPoint().y) - 0.1);
  float corner = exp(-3.6 * length((p - vec2(-side * h.x, h.y)) / uScale)) * 0.6;
  vec3 hot = mix(VIVID, vec3(1.0, 0.55, 0.22), 0.6);
  vec3 c = hot * main_ + mix(hot, vec3(1.0, 0.9, 0.7), 0.7) * main_ * main_ * main_ + mix(pal(3), vec3(1.0, 0.75, 0.5), 0.5) * (streak * 0.5 + corner);
  c *= uIntensity * uLight.z * 0.95;
  float a = sat(max(c.r, max(c.g, c.b)));
  return vec4(c / max(a, 1e-3), a);
}`,
  },
  {
    id: 'luminous-edge-highlighting', name: 'Luminous Edge Highlighting', blend: 'screen', backdrop: true,
    words: ['edge', 'edges', 'outline', 'outlined', 'contour', 'topographic', 'lines', 'map'],
    glsl: `
float field(vec2 q) { return fbm(q * 1.25, 3, 2); }
vec4 style(vec2 uv, vec2 p) {
  float edges = 0.0;
  if (uHasBackdrop > 0.5) {
    vec2 e = toUv(vec2(0.0035));
    float l = luma(backdrop(uv - vec2(e.x, 0), 1.0).rgb), r = luma(backdrop(uv + vec2(e.x, 0), 1.0).rgb);
    float t = luma(backdrop(uv - vec2(0, e.y), 1.0).rgb), b = luma(backdrop(uv + vec2(0, e.y), 1.0).rgb);
    edges = smoothstep(0.07, 0.34, length(vec2(r - l, b - t)) * 1.8);
  }
  vec2 q = p / uScale;
  float level = field(q) * mix(7.0, 15.0, uDetail);
  float steep = max(fwidth(level) / px(), 1e-3);
  float at = abs(fract(level) - 0.5) / steep;
  float line = smoothstep(0.0012 + px(), 0.0012, at);
  float glow = exp(-at * mix(120.0, 34.0, uSoft)) * 0.42;
  float near = 0.35 + 0.95 * uLight.z * exp(-2.0 * length(p - lightPoint()));
  float v = (line * 0.95 + glow) * near + edges * 0.9;
  vec3 c = mix(VIVID, pal(4), sat(line * 0.7 + edges * 0.4));
  c = mix(c, ramp(0.5 + 0.5 * sin(level * 1.1)), 0.3);
  return vec4(c, sat(v * uIntensity));
}`,
  },
  {
    id: 'neon-circuit-glow', name: 'Neon Circuit Glow', blend: 'screen',
    words: ['neon', 'circuit', 'cyber', 'cyberpunk', 'tech', 'digital', 'electric', 'arcade', 'synthwave', 'city'],
    glsl: `
float traces(vec2 q, int k, out float id) {
  vec2 cell = floor(q);
  vec2 f = fract(q) - 0.5;
  vec3 h = hashCell(cell, k);
  id = h.y;
  if (h.x < 0.40) { f.x *= h.z < 0.5 ? 1.0 : -1.0;
    float corner = f.x + f.y < 0.0 ? 1.0 : -1.0; f *= corner; vec2 g = f + 0.5;
    return min(abs(g.x + g.y - 0.5) / 1.41421, 9.0); }
  if (h.x < 0.68) return min(abs(f.x), abs(f.y));
  if (h.x < 0.84) return min(max(abs(f.x), -f.y), abs(length(f) - 0.13));
  return h.z < 0.5 ? abs(f.x) + step(0.5, abs(f.y)) : min(abs(f.y), abs(length(f) - 0.10));
}
vec4 style(vec2 uv, vec2 p) {
  vec3 sum = vec3(0);
  for (int i = 0; i < 2; i++) {
    float grid = (i == 0 ? 6.0 : 13.0) / uScale;
    vec2 q = (rot(uAngle) * p + uPointer * 0.02 * float(i)) * grid + float(i) * 31.0;
    float id;
    float d = traces(q, 3 + i, id) / grid;
    float travel = dot(floor(q), vec2(0.09, 0.05));
    float pulse = pow(0.5 + 0.5 * cos(TAU * (uPhase * 2.0 - travel + 0.2 * id)), 5.0);
    float core = smoothstep(0.0032, 0.0008, d - 0.0008) * (i == 0 ? 1.0 : 0.38);
    float halo = exp(-d * mix(100.0, 34.0, uSoft)) * (i == 0 ? 0.62 : 0.22);
    vec3 tint = i == 0 ? mix(VIVID, pal(3), step(0.55, id)) : pal(2);
    float power = 0.42 + 1.1 * pulse;
    sum += (tint * halo + mix(tint, vec3(1), 0.62) * core) * power;
  }
  sum *= uIntensity;
  float a = sat(max(sum.r, max(sum.g, sum.b)));
  return vec4(sum / max(a, 1e-3), a);
}`,
  },
  {
    id: 'concentric-light-halos', name: 'Concentric Light Halos', blend: 'screen', light: [0.5, 0.45],
    words: ['halo', 'halos', 'concentric', 'eclipse', 'moon', 'moonlight', 'sacred', 'zen'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  float r = length(p - lightPoint()) / uScale;
  vec3 sum = vec3(0);
  for (int i = 0; i < 6; i++) {
    float f = float(i);
    float at = 0.10 + 0.098 * f + 0.010 * sin(TAU * (uPhase + f * 0.17));
    vec3 d = r - at - vec3(-0.006, 0.0, 0.006) * (1.0 + f * 0.5) * uDetail * 2.0;
    vec3 ring = exp(-pow(abs(d) * mix(150.0, 42.0, uSoft), vec3(1.25))) + 0.24 * exp(-abs(d) * 20.0) * step(vec3(0), d);
    sum += ring * mix(ramp(0.95 - 0.1 * f), VIVID, 0.18 * f) * (1.0 - f * 0.13);
  }
  sum += mix(pal(4), vec3(1), 0.5) * (0.75 * exp(-r * r * 160.0) + 0.38 * exp(-r * 6.0));
  sum *= uIntensity * uLight.z;
  float a = sat(max(sum.r, max(sum.g, sum.b)));
  return vec4(sum / max(a, 1e-3), a);
}`,
  },
  {
    id: 'soft-volumetric-sunbeams', name: 'Soft Volumetric Sunbeams', blend: 'screen', light: [0.2, -0.05],
    words: ['sunbeam', 'sunbeams', 'sunlight', 'sunny', 'rays', 'beams', 'morning', 'cathedral', 'hopeful', 'bright'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 d = p - lightPoint();
  float r = length(d);
  vec2 dir = d / max(r, 1e-4);
  float sway = 0.04 * sin(TAU * uPhase);
  dir = rot(sway) * dir;
  float wide = 0.5 + 1.15 * noise(dir * 3.2 / uScale, 1);
  float fine = 0.5 + 1.0 * noise(dir * mix(8.0, 17.0, uDetail) / uScale + 5.0, 2);
  float beams = smoothstep(mix(0.42, 0.18, uSoft), 0.95, wide * 0.68 + fine * 0.42);
  float dust = 0.82 + 0.5 * fbm(p * 3.0, 3, 5);
  float fall = exp(-r * 1.05) * 1.45;
  float v = (beams * dust + 0.30 * exp(-r * 4.0)) * fall * uIntensity * uLight.z;
  vec3 c = mix(mix(pal(4), vec3(1.0, 0.93, 0.76), 0.55), VIVID, 0.16 * sat(r));
  return vec4(c, sat(v * 0.92));
}`,
  },
  {
    id: 'kinetic-light-streaks', name: 'Kinetic Light Streaks', added: { intensity: 1.3, scale: 1.4 }, blend: 'screen', angle: -16,
    words: ['streak', 'streaks', 'speed', 'fast', 'motion', 'kinetic', 'racing', 'highway', 'warp', 'dynamic'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 q = rot(-uAngle) * p;
  q.y += 0.18 * q.x * q.x;
  vec3 sum = vec3(0);
  for (int i = 0; i < 4; i++) {
    float lanes = (9.0 + 11.0 * float(i)) / uScale;
    float y = q.y * lanes + float(i) * 5.3;
    for (int o = -1; o <= 1; o++) {
      float lane = floor(y) + float(o);
      vec3 h = hashCell(vec2(lane, 2.0), i), k = hashCell(vec2(lane, 5.0), i);
      if (k.z > 0.42 + 0.4 * uDetail) continue;
      float span = 2.8;
      float speed = 1.0 + floor(h.z * 2.0);
      float head = mod(h.x * span + uPhase * speed * span, span) - span * 0.5;
      float behind = mod(head - q.x + span * 0.5, span) - span * 0.5;
      float len = mix(0.25, 1.05, h.y) * (0.5 + 0.5 * uIntensity);
      float tail = smoothstep(-0.012, 0.0, behind) * pow(sat(1.0 - behind / len), 1.6);
      float dy = (y - lane - 0.5 - 0.4 * (k.x - 0.5)) / lanes;
      float width = mix(0.0011, 0.0036, k.y) * uScale;
      float core = exp(-pow(dy / width, 2.0));
      float halo = exp(-abs(dy) / (width * mix(3.0, 8.0, uSoft))) * 0.36;
      vec3 tint = mix(VIVID, ramp(0.5 + 0.5 * h.z), k.x);
      sum += (mix(tint, vec3(1), 0.7) * core + tint * halo) * tail;
    }
  }
  sum *= uIntensity;
  float a = sat(max(sum.r, max(sum.g, sum.b)));
  return vec4(sum / max(a, 1e-3), a);
}`,
  },
  {
    id: 'refractive-lens-flare-glints', name: 'Refractive Lens Flare Glints', added: { intensity: 1.8, scale: 1.4 }, blend: 'screen', light: [0.24, 0.24],
    words: ['flare', 'lens', 'glint', 'glints', 'cinema', 'cinematic', 'anamorphic', 'movie'],
    glsl: `
float polygonEdge(vec2 q, float r) {
  float a = atan(q.y, q.x) + 0.3;
  float seg = TAU / 6.0;
  return cos(floor(0.5 + a / seg) * seg - a) * length(q) - r;
}
vec4 style(vec2 uv, vec2 p) {
  vec2 l = lightPoint();
  vec2 d = p - l;
  float r = length(d);
  float a = atan(d.y, d.x);
  vec3 sum = mix(pal(4), vec3(1), 0.7) * (exp(-r * r * 900.0) * 1.4 + 0.34 * exp(-r * 9.0));
  float rays = pow(abs(cos(a * 3.0 + 0.4)), 220.0) + 0.6 * pow(abs(cos(a * 4.0 - 0.8)), 420.0);
  sum += vec3(1.0, 0.96, 0.9) * rays * exp(-r * 5.5 / uScale) * 0.9;
  sum += mix(VIVID, vec3(0.6, 0.8, 1.0), 0.5) * exp(-abs(d.y) * 260.0) * exp(-abs(d.x) * 1.6) * 0.85;
  vec3 ring = exp(-pow(abs(r - 0.21 * uScale + vec3(-0.008, 0.0, 0.008)) * 72.0, vec3(1.4)));
  sum += ring * 0.26;
  for (int i = 0; i < 8; i++) {
    vec3 h = hashItem(i, 8);
    float along = -0.35 - 0.33 * float(i) - 0.2 * h.x;
    vec2 at = l * (1.0 + along) + uPointer * 0.03 * float(i);
    float size = mix(0.018, 0.115, h.y * h.y) * uScale;
    vec2 q = p - at;
    for (int k = 0; k < 3; k++) {
      float e = polygonEdge(q, size * (1.0 + 0.055 * float(k - 1)));
      float body = smoothstep(mix(0.004, 0.02, uSoft), -0.004, e) * (0.14 + 0.32 * smoothstep(-size * 0.55, 0.0, e));
      sum[k] += body * mix(spectrum(h.z)[k], VIVID[k], 0.5) * 0.85;
    }
  }
  sum *= uIntensity * uLight.z * (0.92 + 0.08 * cos(TAU * uPhase));
  float al = sat(max(sum.r, max(sum.g, sum.b)));
  return vec4(sum / max(al, 1e-3), al);
}`,
  },
]
