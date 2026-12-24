export const colorStyles = [
  {
    id: 'gradients', name: 'Gradients', base: true, angle: 35,
    words: ['gradient', 'simple', 'smooth', 'fade'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 dir = vec2(cos(uAngle), sin(uAngle));
  float reach = dot(abs(dir), halfSize());
  float t = dot(p, dir) / (2.0 * reach * uScale) + 0.5;
  t += 0.16 * uIntensity * noise(p * 1.1, 1);
  t = mix(t, smoothstep(0.0, 1.0, t), uSoft);
  vec3 c = ramp(t);
  c += 0.10 * uLight.z * exp(-3.0 * length(p - lightPoint())) * uIntensity;
  return vec4(c, 1.0);
}`,
  },
  {
    id: 'mesh-gradients', name: 'Mesh Gradients', base: true, nodes: true,
    words: ['mesh', 'blend', 'blurry', 'soft', 'dreamy'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 q = p + 0.20 * uIntensity * vec2(noise(p * 1.4, 1), noise(p * 1.4 + 5.0, 2));
  vec3 sum = vec3(0);
  float total = 0.0;
  for (int i = 0; i < uNodeCount; i++) {
    float turn = TAU * (uPhase + float(i) * 0.381);
    vec2 at = (uNodes[i].xy - 0.5) * 2.0 * halfSize() + 0.05 * vec2(cos(turn), sin(turn));
    float d = length(q - at) / uScale;
    float w = exp(-d * d * mix(16.0, 5.5, uSoft)) + 0.002 / (d * d + 0.05);
    sum += uNodeColors[i] * uNodeColors[i] * w;
    total += w;
  }
  return vec4(sqrt(sum / max(total, 1e-5)), 1.0);
}`,
  },
  {
    id: 'liquid-color-flow', name: 'Liquid Color Flow', base: true,
    words: ['liquid', 'fluid', 'marble', 'ink', 'paint', 'lava', 'molten', 'oil'],
    glsl: `
float flow(vec2 p) {
  vec2 q = rot(uAngle) * p * 1.05 / uScale;
  int o = octaves(1, 3);
  vec2 a = vec2(fbm(q, o, 1), fbm(q + 5.2, o, 2));
  vec2 b = vec2(noise(q + 2.2 * uIntensity * a, 3), noise(q + 2.2 * uIntensity * a + 3.1, 4));
  return 1.25 * noise(q + 1.7 * uIntensity * b, 5) + 0.45 * b.x + 0.3 * a.y;
}
vec4 style(vec2 uv, vec2 p) {
  float t = flow(p);
  float e = 0.004;
  vec2 g = vec2(flow(p + vec2(e, 0)) - t, flow(p + vec2(0, e)) - t) / e;
  vec3 c = ramp(0.5 + 0.5 * sin(t * 4.6 + 0.4));
  vec3 n = normalize(vec3(-g * 0.13, 1.0));
  float ridge = 0.5 + 0.5 * dot(n.xy, normalize(lightPoint() - p + 1e-4));
  c *= 0.80 + 0.38 * ridge;
  c += 0.55 * shine(n, p, mix(90.0, 22.0, uSoft)) * (0.35 + 0.65 * smoothstep(0.1, 0.6, length(n.xy)));
  return vec4(c, 1.0);
}`,
  },
  {
    id: 'pearlescent-wash', name: 'Pearlescent Wash', base: true, soft: 0.6,
    words: ['pearl', 'pearlescent', 'shell', 'ivory', 'wedding', 'delicate'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 q = rot(uAngle) * p / uScale;
  float folds = fbm(q * vec2(0.9, 2.1) + 0.9 * vec2(noise(q * 1.3, 1), noise(q * 1.3 + 4.0, 2)), 3, 3);
  float sheen = 0.5 + 0.5 * sin(folds * 9.0 + q.y * 3.0);
  vec3 base = mix(vec3(0.985, 0.972, 0.965), pal(4), 0.35);
  vec3 film = mix(vec3(1.0), spectrum(folds * 1.3 + q.x * 0.28 + 0.1), 0.24 * uIntensity);
  vec3 c = base * film;
  c = mix(c, mix(c, pal(2), 0.35), 0.4 * smoothstep(0.35, 1.0, 1.0 - sheen));
  c += 0.10 * pow(sheen, mix(8.0, 2.0, uSoft)) + 0.12 * uLight.z * exp(-2.4 * length(p - lightPoint()));
  return vec4(c, 1.0);
}`,
  },
  {
    id: 'sunset-bleed', name: 'Sunset Bleed', base: true, light: [0.5, 0.56],
    words: ['sunset', 'sunrise', 'dusk', 'dawn', 'evening', 'golden', 'horizon'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 sun = lightPoint();
  float line = sun.y + 0.12;
  float below = step(line, p.y);
  vec2 q = vec2(p.x, mix(p.y, 2.0 * line - p.y, below));
  float ripple = below * 0.045 * noise(vec2(p.x * 1.2, (p.y - line) * 15.0 / (0.16 + p.y - line)), 6);
  q.x += ripple;
  float up = (line - q.y) / (line + halfSize().y + 0.05);
  float bleed = 0.32 * uIntensity * fbm(vec2(q.x * 0.8, q.y * 4.2) / uScale, 4, 1);
  float t = 0.86 - 0.9 * pow(sat(up + bleed * 0.6), 0.85);
  vec3 c = ramp(t);
  float d = length(q - sun) / uScale;
  c = mix(c, mix(VIVID, vec3(1.0, 0.72, 0.42), 0.55), 0.55 * exp(-d * 3.2));
  c = mix(c, mix(pal(4), vec3(1.0, 0.95, 0.82), 0.6), smoothstep(0.118 + 0.05 * below, 0.112 - 0.05 * uSoft - 0.05 * below, d) * (1.0 - 0.35 * below));
  float cloud = smoothstep(0.08, 0.5, fbm(vec2(q.x * 1.3, q.y * 11.0) / uScale + 4.0, 4, 9)) * smoothstep(0.0, 0.25, up);
  c = mix(c, mix(pal(1), VIVID, 0.4), cloud * 0.5);
  c = mix(c, c * 0.72 + pal(0) * 0.14, below * (0.55 + 0.5 * sat((p.y - line) * 2.0)));
  return vec4(c, 1.0);
}`,
  },
  {
    id: 'color-splash', name: 'Color Splash',
    words: ['splash', 'splatter', 'paint', 'playful', 'messy', 'graffiti'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec4 c = vec4(0);
  for (int i = 0; i < 7; i++) {
    vec3 h = hashItem(i, 1), k = hashItem(i, 2);
    vec2 at = (h.xy - 0.5) * 2.0 * halfSize() * 0.92;
    float size = mix(0.10, 0.26, h.z * h.z) * uScale;
    vec2 d = p - at;
    float r = length(d);
    vec2 dir = d / max(r, 1e-4);
    float arm = sat(noise(dir * 2.7 + float(i) * 9.0, 4) * 1.5 + 0.1);
    float edge = 0.24 * noise(dir * 1.3 + float(i) * 3.0, 3) + 0.62 * uIntensity * arm * arm;
    float body = r - size * (0.66 + edge);
    float drops = 1.0;
    for (int j = 0; j < 6; j++) {
      vec3 m = hashItem(i * 11 + j, 5);
      float a = m.x * TAU;
      vec2 far = at + size * (1.2 + 1.0 * m.y) * vec2(cos(a), sin(a));
      float drop = length(p - far) - size * 0.15 * (0.15 + m.z * m.z) * uIntensity;
      drops = min(drops, drop);
    }
    float shape = min(body, drops);
    vec3 col = i % 3 == 0 ? VIVID : pal(1 + int(k.x * 3.99));
    float gloss = smoothstep(0.030, 0.0, abs(body + size * 0.17)) * sat(dot(-dir, normalize(at - lightPoint() + 1e-4)));
    col = col * (0.95 + 0.12 * noise(d * 5.0, 7)) + 0.26 * gloss * uLight.z * step(body, 0.0);
    c = over(vec4(col, aa(shape - 0.006 * uSoft) * 0.94), c);
  }
  return c;
}`,
  },
  {
    id: 'vibrant-color-cloud', name: 'Vibrant Color Cloud', scale: 1.1,
    words: ['powder', 'smoke', 'burst', 'vibrant', 'festival', 'energetic', 'nebula', 'galaxy', 'cosmic', 'space'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 q = p / uScale;
  vec2 w = vec2(fbm(q * 2.2, 4, 1), fbm(q * 2.2 + 7.0, 4, 2));
  float puff = fbm(q * 3.0 + 1.9 * w, octaves(4, 6), 3);
  float lit = fbm((q + 0.03 * normalize(lightPoint() - p + 1e-4)) * 3.0 + 1.9 * w, octaves(4, 6), 3);
  float body = 0.62 - length(q * vec2(0.78, 1.0) + 0.42 * w) + 0.85 * puff;
  float a = smoothstep(0.0, mix(0.16, 0.5, uSoft), body);
  float hue = 0.5 + 1.1 * w.x + 0.8 * w.y;
  vec3 c = mix(ramp(0.18 + 0.6 * sat(hue)), VIVID, 0.55 * smoothstep(0.35, 0.8, 0.5 + w.y * 1.6));
  c *= 1.0 + 2.6 * (puff - lit) * uLight.z;
  c = mix(c, pal(4), 0.35 * smoothstep(0.1, 0.5, puff));
  return vec4(c, a * sat(uIntensity));
}`,
  },
  {
    id: 'duotone-wash', name: 'Duotone Wash', base: true, backdrop: true,
    words: ['duotone', 'monochrome', 'retro', 'poster', 'vintage', 'print'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec4 back = backdrop(uv, 0.0);
  vec2 q = rot(uAngle) * p / uScale;
  float own = 0.5 + 0.62 * fbm(q * 1.5 + 0.8 * vec2(noise(q * 1.2, 1), noise(q * 1.2 + 4.0, 2)), 4, 3) + 0.22 * q.y;
  float seen = back.a;
  if (uTone > 0.5) {
    // A blank canvas has nothing to recolor, so draw the wash's own shapes there.
    vec2 range = vec2(1.0, 0.0);
    for (int i = 0; i < 9; i++) {
      float l = luma(backdrop(vec2(0.1 + 0.4 * float(i % 3), 0.1 + 0.4 * float(i / 3)), 2.0).rgb);
      range = vec2(min(range.x, l), max(range.y, l));
    }
    seen *= smoothstep(0.01, 0.05, range.y - range.x);
  }
  float t = mix(own, luma(back.rgb), seen);
  t = sat((t - 0.5) * mix(1.0, 1.7, uIntensity * 0.5) + 0.5);
  t = mix(smoothstep(0.25, 0.75, t), t, uSoft);
  vec3 dark = pal(0), light = mix(VIVID, pal(4), 0.45);
  vec3 c = mix(dark, light, smoothstep(0.0, 1.0, t));
  return vec4(c, 1.0);
}`,
  },
]
