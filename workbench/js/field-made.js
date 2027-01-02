// STAGE 4, showing
// How what a place is made of (js/field-looks.js) is drawn: every way of laying tiles, stone, wood and metal, as one piece of shader that
// reads the numbers of a look from a small picture (sheetOf). Nothing here knows of light: it says what colour and how smooth a point is.
// `looks` must be set, and vLook the number of the look
import { WIDE, LAY } from '/v1js/field-looks.js';

export const MADE = `
  uniform sampler2D looks;
  flat varying int vLook;
  vec4 row(int k) { return texelFetch(looks, ivec2(k, vLook), 0); }
  float rnd(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(rnd(i), rnd(i + vec2(1.0, 0.0)), f.x), mix(rnd(i + vec2(0.0, 1.0)), rnd(i + 1.0), f.x), f.y); }
  float cloud(vec2 p) { return 0.5 * soft(p) + 0.27 * soft(p * 2.03 + 7.1) + 0.15 * soft(p * 4.1 + 3.7) + 0.08 * soft(p * 8.3 + 1.9); }
  // what the point p (metres along the surface) is: mean the colour of the surface seen from afar, near its own colour as a share of that,
  // joint how much of it is a joint, lean how the piece leans, gloss 0..1
  struct Made { vec3 mean, near; float joint, gloss; vec2 lean; };
  Made madeOf(int k, vec2 p, float dist) {
    vec4 S = row(k * 4), A = row(k * 4 + 1), C = row(k * 4 + 2), J = row(k * 4 + 3);
    int lay = int(S.x + 0.5);
    vec2 size = S.yz, fw = max(fwidth(p), vec2(1e-5)), q = p / size, id, l, dim = size;
    float half_ = 0.5 * C.a * min(size.x, size.y);
    if (lay == ${LAY.bond}) q.x += 0.5 * mod(floor(q.y), 2.0);
    if (lay == ${LAY.stone} || lay == ${LAY.vein} || lay == ${LAY.grid} || lay == ${LAY.bond} || lay == ${LAY.check} || lay == ${LAY.cast} || lay == ${LAY.coffer} || lay == ${LAY.damp} || lay == ${LAY.plain}) { id = floor(q); l = q - id; }
    else if (lay == ${LAY.bone}) {
      // two to one: a lying one, then a standing one, each row a step further on
      vec2 u = p / size.y, c = floor(u); float m = mod(c.x - c.y, 4.0);
      if (m < 1.5) { id = c - vec2(m < 0.5 ? 0.0 : 1.0, 0.0); l = (u - id) / vec2(2.0, 1.0); dim = vec2(2.0, 1.0) * size.y; }
      else { id = c - vec2(0.0, m < 2.5 ? 1.0 : 0.0); l = (u - id) / vec2(1.0, 2.0); dim = vec2(1.0, 2.0) * size.y; id += 0.37; }
    } else { q.y = p.y / size.y; id = vec2(floor(q.x), 0.0); l = vec2(fract(q.x), 0.5); }
    vec2 edge = min(l, 1.0 - l) * dim, line = smoothstep(vec2(half_), half_ + fw * 1.3, edge);
    // (each way by itself: on a wall seen aslant the upright joints close up long before the level ones, which must stay)
    vec2 fades = clamp(1.35 - fw / dim * 2.6, 0.0, 1.0), share = min(vec2(1.0), 2.4 * half_ / fw), open = 2.0 * half_ / dim;
    if (lay == ${LAY.slat} || lay == ${LAY.rust}) { line.y = 1.0; fades.y = fades.x; open.y = 0.0; }
    vec2 joints = mix(open, share * (1.0 - line), fades);
    float joint = C.a > 0.0 ? max(joints.x, joints.y) : 0.0, fade = min(fades.x, fades.y), a = rnd(id + 3.7), b = rnd(id.yx + 11.3), t, middle = 0.5;
    vec2 lean = vec2(0.0);
    float mark = 1.0;
    if (lay == ${LAY.check}) t = mix(0.5, mod(id.x + id.y, 2.0), fade);
    else if (lay == ${LAY.stone}) {
      // chips of two sizes in a ground stone
      vec2 g = p / 0.034, h = p / 0.013; g += 0.5 * vec2(soft(p * 41.0), soft(p.yx * 37.0)); h += 0.5 * vec2(soft(p * 90.0), soft(p.yx * 83.0));
      float chip = smoothstep(0.62, 0.68, rnd(floor(g))), crumb = smoothstep(0.7, 0.76, rnd(floor(h) + 5.0)), seen = clamp(1.5 - max(fw.x, fw.y) / 0.014, 0.0, 1.0), fine = clamp(1.5 - max(fw.x, fw.y) / 0.006, 0.0, 1.0);
      t = mix(0.36, max(chip * (0.35 + 0.65 * rnd(floor(g) + 9.0)), 0.6 * mix(0.3, crumb, fine)), seen); middle = 0.36;
      mark = 1.0 + 0.10 * seen * (rnd(floor(g) + 21.0) - 0.5);
    } else if (lay == ${LAY.vein}) {
      vec2 w = p * 0.55 + id * 3.1 * vec2(a, b); float n = cloud(w * 2.0);
      float v = 1.0 - abs(sin((w.x * 1.3 + w.y * 0.8) * 2.6 + 6.0 * n)), u = 1.0 - abs(sin((w.y * 1.7 - w.x * 0.5) * 4.1 + 7.0 * cloud(w * 3.1 + 5.0)));
      t = 0.34 * n + 0.75 * pow(v, 9.0) + 0.3 * pow(u, 14.0); middle = 0.33;
    } else if (lay == ${LAY.cast}) {
      // the grain of the boards, the holes of the ties, water that ran down it once
      float seen = clamp(1.4 - fw.y / 0.06, 0.0, 1.0);
      t = 0.55 * cloud(p * vec2(0.7, 0.45) + id) + 0.25 * soft(p * vec2(1.5, 24.0)) * seen + 0.3 * soft(vec2(p.x * 3.0, p.y * 0.25));
      vec2 hole = (abs(l - 0.5) - 0.3) * dim; float d = length(hole);
      mark = 1.0 - 0.62 * (1.0 - smoothstep(0.02, 0.026 + max(fw.x, fw.y), d)) * clamp(1.5 - max(fw.x, fw.y) / 0.03, 0.0, 1.0) - 0.08 * (a - 0.5);
    } else if (lay == ${LAY.slat}) { t = 0.65 * a + 0.35 * soft(vec2(p.x * 46.0, p.y * 1.7 + a * 40.0)); lean.x = (l.x - 0.5) * 0.12; }
    else if (lay == ${LAY.rust}) {
      float run = soft(vec2(p.x * 9.0, p.y * 0.35)), spot = cloud(p * 1.3);
      t = clamp(1.5 * spot - 0.35 + 0.5 * (run - 0.5), 0.0, 1.0); lean.x = -sin(l.x * 6.2832) * 0.5 * fades.x; joint *= 0.7;
      mark = 1.0 - 0.28 * fades.x * (0.5 - 0.5 * cos(l.x * 6.2832 + 3.1416));
    } else if (lay == ${LAY.damp}) { float n = cloud(p * 0.45), m = cloud(p * 1.9 + 4.0); t = 0.35 * m + 0.8 * smoothstep(0.5, 0.72, n) * (0.6 + 0.4 * smoothstep(0.0, 0.05, abs(n - 0.56))); middle = 0.42; }
    else if (lay == ${LAY.coffer}) {
      // deep square boxes: one looks up into them, darker towards the top
      vec2 in_ = min(l, 1.0 - l); float d = min(in_.x, in_.y), rim = C.a;
      t = smoothstep(rim - 0.01, rim + 0.02, d) * (0.45 + 0.55 * smoothstep(rim, 0.42, d)); joint = 0.0; middle = 0.55; lean = vec2(0.0);
    } else if (lay == ${LAY.plain}) t = 0.5 * cloud(p * 0.8) + 0.2;
    else {
      // glazed tiles: each fired a little otherwise, and now and then one that is another altogether
      t = mix(0.5, a * a * 0.9 + 0.12 * b + (b > 0.965 ? 0.5 : 0.0), fade); middle = mix(0.5, 0.42, fade);
    }
    vec3 stone = mix(A.rgb, C.rgb, clamp(t * A.a, 0.0, 1.0)), plain = mix(A.rgb, C.rgb, middle * A.a);
    float jointed = C.a > 0.0 && lay != ${LAY.coffer} ? clamp(open.x + open.y, 0.0, 0.6) : 0.0;
    Made m;
    m.mean = max(mix(plain, J.rgb, jointed), vec3(0.004));
    m.near = min(mix(stone * mark, J.rgb, joint) / m.mean, vec3(3.0));
    m.joint = joint; m.gloss = S.w * (1.0 - 0.75 * joint);
    vec2 e = l - 0.5;
    if (lay <= ${LAY.stone} || lay == ${LAY.check} || lay == ${LAY.vein}) lean = (vec2(a, b) - 0.5) * (lay == ${LAY.vein} || lay == ${LAY.stone} ? 0.018 : 0.085) * fade + sign(e) * smoothstep(0.5 - 0.02 / max(dim.x, 0.04), 0.5, abs(e)) * 0.16 * fades * share;
    m.lean = lean;
    return m;
  }`;
export { WIDE };
