export const shapeStyles = [
  {
    id: 'translucent-layered-ribbons', name: 'Translucent Layered Ribbons', angle: -10,
    words: ['ribbon', 'ribbons', 'flowing', 'wave', 'waves', 'music', 'graceful', 'layered'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec2 q = rot(-uAngle) * p;
  vec4 c = vec4(0);
  for (int i = 0; i < 7; i++) {
    float f = float(i);
    vec3 h = hashItem(i, 3), k = hashItem(i, 9);
    float turn = TAU * (uPhase + h.z);
    float x = q.x * (1.5 + h.x);
    float y = (f / 6.0 - 0.5) * 0.72 + 0.17 * sin(x * 1.6 + h.y * TAU + 0.5 * sin(turn)) + 0.08 * sin(x * 3.3 + k.x * TAU + turn);
    float slope = 0.17 * 1.6 * cos(x * 1.6 + h.y * TAU) + 0.08 * 3.3 * cos(x * 3.3 + k.x * TAU + turn);
    float twist = sin(x * 1.15 + k.y * TAU + 0.4 * sin(turn));
    float width = (0.035 + 0.10 * abs(twist)) * uScale;
    float d = (q.y - y) / sqrt(1.0 + slope * slope * 0.8);
    float u = d / width;
    float edge = smoothstep(1.0, 1.0 - 1.6 * px() / width, abs(u));
    float shadow = 0.22 * smoothstep(1.7, 0.5, abs(u - 0.35)) * (1.0 - edge);
    c = over(vec4(pal(0) * 0.5, shadow * 0.7), c);
    vec3 tint = mix(ramp(0.22 + 0.68 * k.z), VIVID, 0.35 * step(0.6, h.x));
    float satin = pow(sat(1.0 - abs(u * 0.9 - 0.35 * twist)), 2.2);
    vec3 col = tint * (0.80 + 0.28 * u * clamp(twist * 4.0, -1.0, 1.0)) + satin * 0.26 * uLight.z;
    col += 0.55 * smoothstep(0.90, 0.99, abs(u));
    c = over(vec4(col, edge * mix(0.40, 0.72, satin) * sat(uIntensity) + 0.0), c);
  }
  return c;
}`,
  },
  {
    id: 'translucent-dimensional-floating-tiles', name: 'Translucent Dimensional Floating Tiles', angle: 0,
    words: ['tile', 'tiles', 'isometric', 'floating', 'dimensional', 'dashboard', 'startup', '3d'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec4 c = vec4(0);
  mat2 iso = mat2(0.866, 0.5, -0.866, 0.5);
  mat2 back = inverse(iso);
  for (int i = 0; i < 10; i++) {
    vec3 h = hashItem(i, 5), k = hashItem(i, 6);
    vec2 spot = vec2(mod(float(i), 5.0), floor(float(i) / 5.0));
    vec2 at = ((spot + 0.5 + 0.7 * (h.xy - 0.5)) / vec2(5.0, 2.0) - 0.5) * 2.0 * halfSize();
    float lift = 0.035 + 0.05 * k.x + 0.012 * sin(TAU * (uPhase + h.z));
    float s = mix(0.062, 0.115, k.y) * uScale;
    vec2 q = rot(uAngle) * (p - at);
    float r = s * 0.24;
    float ground = sdBox(back * (q - vec2(0.0, lift * 1.6)), vec2(s), r);
    c = over(vec4(pal(0) * 0.4, 0.30 * smoothstep(0.05, -0.05, ground)), c);
    vec3 tint = k.z < 0.28 ? VIVID : pal(1 + int(k.z * 3.99));
    float thick = s * 0.30;
    float sideShape = 1.0;
    for (int j = 1; j <= 7; j++) sideShape = min(sideShape, sdBox(back * (q - vec2(0.0, thick * float(j) / 7.0)), vec2(s), r));
    float top = sdBox(back * q, vec2(s), r);
    c = over(vec4(tint * (q.x > 0.0 ? 0.62 : 0.80), 0.80 * aa(sideShape)), c);
    vec2 f = back * q / s;
    float sheen = sat(0.5 - 0.35 * dot(f, normalize(back * (at - lightPoint()) + 1e-4)));
    vec3 face = mix(tint, vec3(1), 0.16 + 0.42 * sheen * uLight.z);
    float rim = smoothstep(-0.007, -0.001, top) * 0.75;
    face = mix(face, vec3(1), rim);
    float inner = sdBox(back * q, vec2(s * 0.52), r * 0.6);
    face = mix(face, mix(tint, vec3(1), 0.75), 0.30 * aa(inner));
    c = over(vec4(face, aa(top) * mix(0.62, 0.92, uSoft) * sat(uIntensity + 0.1)), c);
  }
  return c;
}`,
  },
  {
    id: 'curved-torus-rings', name: 'Curved Torus Rings',
    words: ['torus', 'donut', 'donuts', 'loop', 'sculpture', 'abstract', 'knot'],
    glsl: `
mat3 turnOf(vec3 a) {
  float cx = cos(a.x), sx = sin(a.x), cy = cos(a.y), sy = sin(a.y);
  return mat3(1, 0, 0, 0, cx, sx, 0, -sx, cx) * mat3(cy, 0, -sy, 0, 1, 0, sy, 0, cy);
}
const int RINGS = 5;
mat3 turns[RINGS];
vec3 spots[RINGS];
vec2 sizes[RINGS];
vec2 scene(vec3 q) {
  vec2 best = vec2(9.0, 0.0);
  for (int i = 0; i < RINGS; i++) {
    vec3 r = turns[i] * (q - spots[i]);
    float d = length(vec2(length(r.xy) - sizes[i].x, r.z)) - sizes[i].y;
    if (d < best.x) best = vec2(d, float(i));
  }
  return best;
}
vec4 style(vec2 uv, vec2 p) {
  for (int i = 0; i < RINGS; i++) {
    vec3 h = hashItem(i, 7), k = hashItem(i, 8);
    float wobble = 0.35 * sin(TAU * (uPhase + h.z));
    turns[i] = turnOf(vec3((h.x - 0.5) * 2.2 + wobble, (h.y - 0.5) * 2.2 + wobble * 0.6, 0.0));
    spots[i] = vec3((k.xy - 0.5) * 1.55 * halfSize(), (k.z - 0.5) * 0.35);
    float big = mix(0.11, 0.25, h.z) * uScale;
    sizes[i] = vec2(big, big * mix(0.20, 0.42, h.x));
  }
  float z = 0.75, nearest = 1.0, closest = 0.0;
  vec2 hit = vec2(1.0, 0.0);
  for (int i = 0; i < 56; i++) {
    hit = scene(vec3(p, z));
    if (hit.x < nearest) { nearest = hit.x; closest = z; }
    if (hit.x < 0.0006 || z < -0.75) break;
    z -= hit.x * 0.92;
  }
  float cover = smoothstep(px() * 1.6, px() * 0.3, nearest);
  if (cover <= 0.0) return vec4(0);
  vec3 q = vec3(p, closest);
  hit = scene(q);
  vec2 e = vec2(0.0012, 0.0);
  vec3 n = normalize(vec3(scene(q + e.xyy).x - scene(q - e.xyy).x, scene(q + e.yxy).x - scene(q - e.yxy).x, scene(q + e.yyx).x - scene(q - e.yyx).x));
  vec3 l = lightFrom(p);
  float open = sat(scene(q + l * 0.07).x / 0.07);
  float wrap = sat(dot(n, l) * 0.6 + 0.4);
  float t = 0.18 + 0.62 * wrap * mix(0.55, 1.0, open) + 0.10 * n.y;
  vec3 tint = mix(ramp(t), mix(pal(1 + int(hit.y) % 4), VIVID, 0.3), 0.45);
  vec3 c = tint * (0.55 + 0.62 * wrap * mix(0.6, 1.0, open));
  c += shine(n, p, mix(80.0, 16.0, uSoft)) * 0.7 * uIntensity;
  c += VIVID * 0.22 * pow(1.0 - sat(n.z), 2.5);
  return vec4(c, cover);
}`,
  },
  {
    id: 'floating-paper-flutter', name: 'Floating Paper Flutter', added: { scale: 1.6 },
    words: ['paper', 'confetti', 'origami', 'flutter', 'party', 'celebration', 'birthday', 'letters'],
    glsl: `
vec4 style(vec2 uv, vec2 p) {
  vec4 c = vec4(0);
  for (int i = 0; i < 22; i++) {
    vec3 h = hashItem(i, 2), k = hashItem(i, 3), m = hashItem(i, 4);
    float turn = TAU * (uPhase + h.z);
    vec2 at = (h.xy - 0.5) * 2.1 * halfSize() + 0.03 * vec2(sin(turn), cos(turn));
    float s = mix(0.026, 0.092, k.x * k.x) * uScale;
    float yaw = m.x * TAU + 0.22 * sin(turn);
    float tiltX = mix(0.34, 1.0, abs(cos(m.y * 3.0 + 0.35 * sin(turn))));
    mat2 place = rot(yaw);
    vec2 q = place * (p - at);
    vec2 f = vec2(q.x / tiltX, q.y) / s;
    float curl = 0.30 * sin(f.x * 1.7 + m.z * TAU + turn) * uIntensity;
    f.y += curl;
    float d = sdBox(f, vec2(1.0, 0.72), 0.03) * s * tiltX;
    vec2 g = place * (p - at - vec2(0.010, 0.026) * (0.6 + k.x));
    vec2 fs = vec2(g.x / tiltX, g.y) / s; fs.y += curl;
    float shadow = smoothstep(0.02 + 0.02 * uSoft, -0.012, sdBox(fs, vec2(1.0, 0.72), 0.03) * s * tiltX);
    c = over(vec4(pal(0) * 0.45, 0.30 * shadow), c);
    vec3 tint = k.y < 0.30 ? VIVID : k.y < 0.52 ? mix(pal(4), vec3(1), 0.4) : pal(1 + int(k.z * 3.99));
    float fold = cos(f.x * 1.7 + m.z * TAU + turn);
    float lit = 0.84 + 0.24 * fold * uIntensity + 0.10 * (1.0 - tiltX);
    float crease = m.z > 0.55 ? 0.14 * smoothstep(0.0, 0.03, f.x) : 0.0;
    vec3 col = tint * (lit - crease) + 0.08 * uLight.z * pow(sat(fold), 4.0);
    c = over(vec4(col, aa(d)), c);
  }
  return c;
}`,
  },
]
