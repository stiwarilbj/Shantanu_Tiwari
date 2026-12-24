export const atmosphereStyles = [
  {
    id: 'aurora-glow', name: 'Aurora Glow', blend: 'screen',
    words: ['aurora', 'northern', 'arctic', 'borealis', 'glow', 'magic', 'mystical', 'night'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 q = rot(-uAngle) * p / uScale;
  vec3 sum = vec3(0);
  for (int i = 0; i < 4; i++) {
    float f = float(i);
    float wave = 0.30 * noise(vec2(q.x * 1.2 + f * 7.3, f * 2.1), 1) + 0.09 * noise(vec2(q.x * 4.0 + f, f * 5.0), 2);
    float h = 0.26 - f * 0.13 + wave - q.y;
    float rays = 0.62 + 0.55 * noise(vec2(q.x * 15.0 + wave * 22.0, f * 3.0), 3) + 0.25 * noise(vec2(q.x * 42.0 + wave * 40.0, f), 4);
    float curtain = smoothstep(-0.05 - 0.1 * uSoft, 0.05, h) * exp(-max(h, 0.0) * mix(6.0, 2.6, uSoft));
    vec3 tint = mix(mix(VIVID, pal(3), 0.5 + 0.5 * sin(f * 2.4)), pal(1 + i % 3) * 1.25, sat(h * 2.6 + 0.12 * f));
    sum += tint * curtain * max(rays, 0.0) * (1.15 - f * 0.15);
  }
  sum *= uIntensity;
  float a = sat(max(sum.r, max(sum.g, sum.b)));
  return vec4(sum / max(a, 1e-3), a);
}`,
  },
  {
    id: 'volumetric-altocumulus', name: 'Volumetric Altocumulus', mist: true,
    words: ['altocumulus', 'cumulus', 'puffy', 'fluffy', 'sky', 'heaven', 'summer'],
    glsl: `
float puffs(vec2 q) {
  float best = 0.0;
  vec2 cell = floor(q);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = cell + vec2(x, y);
    vec3 h = hashCell(c, 3);
    float turn = TAU * (uPhase + h.z);
    float d = length(q - c - 0.25 - 0.5 * h.xy - 0.05 * vec2(cos(turn), sin(turn)));
    best += pow(sat(1.0 - d / (0.62 + 0.3 * h.z)), 1.5);
  }
  return best;
}
float density(vec2 q) {
  return puffs(q) * 0.92 + 0.85 * fbm(q * 1.7, octaves(3, 5), 5) + 0.95 * noise(q * 0.24, 8) - 0.30;
}
vec4 style(vec2 uv, vec2 p) {
  float depth = 1.0 / (1.75 - uv.y);
  vec2 q = vec2(p.x * (0.75 + 1.1 * depth), depth * 5.2) * 2.5 / uScale;
  float d = density(q);
  vec2 toLight = normalize(lightPoint() - p + 1e-4);
  float shade = density(q + toLight * 0.26);
  float a = smoothstep(0.0, mix(0.2, 0.62, uSoft), d) * smoothstep(1.02, 0.72, uv.y);
  float lit = sat(0.62 + 0.75 * (d - shade) * uLight.z - 0.12 * d);
  vec3 c = mix(mix(pal(2), pal(1), 0.35), mix(pal(4), vec3(1), 0.7), lit);
  c = mix(c, VIVID, 0.18 * (1.0 - lit));
  return vec4(c, a * sat(uIntensity));
}`,
  },
  {
    id: 'atmospheric-depth', name: 'Atmospheric Depth', base: true, light: [0.62, 0.3],
    words: ['mountain', 'mountains', 'mist', 'misty', 'fog', 'foggy', 'forest', 'valley', 'landscape', 'depth'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 sun = lightPoint();
  vec3 haze = mix(pal(4), VIVID, 0.14);
  vec3 c = mix(mix(pal(3), pal(2), 0.35), haze, smoothstep(-0.5, 0.15, p.y));
  c += 0.30 * uLight.z * exp(-3.4 * length(p - sun));
  for (int i = 0; i < 6; i++) {
    float f = float(i) / 5.0;
    float x = p.x * mix(1.4, 0.8, f) / uScale + float(i) * 4.7 + uPointer.x * 0.05 * f;
    vec2 q = vec2(x, float(i) * 9.0);
    float ridge = 0.0, amp = 0.22;
    for (int o = 0; o < octaves(3, 6); o++) {
      ridge += amp * (hash3(ivec3(int(floor(q.x)), i, o)).x * (1.0 - smoothstep(0.0, 1.0, fract(q.x)))
        + hash3(ivec3(int(floor(q.x)) + 1, i, o)).x * smoothstep(0.0, 1.0, fract(q.x)));
      q.x = q.x * 2.1 + 3.0; amp *= 0.46;
    }
    float top = mix(-0.02, 0.42, f) * (halfSize().y * 2.0) - ridge * (0.55 + 0.6 * f) * uIntensity;
    float d = p.y - top;
    vec3 land = mix(mix(haze, pal(2), 0.35), mix(pal(0), pal(1), 0.12), pow(f, 0.8));
    float fog = smoothstep(0.0, 0.34, d + 0.08 * noise(vec2(p.x * 2.0 + float(i), p.y * 5.0), i)) * mix(0.9, 0.35, f) * mix(0.7, 1.1, uSoft);
    land = mix(land, haze, sat(fog));
    land += 0.10 * uLight.z * exp(-d * 26.0) * (1.0 - f) * step(0.0, d);
    c = mix(c, land, smoothstep(-px(), px() * 1.5, d));
  }
  return vec4(c, 1.0);
}`,
  },
  {
    id: 'ephemeral-cloud-formations', name: 'Ephemeral Cloud Formations', mist: true, angle: -14,
    words: ['cloud', 'clouds', 'cloudy', 'cirrus', 'wispy', 'airy', 'breeze', 'windy', 'feather'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 q = rot(-uAngle) * p / uScale;
  vec2 w = vec2(noise(q * 1.3, 1), noise(q * 1.3 + 6.0, 2));
  vec2 s = vec2(q.x * 1.0, q.y * 4.6) + 0.95 * w;
  float strands = 1.0 - abs(2.1 * fbm(s * 1.7 + 0.7 * w.yx, octaves(4, 6), 3));
  float fine = 1.0 - abs(2.0 * noise(vec2(s.x * 2.6, s.y * 9.0) + 2.0 * w, 7));
  float veil = smoothstep(-0.18, 0.5, noise(q * vec2(0.9, 1.7) + 3.0, 5) + 0.1);
  float a = veil * (pow(sat(strands), mix(7.0, 2.6, uSoft)) * 0.85 + 0.25 * pow(sat(fine), 5.0) * sat(strands));
  vec3 c = mix(mix(pal(4), vec3(1), 0.75), VIVID, 0.16 * sat(0.5 - w.y));
  return vec4(c, sat(a * uIntensity));
}`,
  },
  {
    id: 'luminous-depth-horizon', name: 'Luminous Depth Horizon', base: true, light: [0.5, 0.62],
    words: ['planet', 'orbit', 'space', 'future', 'futuristic', 'cinematic', 'deep', 'dark', 'midnight'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 sun = lightPoint();
  float R = 1.9 * uScale;
  vec2 center = vec2(sun.x * 0.35, sun.y + R);
  float d = length(p - center) - R;
  vec3 night = mix(pal(0) * 0.42, pal(0), 0.35);
  float focus = exp(-pow((p.x - sun.x) / 0.62, 2.0));
  vec3 c = mix(night, pal(1), 0.34 * exp(-max(d, 0.0) * 2.6));
  float glow = exp(-max(d, 0.0) * mix(16.0, 7.0, uSoft));
  c += mix(pal(1), VIVID, 0.6) * glow * (0.35 + 0.85 * focus) * uIntensity;
  c += mix(pal(3), vec3(1), 0.25) * exp(-max(d, 0.0) * 46.0) * (0.25 + focus) * uLight.z;
  vec2 grid = p * 58.0;
  vec3 h = hashCell(floor(grid), 4);
  float star = smoothstep(0.10 * h.z + 0.03, 0.0, length(fract(grid) - 0.2 - 0.6 * h.xy)) * step(0.88, h.z);
  c += star * (0.55 + 0.45 * sin(TAU * (uPhase * 2.0 + h.x))) * smoothstep(0.02, 0.3, d) * uDetail;
  float inside = smoothstep(px(), -px(), d);
  vec3 ground = night * 0.75 + VIVID * 0.30 * focus * exp(d * 9.0) + pal(1) * 0.12 * exp(d * 3.0);
  ground += 0.05 * noise(p * vec2(4.0, 22.0), 3) * exp(d * 4.0);
  c = mix(c, ground, inside);
  c += mix(pal(4), vec3(1), 0.6) * exp(-abs(d) * 210.0) * (0.2 + 0.95 * focus) * uLight.z;
  return vec4(c, 1.0);
}`,
  },
  {
    id: 'ambient-particle-dust', name: 'Ambient Particle Dust', added: { intensity: 1.7, detail: 0.9 }, blend: 'screen',
    words: ['particle', 'particles', 'dust', 'sparkle', 'sparkles', 'bokeh', 'firefly', 'fireflies', 'snow', 'snowy', 'stars', 'starry'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec3 sum = vec3(0);
  float alpha = 0.0;
  for (int i = 0; i < 4; i++) {
    float f = float(i);
    float grid = mix(3.0, 17.0, f / 3.0) / uScale;
    vec2 q = p * grid + uPointer * (1.2 - 0.3 * f) + f * 13.0;
    vec2 cell = floor(q);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 c = cell + vec2(x, y);
      vec3 h = hashCell(c, i), k = hashCell(c, i + 20);
      if (k.x > 0.32 + 0.42 * uDetail) continue;
      float turn = TAU * (uPhase + h.z);
      float d = length(q - c - 0.2 - 0.6 * h.xy - 0.2 * vec2(cos(turn), sin(turn)));
      float r = mix(0.10, 0.34, k.y * k.y) * (i == 0 ? 1.5 : 1.0);
      float soft = i < 2 ? mix(0.03, r * 0.8, uSoft) : r;
      float dot_ = smoothstep(r, r - soft, d) * (i < 2 ? 0.30 + 0.35 * smoothstep(r * 0.55, r, d) : 1.0);
      float twinkle = 0.55 + 0.45 * sin(TAU * (uPhase * (1.0 + floor(k.z * 2.0)) + k.z));
      float near = 0.55 + 0.8 * uLight.z * exp(-2.2 * length(p - lightPoint()));
      float v = dot_ * twinkle * near * (i < 2 ? 0.55 : 0.95);
      sum += mix(ramp(0.55 + 0.45 * k.y), VIVID, 0.45 * k.z) * v;
      alpha += v;
    }
  }
  alpha = sat(alpha * uIntensity);
  return vec4(sum * uIntensity / max(alpha, 1e-3), alpha);
}`,
  },
]
