import { LOOKS } from '../model/looks';
import type { Look, LookKind } from '../model/types';
import { TIMES } from './shaders';

/**
 * A fragment shader per look. Each has a `vec4 look(vec2 p)`: the premultiplied color to put at canvas point p, read
 * from uUnder (a copy of the picture so far, with mipmaps). Coordinates are canvas px, y down (see shaders.ts).
 *
 * Every random choice comes from uLay (which laying of the pattern this is), so a frame always looks the same.
 * Nothing may read further than the look's `reach` (model/looks.ts): partial redraws depend on it.
 */

const HEAD = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uUnder;  // the picture under it, premultiplied
uniform sampler2D uMask;   // where the look shows (one channel), covering uBox
uniform sampler2D uPaper;  // a paper tile (On paper)
uniform vec2 uSize;        // canvas size
uniform vec4 uBox;         // the mask's box: x, y, w, h (w = 0: no mask, the look is on a whole layer)
uniform vec4 uArea;        // the box the look is for (the mask's, or the canvas)
uniform vec2 uMove;        // a sticker piece is drawn moved by this
uniform vec4 uBoil;        // the mask wobbles like its rim: noise frequency, displacement, jump x, jump y
uniform float uBoilSeed;
uniform float uFlipH;      // > 0: the target's rows run bottom up (a canvas, not a texture)
uniform float uAmt;        // the look's amount, 0..1
uniform float uLen;        // its size setting
uniform float uAng;        // its angle, radians
uniform float uK;          // canvas px per px of a 1920 px tall drawing: for details without a setting
uniform float uOpacity;
uniform float uMix;        // on a layer: how much of the look shows
uniform float uClear;      // nothing between the ink: the picture shows there
uniform float uPaperPx;    // the paper tile's size in canvas px
uniform uint uLay;
uniform vec3 uInk;
uniform vec3 uBase;
uniform vec2 uAnchor;      // what Zoom in is centred on
uniform mat3 uBack;        // Cut-out: canvas point -> where it was cut from
out vec4 outColor;
${TIMES}

const float PI = 3.14159265;
const vec2 LIGHT = vec2(-0.6, -0.8); // light comes from the top left

uint hashU(uint x) {
  x ^= x >> 16; x *= 0x7feb352du;
  x ^= x >> 15; x *= 0x846ca68bu;
  x ^= x >> 16;
  return x;
}
uvec4 hashU(uvec4 x) {
  x ^= x >> 16; x *= 0x7feb352du;
  x ^= x >> 15; x *= 0x846ca68bu;
  x ^= x >> 16;
  return x;
}
float h1(ivec2 c, uint s) {
  uint h = hashU(uint(c.x + 65536) ^ hashU(uint(c.y + 65536) ^ hashU(s)));
  return float(h >> 8) * (1.0 / 16777216.0);
}
vec2 h2(ivec2 c, uint s) { return vec2(h1(c, s), h1(c, s ^ 0x9e3779u)); }
/** A random number for this laying. */
float rl(int i) { return h1(ivec2(i, 77), uLay); }
float hashF(float v, uint salt) { return float(hashU(floatBitsToUint(v) ^ salt) >> 8) * (1.0 / 16777216.0); }

/** Between the h1 of the four corners around q. They are worked out together: written out one by one, this is what took compilers seconds. */
float noise(vec2 q, uint s) {
  vec2 i = floor(q), t = q - i;
  t = t * t * (3.0 - 2.0 * t);
  uvec2 a = uvec2(ivec2(i) + 65536), b = a + 1u;
  vec4 h = vec4(hashU(uvec4(a.x, b.x, a.x, b.x) ^ hashU(uvec4(a.y, a.y, b.y, b.y) ^ hashU(s))) >> 8) * (1.0 / 16777216.0);
  return mix(mix(h.x, h.y, t.x), mix(h.z, h.w, t.x), t.y);
}
float fbm(vec2 q, uint s) {
  float a = noise(q, s) * 0.55;
  q = mat2(1.6, 1.2, -1.2, 1.6) * q + 3.7;
  a += noise(q, s) * 0.28;
  q = mat2(1.6, 1.2, -1.2, 1.6) * q + 1.3;
  return a + noise(q, s) * 0.17;
}
/** Into axes turned by a, and back. */
vec2 rot(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x + s * v.y, c * v.y - s * v.x); }
vec2 unrot(vec2 v, float a) { return rot(v, -a); }

/** The picture at a point, and its average within about r px. */
vec4 pic(vec2 p) { return textureLod(uUnder, p / uSize, 0.0); }
vec4 avg(vec2 p, float r) { return textureLod(uUnder, clamp(p, vec2(0.5), uSize - 0.5) / uSize, log2(max(r, 1.0))); }
vec3 un(vec4 c) { return c.a > 0.004 ? clamp(c.rgb / c.a, 0.0, 1.0) : vec3(1.0); }
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
/** A smooth blur of radius r (mipmaps alone look blocky). */
vec4 blur(vec2 p, float r) {
  if (r < 0.7) return pic(p);
  vec4 s = avg(p, r * 0.5) * 2.0;
  for (int i = 0; i < TIMES(8); i++) {
    float a = float(i) * PI * 0.25 + 0.3;
    s += avg(p + vec2(cos(a), sin(a)) * r * (i % 2 == 0 ? 1.0 : 0.6), r * 0.5);
  }
  return s / 10.0;
}
vec3 sat(vec3 c, float k) { return clamp(mix(vec3(lum(c)), c, k), 0.0, 1.0); }
vec3 hsv(float h, float s, float v) { return v * mix(vec3(1.0), clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0), s); }
/** Ink on whatever is between it: the ground, or nothing. */
vec4 inked(float ink, float a) {
  if (uClear > 0.5) return vec4(uInk, 1.0) * (ink * a);
  return vec4(mix(uBase, uInk, ink), 1.0) * a;
}
/** Darkness with the Ink setting put through it: more ink, darker everywhere. */
float inkCurve(float d) { return pow(clamp(d, 0.0, 1.0), exp2((0.5 - uAmt) * 3.0)); }
/** Paper fibres and tooth, around 1. */
float tooth(vec2 p, uint s) { return 1.0 + (noise(p / (1.5 * uK), s) - 0.5) * 0.05 + (noise(p / (11.0 * uK), s) - 0.5) * 0.04; }
/** How strongly the picture changes at p: across and down. */
vec2 slope(vec2 p, float e) {
  float r = max(e * 0.6, 1.0);
  float a = lum(un(avg(p + vec2(-e, -e), r))), b = lum(un(avg(p + vec2(e, -e), r)));
  float c = lum(un(avg(p + vec2(-e, e), r))), d = lum(un(avg(p + vec2(e, e), r)));
  return vec2(b + d - a - c, c + d - a - b) * 0.5;
}
/**
 * Scrunched into facets about size px wide: which way the one at p leans (xy, blending into its neighbour within soft
 * px of the fold between them) and how close that fold is (z, 1 on it).
 */
vec3 facets(vec2 p, float size, float soft, uint s) {
  vec2 q = p / size + (vec2(noise(p / (size * 0.9), s), noise(p / (size * 0.9) + 31.0, s)) - 0.5) * 0.16;
  ivec2 b = ivec2(floor(q)), c1 = b, c2 = b;
  vec2 m1 = vec2(9.0), m2 = vec2(9.0);
  float d1 = 99.0, d2 = 99.0;
  for (int i = 0; i < TIMES(9); i++) {
    ivec2 id = b + ivec2(i % 3 - 1, i / 3 - 1);
    vec2 m = vec2(id) + h2(id, s);
    float d = dot(q - m, q - m);
    if (d < d1) { d2 = d1; c2 = c1; m2 = m1; d1 = d; c1 = id; m1 = m; }
    else if (d < d2) { d2 = d; c2 = id; m2 = m; }
  }
  float e = dot(q - (m1 + m2) * 0.5, normalize(m1 - m2)) * size;
  vec2 l1 = h2(c1, s ^ 7u) * 2.0 - 1.0, l2 = h2(c2, s ^ 7u) * 2.0 - 1.0;
  return vec3(mix(l1, l2, 0.5 * smoothstep(soft, 0.0, e)), smoothstep(1.5 * uK, 0.2 * uK, e) * smoothstep(0.75, 1.7, length(l1 - l2)));
}
/** Long folds with smaller and smaller ones between them, each set pulled out its own way. */
vec3 scrunch(vec2 p, float size, uint s) {
  vec2 a = rot(p, 0.5 + h1(ivec2(1, 2), s)) * vec2(0.56, 1.0), b = rot(p + 97.0, 2.1 + h1(ivec2(1, 3), s)) * vec2(0.7, 1.0), lean = vec2(0.0);
  float fold = 0.0;
  for (int i = 0; i < TIMES(3); i++) {
    vec3 k = i == 0 ? vec3(1.25, 0.16, 1.0) : i == 1 ? vec3(0.62, 0.07, 0.6) : vec3(0.27, 0.05, 0.0); // their size, how soft they are, how much their folds show
    vec3 f = facets(i == 0 ? a : i == 1 ? b : p + 31.0, size * k.x, size * k.y, i == 0 ? s : i == 1 ? s ^ 0x33u : s ^ 0x55u);
    lean += i == 0 ? unrot(f.xy, 0.5) * 0.95 : i == 1 ? unrot(f.xy, 2.1) * 0.5 : f.xy * 0.2;
    fold = max(fold, f.z * k.z);
  }
  return vec3(lean, fold);
}
`;

const TAIL = /* glsl */ `
// The mask moves with the same noise as the boil pass (shaders.ts), so a rim drawn over its edge stays on it.
float vnoise(vec2 q) { return noise(q, 0u); }
float bfbm(vec2 q) {
  float s = 0.0, amp = 1.0, norm = 0.0;
  for (int k = 0; k < TIMES(4); k++) {
    s += amp * vnoise(q);
    norm += amp;
    q = mat2(1.6, 1.2, -1.2, 1.6) * q + vec2(3.7, 1.3);
    amp *= BOIL_GAIN;
  }
  return s / norm;
}
float maskAt(vec2 p) {
  vec2 o = uBoil.zw;
  if (uBoil.y > 0.0) {
    vec2 q = p * uBoil.x + uBoilSeed;
    o += (vec2(bfbm(q), bfbm(q + 19.1)) - 0.5) * 2.0 * uBoil.y;
  }
  vec2 q = (p + o - uMove - uBox.xy) / uBox.zw;
  if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) return 0.0;
  return textureLod(uMask, q, 0.0).r;
}
void main() {
  vec2 p = gl_FragCoord.xy;
  if (uFlipH > 0.0) p.y = uFlipH - p.y;
  if (uBox.z > 0.0) {
    float m = maskAt(p);
    if (m < 0.003) discard;
    outColor = look(p) * (m * uOpacity);
  } else {
    vec4 s = pic(p), c = look(p);
    if (uClear > 0.5) c += s * (1.0 - c.a);
    outColor = mix(s, c, uMix);
  }
}`;

const BODIES: Record<Exclude<LookKind, 'plain'>, string> = {
  halftone: /* glsl */ `
/** The four inks a print is made of. */
vec4 cmyk(vec3 c) {
  c = sat(c, 1.25);
  vec3 d = 1.0 - c;
  float k = min(d.x, min(d.y, d.z));
  k = k * k * 0.95;
  return vec4(clamp((d - k) / (1.0 - k), 0.0, 1.0), k);
}
/** A screen of round dots turned by a: channel ch of the print, or (ch 4) plain darkness. Each dot is as big as the picture is dark there. */
float dots(vec2 p, float a, vec2 off, int ch) {
  vec2 q = rot(p, a) / uLen + off, b = floor(q), f = q - b;
  vec2 to = vec2(f.x < 0.5 ? -1.0 : 1.0, f.y < 0.5 ? -1.0 : 1.0);
  float aa = 0.75 / uLen, ink = 0.0;
  for (int i = 0; i < TIMES(4); i++) {
    vec2 mid = b + vec2((i & 1) == 1 ? to.x : 0.0, i > 1 ? to.y : 0.0) + 0.5;
    vec3 c = un(avg(unrot((mid - off) * uLen, a), uLen * 0.5));
    float d = inkCurve(ch == 4 ? 1.0 - lum(c) : cmyk(c)[ch]);
    float r = d < 0.75 ? sqrt(d / PI) : mix(0.4886, 0.73, (d - 0.75) * 4.0); // a dot covers d of its square
    ink = max(ink, smoothstep(aa, -aa, length(q - mid) - r) * smoothstep(0.012, 0.045, d));
  }
  return ink;
}
vec4 look(vec2 p) {
  float a = pic(p).a, ang = uAng + (rl(3) - 0.5) * 0.14;
  vec2 off = vec2(rl(1), rl(2));
  if (STYLE == 1) {
    vec3 c = vec3(0.985, 0.975, 0.945) * tooth(p, 5u);
    float t = ang - 0.7854;
    c *= mix(vec3(1.0), vec3(1.0, 0.92, 0.05), dots(p, t, off.yx, 2));
    c *= mix(vec3(1.0), vec3(0.02, 0.62, 0.90), dots(p, t + 0.2618, off, 0));
    c *= mix(vec3(1.0), vec3(0.93, 0.07, 0.53), dots(p, t + 1.309, off + 0.37, 1));
    c *= mix(vec3(1.0), vec3(0.11, 0.10, 0.12), dots(p, ang, off + 0.71, 3));
    return vec4(c, 1.0) * a;
  }
  float ink;
  if (STYLE == 2) {
    vec2 q = rot(p, ang);
    float v = q.y / uLen + off.y, b = floor(v);
    float d = inkCurve(1.0 - lum(un(avg(unrot(vec2(q.x, (b + 0.5 - off.y) * uLen), ang), uLen * 0.45))));
    float w = 0.75 / uLen;
    ink = smoothstep(w, -w, abs(v - b - 0.5) - d * 0.51) * smoothstep(0.03, 0.1, d);
  } else ink = dots(p, ang, off, 4);
  ink *= 0.95 + 0.05 * noise(p / (2.0 * uK), 3u);
  return inked(ink, a);
}`,

  bw: /* glsl */ `
vec4 look(vec2 p) {
  vec4 s = pic(p);
  float l = lum(un(s)), k = uAmt;
  l = mix(l, l * l * (3.0 - 2.0 * l), min(1.0, k * 1.3));
  l = (l - 0.5) * (0.85 + k * 1.1) + 0.5 + 0.02;
  float gr = uLen / 100.0;
  float g = (noise(p / (1.15 * uK), uLay) - 0.5) * 0.8 + (noise(p / (2.7 * uK), uLay ^ 7u) - 0.5) * 0.55;
  l += g * gr * (0.22 + 0.5 * (1.0 - abs(2.0 * clamp(l, 0.0, 1.0) - 1.0)));
  if (STYLE == 1) {
    l = 0.1 + l * 0.8;
    l *= 1.0 + (rl(1) - 0.5) * 0.2; // the projector's flicker
    vec2 e = p / uSize - 0.5;
    l *= 1.0 - 0.55 * dot(e, e);
    for (int i = 0; i < TIMES(5); i++) { // scratches down the film
      if (rl(10 + i) > 0.55) continue;
      float x = rl(20 + i) * uSize.x + (noise(vec2(p.y / (260.0 * uK), float(i)), uLay) - 0.5) * 26.0 * uK;
      float on = smoothstep(0.42, 0.5, noise(vec2(p.y / (120.0 * uK), float(i) + 9.0), uLay));
      float w = (0.5 + rl(30 + i)) * uK;
      l += (rl(40 + i) < 0.7 ? 0.5 : -0.35) * on * smoothstep(w + 0.7, w * 0.4, abs(p.x - x));
    }
    vec2 q = p / (95.0 * uK), b = floor(q), jag = (vec2(noise(p / (5.0 * uK), uLay), noise(p / (5.0 * uK) + 9.0, uLay)) - 0.5) * 9.0;
    for (int i = 0; i < TIMES(9); i++) { // dust
      ivec2 c = ivec2(b) + ivec2(i % 3 - 1, i / 3 - 1);
      float h = h1(c, uLay ^ 0x5au);
      if (h > 0.13) continue;
      vec2 d = (q - vec2(c) - h2(c, uLay ^ 0x5bu)) * 95.0 + jag;
      l += (h < 0.09 ? 0.75 : -0.5) * smoothstep(1.0, 0.0, length(d) - 1.0 - h * 45.0);
    }
  }
  l = clamp(0.04 + l * 0.94, 0.0, 1.0);
  vec3 c = vec3(l) * vec3(1.0, 0.995, 0.98);
  if (STYLE == 2) { // shadows in the ink, lights the color of paper
    vec3 deep = uInk * 0.3, pale = mix(uInk, vec3(1.0, 0.985, 0.955), 0.93);
    c = l < 0.42 ? mix(deep, uInk, smoothstep(0.0, 0.42, l)) : mix(uInk, pale, smoothstep(0.42, 1.0, l));
  }
  return vec4(c, 1.0) * s.a;
}`,

  paper: /* glsl */ `
vec4 look(vec2 p) {
  vec4 s = pic(p);
  float K = uAmt, a = s.a;
  vec3 t = texture(uPaper, (p + vec2(rl(1), rl(2)) * uPaperPx) / uPaperPx).rgb;
  float g = dot(t, vec3(1.0 / 3.0));
  vec3 c = un(s);
  float l = lum(c);
  c = mix(c, vec3(l), 0.22 * K);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.4 * K);
  float pit = clamp((1.0 - g) * 2.4, 0.0, 1.0);
  c += pit * (1.0 - l) * 0.75 * K; // ink doesn't reach the pits
  c = 0.11 * K + c * (1.0 - 0.11 * K);
  vec3 sheet = mix(vec3(1.0), t, K);
  if (STYLE >= 1) {
    // folded: creases a hand's width apart, their ink cracked, one side lit and the other in shade
    float span = (STYLE == 1 ? 430.0 : 610.0) * uK, turn = (rl(3) - 0.5) * 0.09;
    vec2 q = rot(p, turn) / span + vec2(rl(4), rl(5));
    for (int i = 0; i < TIMES(2); i++) {
      float v = i == 0 ? q.x : q.y, n = floor(v + 0.5);
      float wob = (noise(vec2((i == 0 ? q.y : q.x) * 9.0, n), 11u) - 0.5) * 5.0 * uK;
      float d = (v - n) * span + wob, side = h1(ivec2(int(n), i), 13u) < 0.5 ? -1.0 : 1.0;
      c *= 1.0 + K * 0.2 * side * sign(d) * exp(-abs(d) / (38.0 * uK));
      float crack = smoothstep(3.4 * uK, 0.3 * uK, abs(d) + noise(p / (3.0 * uK), 15u) * 3.2 * uK);
      c = mix(c, vec3(0.97), crack * K * 0.85);
    }
  }
  if (STYLE == 2) {
    // worn: the ink rubbed off in patches, and fine wrinkles
    vec3 w = scrunch(p, 190.0 * uK, uLay ^ 0x21u);
    c *= 1.0 + dot(w.xy, LIGHT) * 0.085 * K;
    c = mix(c, vec3(0.96), w.z * 0.5 * K * noise(p / (24.0 * uK), uLay ^ 0x22u));
    float rub = fbm(p / (62.0 * uK), uLay) * 0.75 + noise(p / (2.2 * uK), uLay) * 0.3;
    c = mix(c, vec3(0.965), smoothstep(0.64, 0.76, rub) * 0.8 * K);
  }
  return vec4(clamp(c, 0.0, 1.0) * sheet, 1.0) * a;
}`,

  riso: /* glsl */ `
/** How much of an ink it takes: how much of the light that ink soaks up is missing from the picture. */
float take(vec3 c, vec3 ink) { vec3 w = 1.0 - ink + 0.02; return dot(1.0 - c, w) / (w.x + w.y + w.z); }
float print(float v, vec2 p, uint s) {
  v = clamp((v - 0.06) * 1.18, 0.0, 1.0);
  float n = noise(p / (1.35 * uK), s) * 0.6 + noise(p / (2.9 * uK), s ^ 3u) * 0.4; // a fine random screen
  float g = smoothstep(n - 0.13, n + 0.13, v * 1.02);
  return mix(v, g, uAmt) * (1.0 - 0.1 * uAmt * noise(p / (26.0 * uK), s ^ 5u));
}
vec4 look(vec2 p) {
  float t = rl(1) * 6.2832, a = pic(p).a;
  vec2 o = vec2(cos(t), sin(t)) * uLen * (0.65 + 0.35 * rl(2));
  vec4 s1 = avg(p + o * 0.5, 1.2 * uK), s2 = avg(p - o * 0.5, 1.2 * uK);
  float one = print(take(un(s1), uInk) * s1.a, p, uLay ^ 0x11u), two = print(take(un(s2), uBase) * s2.a, p, uLay ^ 0x12u);
  vec3 c = vec3(0.985, 0.968, 0.93) * tooth(p, 7u);
  c *= mix(vec3(1.0), uInk, one * 0.97);
  c *= mix(vec3(1.0), uBase, two * 0.97);
  return vec4(c, 1.0) * max(a, max(s1.a, s2.a));
}`,

  photocopy: /* glsl */ `
vec4 look(vec2 p) {
  float a = pic(p).a, D = uLen / 100.0;
  float l = lum(un(avg(p, 1.2 * uK))), m = lum(un(avg(p, 7.0 * uK)));
  float v = l + (l - m) * 1.5, t = mix(0.22, 0.74, uAmt);
  float toner = noise(p / (1.25 * uK), uLay) * 0.62 + noise(p / (3.1 * uK), uLay ^ 1u) * 0.38;
  float ink = smoothstep(t + 0.085, t - 0.085, v + (toner - 0.5) * 0.42);
  // big blacks never fill evenly
  float thin = smoothstep(0.52, 0.78, fbm(p / vec2(34.0 * uK, 21.0 * uK), uLay ^ 2u) + toner * 0.18);
  ink *= 1.0 - smoothstep(0.1, 0.0, noise(p / (1.15 * uK), uLay ^ 3u) - thin * (0.3 + 0.5 * D) * smoothstep(0.62, 0.1, m)) * 0.8;
  // dirt: a grey fog, specks, a line where the roller slipped, a hair
  float fog = step(noise(p / (1.1 * uK), uLay ^ 4u), 0.035 + 0.11 * D) * D;
  ink = max(ink, fog * (0.35 + 0.65 * noise(p / (90.0 * uK), uLay ^ 5u)));
  vec2 q = p / (30.0 * uK), b = floor(q);
  for (int i = 0; i < TIMES(9); i++) {
    ivec2 c = ivec2(b) + ivec2(i % 3 - 1, i / 3 - 1);
    float h = h1(c, uLay ^ 6u);
    if (h > 0.34 * D) continue;
    vec2 d = (q - vec2(c) - h2(c, uLay ^ 8u)) * 30.0;
    float r = 0.7 + 2.6 * h1(c, uLay ^ 9u) * h1(c, uLay ^ 10u);
    ink = max(ink, smoothstep(0.9, 0.0, length(d * vec2(1.0, 0.75 + h)) - r));
  }
  for (int i = 0; i < TIMES(3); i++) {
    float y = rl(20 + i) * uSize.y + (p.x - uSize.x * 0.5) * (rl(23 + i) - 0.5) * 0.01;
    float line = smoothstep(1.6 * uK, 0.2 * uK, abs(p.y - y)) * smoothstep(0.45, 0.6, noise(vec2(p.x / (40.0 * uK), float(i)), uLay));
    if (rl(26 + i) < D * 1.1) ink = mix(ink, i == 0 ? 1.0 : 0.0, line * 0.75);
  }
  return inked(clamp(ink, 0.0, 1.0), a);
}`,

  cutpaper: /* glsl */ `
float N;
vec3 soft(vec2 p) {
  vec4 s = avg(p, uLen * 0.55) * 1.4;
  for (int i = 0; i < TIMES(4); i++) { float a = float(i) * 1.5708 + 0.5; s += avg(p + vec2(cos(a), sin(a)) * uLen * 0.8, uLen * 0.55); }
  return un(s / 5.4);
}
float level(vec3 c, vec2 p) {
  float l = lum(c);
  l = mix(l, l * l * (3.0 - 2.0 * l), 0.55);
  return clamp(l + (noise(p / (uLen * 2.2 + 16.0 * uK), uLay) - 0.5) * 0.07, 0.0, 0.999) * N; // cut by hand
}
float tone(vec2 p) { return level(soft(p), p); }
vec3 sheet(vec3 o, vec2 p, float n) {
  float y = clamp((n + 0.4) / (N - 0.35), 0.0, 1.0);
  vec3 c;
  if (STYLE == 1) c = mix(uInk, uBase, n / (N - 1.0));
  else { // flat colors: the picture's, in a few steps
    vec3 d = (o - lum(o)) * 1.45;
    vec3 st = d / 0.13;
    d = (floor(st) + smoothstep(0.38, 0.62, fract(st))) * 0.13;
    c = clamp(mix(0.07, 0.97, y) + d, 0.0, 1.0);
  }
  uint id = uint(n) + 40u;
  return c * tooth(p + n * 37.0, id) * (1.0 + (noise(p / vec2(3.0 * uK, 26.0 * uK) + n, id) - 0.5) * 0.03);
}
vec4 look(vec2 p) {
  N = floor(mix(3.0, 8.99, uAmt));
  vec3 o = soft(p);
  float t = level(o, p), n = floor(t), e = (t - n) / max(fwidth(t), 1e-4); // px in from the edge of this sheet
  e = min(e, 60.0);
  float sh = 0.0;
  for (int i = 1; i <= TIMES(3); i++) { // sheets nearer the light throw shade on the ones below
    float up = floor(tone(p + LIGHT * float(i) * 3.4 * uK)) - n;
    sh += clamp(up, 0.0, 2.0) * (i == 1 ? 0.2 : i == 2 ? 0.15 : 0.1);
  }
  vec3 c = sheet(o, p, n);
  if (n > 0.0) {
    c = mix(sheet(o, p, n - 1.0) * 0.72, c, smoothstep(-0.2, 1.2, e)); // a smooth cut
    c = mix(c, min(c * 1.12 + 0.09, 1.0), smoothstep(2.6, 0.8, e / uK) * 0.8); // the paper's thickness catches light
  }
  return vec4(c * (1.0 - min(sh, 0.6)), 1.0) * pic(p).a;
}`,

  negative: /* glsl */ `
vec4 look(vec2 p) {
  vec4 s = pic(p);
  vec3 c = un(s);
  float l = lum(c), k = uAmt * 1.6 + 0.2;
  vec3 o;
  if (STYLE == 0) {
    o = 1.0 - c;
    o = clamp((o - 0.5) * (0.6 + k) + 0.5, 0.0, 1.0);
    o = 0.03 + o * 0.95;
  } else if (STYLE == 1) { // blueprint: white lines on blue
    vec2 g = slope(p, 2.0 * uK);
    float line = smoothstep(0.07, 0.24, length(g) * (0.6 + k)), fill = pow(1.0 - lum(un(avg(p, 3.0 * uK))), 1.6) * 0.34;
    vec2 q = p / (46.0 * uK), f = abs(fract(q) - 0.5) * 46.0 * uK;
    float grid = smoothstep(1.2 * uK, 0.2, min(23.0 * uK - f.x, 23.0 * uK - f.y));
    vec3 blue = vec3(0.075, 0.235, 0.56) * (0.94 + 0.12 * fbm(p / (120.0 * uK), 3u));
    o = mix(blue, vec3(0.93, 0.96, 1.0), clamp(line * 0.95 + fill + grid * 0.13, 0.0, 1.0));
    o *= tooth(p, 9u);
  } else { // x-ray
    float i = 1.0 - lum(un(avg(p, 1.4 * uK))), soft = 1.0 - lum(un(avg(p, 4.0 * uK)));
    float v = pow(clamp(mix(i, soft, 0.35), 0.0, 1.0), 1.0 + k * 0.7);
    v += clamp(i - soft, 0.0, 1.0) * 1.2;
    o = mix(vec3(0.01, 0.03, 0.07), vec3(0.80, 0.94, 1.0), clamp(v, 0.0, 1.0));
    o += vec3(0.02, 0.05, 0.08) * soft;
  }
  return vec4(clamp(o, 0.0, 1.0), 1.0) * s.a;
}`,

  tracing: /* glsl */ `
vec4 look(vec2 p) {
  vec4 s = blur(p, uLen);
  vec3 c = un(s);
  c = mix(c, vec3(lum(c)), 0.2 + 0.25 * uAmt);
  float cloud = fbm(p / (58.0 * uK), uLay), fib = noise(p / vec2(1.8 * uK, 13.0 * uK), uLay ^ 1u) * 0.5 + noise(rot(p, 1.1) / vec2(1.8 * uK, 16.0 * uK), uLay ^ 2u) * 0.5;
  vec3 veil = vec3(0.965, 0.958, 0.935) * (0.95 + 0.07 * cloud + 0.05 * (fib - 0.5));
  c = mix(c, veil, uAmt * 0.86 + (cloud - 0.5) * 0.06);
  float sheen = smoothstep(0.62, 0.7, noise(rot(p, 0.6) / vec2(700.0 * uK, 90.0 * uK), 21u));
  c += sheen * 0.022;
  return vec4(clamp(c, 0.0, 1.0), 1.0) * s.a;
}`,

  mosaic: /* glsl */ `
float box(vec2 q, float half_, float r) { vec2 d = abs(q) - half_ + r; return length(max(d, vec2(0.0))) + min(max(d.x, d.y), 0.0) - r; }
vec3 bit(vec2 mid) { return un(avg(mid, uLen * 0.42)); }
vec4 look(vec2 p) {
  float S = uLen, R = uAmt, a = pic(p).a, px = 1.0 / S;
  uint s = uLay;
  vec2 off = vec2(rl(1), rl(2));
  vec3 o;
  if (STYLE == 0) { // tiles in grout
    vec2 q = p / S + off;
    ivec2 id = ivec2(floor(q));
    vec2 f = fract(q) - 0.5, j = h2(id, s) - 0.5;
    f = rot(f - j * 0.05, (h1(id, s ^ 2u) - 0.5) * 0.12);
    float half_ = 0.455 - h1(id, s ^ 3u) * 0.02, d = box(f, half_, 0.07);
    vec3 c = bit((vec2(id) + 0.5 - off) * S) * (1.0 + (h1(id, s ^ 4u) - 0.5) * 0.26 * R);
    float rim = smoothstep(-0.13, -0.01, d);
    vec2 n = abs(f.x) > abs(f.y) ? vec2(sign(f.x), 0.0) : vec2(0.0, sign(f.y));
    c *= 1.0 + dot(n, LIGHT) * rim * 0.62 * R; // rounded edges
    vec2 tilt = h2(id, s ^ 5u) - 0.5;
    c += max(0.0, dot(f, LIGHT) + tilt.x) * 0.2 * R + smoothstep(0.42, 0.5, tilt.y) * 0.13 * R; // glaze
    vec3 g = vec3(0.70, 0.68, 0.64) * (0.86 + 0.2 * noise(p / (2.0 * uK), 3u));
    g *= 1.0 - 0.42 * R * smoothstep(0.075, 0.0, box(f + LIGHT * 0.055, half_, 0.07));
    o = mix(g, c, smoothstep(px, -px, d));
  } else if (STYLE == 1) { // sequins: flat cups with a hole, each tilted its own way
    vec2 q = p / (S * 0.8) + off;
    ivec2 b = ivec2(floor(q));
    float top = -1.0, cov = 0.0;
    o = bit(p) * 0.34;
    for (int i = 0; i < TIMES(9); i++) {
      ivec2 id = b + ivec2(i % 3 - 1, i / 3 - 1);
      vec2 mid = vec2(id) + 0.5 + (h2(id, 5u) - 0.5) * 0.28;
      mid.x += (id.y & 1) == 0 ? 0.25 : -0.25;
      vec2 f = (q - mid) * 0.8;
      float r = length(f), pri = h1(id, 6u);
      if (r > 0.5 || pri < top) continue;
      top = pri;
      vec3 c = sat(bit((mid - off) * S * 0.8), 1.35);
      float tl = h1(id, s ^ 7u) * 6.2832, up = h1(id, s ^ 8u), an = atan(f.y, f.x);
      float facet = 0.5 + 0.5 * cos(floor(an * 1.75 + tl) * 2.4), sweep = pow(max(0.0, cos(an - tl)), 6.0) + 0.7 * pow(max(0.0, cos(an - tl + PI)), 6.0);
      c *= mix(1.0, 0.62 + 0.5 * facet + 0.35 * up, R);
      c += (sweep * smoothstep(0.1, 0.32, r) * (0.3 + 0.7 * up) + step(0.93, up) * 0.5) * R * 0.75;
      c *= 1.0 - smoothstep(0.42, 0.5, r) * 0.45 * R; // the cup's turned-down edge
      c = mix(c, o * 0.7, smoothstep(0.075 + px, 0.075 - px, r)); // the hole
      cov = smoothstep(0.5, 0.5 - px * 1.6, r);
      o = mix(o, c, cov);
    }
  } else if (STYLE == 2) { // glass beads on a thread
    vec2 q = p / S + off;
    float row = floor(q.y);
    q.x += mod(row, 2.0) * 0.5;
    ivec2 id = ivec2(floor(q));
    vec2 f = fract(q) - 0.5;
    f += (h2(id, s) - 0.5) * 0.05;
    float r = length(f * vec2(1.0, 0.98)) / 0.485;
    vec2 mid = vec2(id) + 0.5; mid.x -= mod(row, 2.0) * 0.5;
    vec3 c = sat(bit((mid - off) * S), 1.3);
    vec3 n = vec3(f / 0.485, sqrt(max(0.0, 1.0 - r * r)));
    float lit = dot(n, normalize(vec3(LIGHT, 1.1)));
    vec3 b2 = c * mix(1.0, 0.5 + 0.72 * lit, R);
    b2 += c * smoothstep(0.35, 1.0, dot(n.xy, -LIGHT)) * 0.35 * R; // light through the glass
    b2 += pow(max(0.0, dot(n, normalize(vec3(LIGHT * 0.75, 1.0)))), 34.0) * 0.95 * R;
    b2 = mix(b2, c * 0.28, smoothstep(0.24, 0.15, length(f * vec2(1.0, 1.25)) / 0.485) * 0.85);
    o = mix(c * 0.22, b2, smoothstep(1.0, 1.0 - 2.4 * px, r));
  } else if (STYLE == 3) { // cross-stitch on cloth
    vec2 q = p / S;
    ivec2 id = ivec2(floor(q));
    vec2 f = fract(q) - 0.5;
    vec3 c = sat(bit((vec2(id) + 0.5) * S), 1.15) * (0.94 + 0.12 * h1(id, s));
    vec2 w = abs(fract(q * 4.0) - 0.5);
    vec3 cloth = vec3(0.93, 0.905, 0.85) * (0.86 + 0.16 * smoothstep(0.1, 0.4, max(w.x, w.y)) + 0.05 * noise(p / uK, 4u));
    cloth *= 1.0 - 0.45 * smoothstep(0.42, 0.5, max(abs(f.x), abs(f.y))) * smoothstep(0.42, 0.5, min(abs(f.x), abs(f.y))); // the holes
    float wob = (h1(id, s ^ 1u) - 0.5) * 0.05;
    o = cloth;
    for (int i = 0; i < TIMES(2); i++) { // one leg, then the other over it
      vec2 g = i == 0 ? vec2(f.x + f.y, f.x - f.y) : vec2(f.x - f.y, f.x + f.y);
      g *= 0.7071; g.y += wob;
      float half_ = 0.145, d = max(abs(g.y) - half_, abs(g.x) - 0.60), sh = max(abs(g.y + 0.03) - half_ - 0.03, abs(g.x) - 0.62);
      o *= 1.0 - 0.4 * R * smoothstep(0.05, -0.02, sh);
      float round_ = 1.0 - pow(abs(g.y) / half_, 2.0), twist = 0.5 + 0.5 * sin((g.x * 26.0 + g.y * 20.0) * (i == 0 ? 1.0 : -1.0));
      vec3 t = c * mix(1.0, 0.58 + 0.5 * round_ + 0.16 * twist, R);
      t += max(0.0, dot(vec2(0.0, g.y) / half_, vec2(0.0, -0.6))) * 0.12 * R;
      o = mix(o, t, smoothstep(px, -px, d));
    }
  } else if (STYLE == 4) { // knit: rows of Vs
    vec2 q = p / vec2(S, S * 0.78);
    o = vec3(0.0);
    vec3 dark = bit(p) * 0.3;
    o = dark;
    for (int i = -1; i <= TIMES(1); i++) {
      float row = floor(q.y) + float(i);
      ivec2 id = ivec2(int(floor(q.x)), int(row));
      vec2 f = vec2(fract(q.x) - 0.5, (q.y - row - 0.5) * 0.78);
      float side = f.x < 0.0 ? -1.0 : 1.0;
      vec2 g = vec2(abs(f.x) - 0.245, f.y);
      g = rot(g, 0.46); // each leg leans out at the top
      float r = length(g / vec2(0.2, 0.56));
      vec3 c = sat(bit((vec2(id) + 0.5) * vec2(S, S * 0.78)), 1.1) * (0.95 + 0.1 * h1(id, s));
      float yarn = 0.5 + 0.5 * sin((g.y * 34.0 - g.x * 26.0));
      vec3 t = c * mix(1.0, 0.5 + 0.55 * sqrt(max(0.0, 1.0 - r * r)) + 0.13 * yarn, R);
      t += max(0.0, -g.x * side / 0.2 * 0.6) * 0.06 * R;
      t += (noise(p / (1.2 * uK), s) - 0.5) * 0.06;
      o = mix(o, t, smoothstep(1.0, 1.0 - 4.5 * px, r));
    }
  } else { // toy bricks
    vec2 q = p / S;
    ivec2 id = ivec2(floor(q));
    vec2 f = fract(q) - 0.5;
    vec3 c = bit((vec2(id) + 0.5) * S);
    c = sat(c, 1.25) * (0.97 + 0.06 * h1(id, s));
    o = c;
    float e = 0.5 - max(abs(f.x), abs(f.y));
    vec2 n = abs(f.x) > abs(f.y) ? vec2(sign(f.x), 0.0) : vec2(0.0, sign(f.y));
    o *= 1.0 + dot(n, LIGHT) * smoothstep(0.045 + px, 0.0, e) * 0.75 * R;
    float r = length(f), rs = length(f + LIGHT * 0.075);
    o *= 1.0 - 0.42 * R * smoothstep(0.36, 0.27, rs) * smoothstep(0.29, 0.31, r); // the stud's shadow
    float stud = smoothstep(0.30 + px, 0.30 - px, r);
    vec3 t = c * (1.0 + 0.07 * R);
    t *= 1.0 + dot(normalize(f + 1e-4), LIGHT) * smoothstep(0.235, 0.29, r) * 0.55 * R;
    t += smoothstep(0.045, 0.0, abs(r - 0.2)) * max(0.0, dot(normalize(f + 1e-4), LIGHT)) * 0.12 * R;
    o = mix(o, t, stud);
  }
  return vec4(clamp(o, 0.0, 1.0), 1.0) * a;
}`,

  misprint: /* glsl */ `
/** One plate: what it leaves of the light, where it was put down (1 = no ink). */
vec2 plate(vec2 p, int ch) { vec4 s = pic(p); return vec2(1.0 - s.a * (1.0 - un(s)[ch]), s.a); }
vec4 look(vec2 p) {
  vec4 s = pic(p);
  float t = rl(1) * 6.2832;
  vec2 A, B, C;
  if (STYLE == 1) { A = vec2(uLen, (rl(2) - 0.5) * uLen * 0.3); B = C = -A; }
  else {
    A = vec2(cos(t), sin(t)) * uLen * (0.7 + 0.5 * rl(2));
    B = vec2(cos(t + 2.4), sin(t + 2.4)) * uLen * (0.5 + 0.6 * rl(3));
    C = vec2(cos(t + 4.1), sin(t + 4.1)) * uLen * (0.4 + 0.5 * rl(4));
  }
  vec2 r = plate(p + A, 0), g = plate(p + B, 1), b = plate(p + C, 2);
  vec3 c = vec3(r.x, g.x, b.x);
  if (STYLE == 0) {
    c = 1.0 - (1.0 - c) * (1.0 - 0.09 * vec3(noise(p / (1.6 * uK), 1u), noise(p / (1.6 * uK), 2u), noise(p / (1.6 * uK), 3u)));
    c *= vec3(0.995, 0.99, 0.97);
  }
  float a = max(r.y, max(g.y, b.y));
  return mix(s, vec4(c, 1.0) * a, uAmt);
}`,

  gel: /* glsl */ `
vec4 look(vec2 p) {
  vec4 s = pic(p);
  vec3 c = un(s), one = max(uInk, vec3(0.05)), two = max(uBase, vec3(0.05));
  vec2 q = (p - uArea.xy) / uArea.zw - 0.5;
  float gloss = 0.0;
  if (STYLE == 0) {
    c = mix(c, c * one + one * 0.05, uAmt);
    gloss = smoothstep(0.05, 0.0, abs(q.x + q.y * 0.45 + 0.16) - 0.045) + 0.5 * smoothstep(0.03, 0.0, abs(q.x + q.y * 0.45 + 0.02) - 0.008);
  } else { // two sheets, overlapping in the middle
    float d = q.x * 0.55 + q.y * 0.83 + (noise(vec2(q.x * 3.0, 1.0), 3u) - 0.5) * 0.02, w = 1.0 / max(uArea.z, uArea.w);
    float a = smoothstep(0.085 + w, 0.085 - w, d), b = smoothstep(-0.085 - w, -0.085 + w, d);
    c *= mix(vec3(1.0), one, uAmt * a) * mix(vec3(1.0), two, uAmt * b);
    c += (one * a + two * b) * 0.035 * uAmt;
    gloss = smoothstep(2.2 * w, 0.4 * w, abs(d - 0.085)) * 1.6 + smoothstep(2.2 * w, 0.4 * w, abs(d + 0.085)) * 1.6; // cut edges catch the light
  }
  c += gloss * 0.055 * uAmt * (0.4 + 0.6 * lum(c));
  return vec4(clamp(c, 0.0, 1.0), 1.0) * s.a;
}`,

  engrave: /* glsl */ `
/** One set of lines turned by a, as wide as w says (0..1), drawn by a slightly unsteady hand. */
float lines(vec2 p, float a, float w, float ph) {
  vec2 q = rot(p, a);
  q.y += (noise(vec2(q.x / (70.0 * uK), q.y / (30.0 * uK)), uLay) - 0.5) * uLen * 0.4;
  float v = q.y / uLen + ph, aa = 0.75 / uLen;
  w *= 0.9 + 0.2 * noise(q / vec2(9.0 * uK, uLen), uLay ^ 1u);
  return smoothstep(aa, -aa, abs(fract(v) - 0.5) - w * 0.5) * smoothstep(0.02, 0.09, w);
}
vec4 look(vec2 p) {
  float a = pic(p).a, ink, ph = rl(1);
  float d = inkCurve(1.0 - lum(un(avg(p, uLen * 0.33))));
  if (STYLE == 0) ink = lines(p, uAng, d * 0.98, ph);
  else if (STYLE == 1) {
    ink = lines(p, uAng, smoothstep(0.08, 0.9, d) * 0.62, ph);
    ink = max(ink, lines(p, uAng + 1.5708, smoothstep(0.34, 1.0, d) * 0.62, ph + 0.3));
    ink = max(ink, lines(p, uAng + 0.7854, smoothstep(0.56, 1.05, d) * 0.62, ph + 0.6));
    ink = max(ink, lines(p, uAng - 0.7854, smoothstep(0.76, 1.1, d) * 0.7, ph + 0.8));
  } else { // each line shakes more where the picture is darker
    vec2 q = rot(p, uAng);
    float v = q.y / uLen + ph, b = floor(v), aa = 0.8 / uLen;
    ink = 0.0;
    for (int i = -1; i <= TIMES(1); i++) {
      float n = b + float(i), y = (n + 0.5 - ph) * uLen;
      float t = inkCurve(1.0 - lum(un(avg(unrot(vec2(q.x, y), uAng), uLen * 0.4))));
      float f = 6.2832 / (uLen * 0.62), A = t * 0.62, x = q.x * f + h1(ivec2(int(n), 3), uLay) * 6.28;
      float dy = (v - n - 0.5) - A * sin(x), sl = A * uLen * f * cos(x);
      float w = 0.055 + 0.075 * t;
      ink = max(ink, smoothstep(aa, -aa, abs(dy) / sqrt(1.0 + sl * sl) - w));
    }
  }
  return inked(ink, a);
}`,

  pencil: /* glsl */ `
float outline(vec2 p, float e) { return length(slope(p, e)) * 1.35; }
/** Pencil strokes side by side, leaning by a: more of them, and firmer, where it is darker. */
float hatch(vec2 p, float a, float d, uint s) {
  vec2 q = rot(p, a);
  q.y += (noise(q / (130.0 * uK), s) - 0.5) * 14.0 * uK;
  float n = noise(vec2(q.x / (uLen * 15.0 + 20.0 * uK), q.y / (uLen * 0.85)), s) * 0.7 + noise(vec2(q.x / (uLen * 6.0), q.y / (uLen * 0.42)), s ^ 1u) * 0.3;
  return smoothstep(-0.02, 0.26, d - n * 0.92) * (0.55 + 0.45 * d);
}
vec4 look(vec2 p) {
  float a = pic(p).a, w = 3.4 * uK;
  vec2 j1 = (vec2(noise(p / (46.0 * uK), uLay), noise(p / (46.0 * uK) + 7.0, uLay)) - 0.5) * w * 1.6;
  vec2 j2 = (vec2(noise(p / (38.0 * uK) + 21.0, uLay), noise(p / (38.0 * uK) + 33.0, uLay)) - 0.5) * w * 2.6;
  float e = max(1.6 * uK, uLen * 0.8);
  float o1 = outline(p + j1, e), o2 = outline(p + j2, e);
  vec3 c0 = un(avg(p, 2.0 * uK));
  float d = 1.0 - lum(c0), g = noise(p / (1.35 * uK), 3u) * 0.65 + noise(p / (3.0 * uK), 4u) * 0.35;
  float sh = clamp(uAmt * 1.9 * d, 0.0, 1.15), ink;
  vec3 base = vec3(0.985, 0.978, 0.955) * tooth(p, 6u);
  if (STYLE == 1) { // a pen: crisp lines, solid blacks
    ink = max(smoothstep(0.12, 0.19, o1), smoothstep(0.19, 0.25, o2) * 0.9);
    float t = 1.0 - lum(un(avg(p, 3.0 * uK)));
    ink = max(ink, smoothstep(0.80, 0.86, t + (uAmt - 0.5) * 0.35));
    vec2 q = rot(p, 0.7);
    float v = q.y / (uLen * 2.6 + 3.0 * uK) + (noise(q / (60.0 * uK), uLay) - 0.5) * 0.5;
    ink = max(ink, smoothstep(0.13, 0.06, abs(fract(v) - 0.5)) * smoothstep(0.52, 0.6, t + (uAmt - 0.5) * 0.5 + (noise(q / vec2(30.0 * uK, 9.0 * uK), uLay) - 0.5) * 0.2));
    if (uClear > 0.5) return inked(ink, a);
    return vec4(mix(uBase * tooth(p, 6u), uInk, ink), 1.0) * a;
  }
  float line = max(smoothstep(0.045, 0.30, o1), smoothstep(0.09, 0.42, o2) * 0.7);
  float s1 = hatch(p, 0.72, sh, uLay), s2 = hatch(p, -0.35, sh - 0.42, uLay ^ 9u);
  if (STYLE == 2) { // color pencil
    vec3 hue = sat(c0, 1.5);
    vec3 c = base;
    float cov = clamp(hatch(p, 0.72, clamp(0.30 + uAmt * 0.75 + d * 0.35, 0.0, 1.2), uLay) * (0.62 + 0.6 * g), 0.0, 1.0);
    c = mix(c, c * (0.12 + 0.9 * hue), cov);
    c = mix(c, c * hue, s2 * 0.6 * (0.5 + g));
    c = mix(c, hue * 0.32, line * (0.45 + 0.6 * g) * 0.85);
    return vec4(clamp(c, 0.0, 1.0), 1.0) * a;
  }
  ink = clamp(line * 0.95 + s1 * 0.62 + s2 * 0.45, 0.0, 1.0);
  ink = clamp(ink * (0.45 + 0.95 * g), 0.0, 0.94); // the paper's tooth
  if (uClear > 0.5) return inked(ink, a);
  return vec4(mix(uBase * tooth(p, 6u), mix(uInk, vec3(0.17, 0.17, 0.19), step(lum(uInk), 0.02)), ink), 1.0) * a;
}`,

  paint: /* glsl */ `
/** One stroke of a loaded brush at q (along, across; 1 = its ends): how much paint is there (x) and how thick (y). */
vec2 dab(vec2 q, float n, uint s) {
  if (abs(q.y) > 1.0 || abs(q.x) > 1.3) return vec2(0.0);
  float br = noise(vec2(q.y * 6.0 + 0.6 * sin(q.x * 2.0 + n), n), s) * 0.62 + noise(vec2(q.y * 17.0 + 5.0, n), s ^ 1u) * 0.38; // bristles
  float side = noise(vec2(q.x * 2.5, n + 9.0), s) * 0.16; // the edges waver
  float end = (0.93 + 0.13 * noise(vec2(q.y * 3.0, n), s ^ 2u)) * sqrt(max(0.05, 1.0 - 0.62 * q.y * q.y)), x = q.x / end; // rounded ends
  float in_ = smoothstep(1.0, 0.86, abs(x)) * smoothstep(1.0 - side, 0.82 - side, abs(q.y));
  float thick = 0.34 + 0.3 * br + 0.14 * x + 0.12 * smoothstep(0.55, 0.85, abs(q.y)) + 0.2 * smoothstep(0.62, 0.92, x);
  return vec2(in_, thick);
}
vec4 look(vec2 p) {
  float a = pic(p).a;
  vec3 col = un(avg(p, uLen * 0.5));
  float h = 0.35, hl = 0.35; // how thick the paint is here, and a step toward the light
  vec2 p2 = p + LIGHT * 1.6 * uK;
  for (int L = 0; L < TIMES(2); L++) {
    float S = uLen * (L == 0 ? 1.3 : 0.84);
    uint s = uLay * 3u + uint(L) + 50u;
    vec2 o = vec2(h1(ivec2(L, 1), s), h1(ivec2(L, 2), s));
    ivec2 b = ivec2(floor(p / S + o));
    for (int i = 0; i < TIMES(9); i++) {
      ivec2 id = b + ivec2(i % 3 - 1, i / 3 - 1);
      vec2 j = h2(id, s);
      vec2 mid = (vec2(id) - o + 0.5 + (j - 0.5) * 0.8) * S;
      vec4 m = avg(mid, S * 0.4);
      vec3 c = un(m);
      float l0 = lum(c);
      vec2 g = vec2(lum(un(avg(mid + vec2(S * 0.6, 0.0), S * 0.5))) - l0, lum(un(avg(mid + vec2(0.0, S * 0.6), S * 0.5))) - l0);
      float edge = smoothstep(0.02, 0.09, length(g));
      if (L == 1 && h1(id, s ^ 4u) > 0.42 + 0.58 * edge) continue; // smaller strokes where there is more to see
      // strokes follow the edges in the picture; where it is flat, they drift
      float ang = mix(noise(mid / (S * 11.0), 9u) * 7.0, atan(g.x, -g.y), edge) + (j.x - 0.5) * 0.45;
      vec2 r = vec2(S * (0.96 + 0.34 * j.y), S * (L == 0 ? 0.52 : 0.4));
      c = clamp(c * (0.95 + 0.1 * h1(id, s ^ 5u)) + (vec3(h1(id, s ^ 6u), h1(id, s ^ 7u), h1(id, s ^ 8u)) - 0.5) * 0.045, 0.0, 1.0);
      float n = float(id.x * 7 + id.y * 13);
      vec2 d, dl;
      for (int k = 0; k < TIMES(2); k++) { dl = dab(rot((k == 0 ? p : p2) - mid, ang) / r, n, s); if (k == 0) d = dl; }
      col = mix(col, c * (0.95 + 0.1 * d.y), d.x);
      h = mix(h, d.y + 0.12 * float(L), d.x);
      hl = mix(hl, dl.y + 0.12 * float(L), dl.x);
    }
  }
  float lit = (h - hl) * uAmt * 2.0; // a side that faces the light
  col = clamp(col * (1.0 + clamp(lit, -0.42, 0.34)), 0.0, 1.0);
  col += pow(clamp(lit * 1.6, 0.0, 1.0), 2.0) * 0.3;
  return vec4(clamp(col, 0.0, 1.0), 1.0) * a;
}`,

  crayon: /* glsl */ `
vec4 look(vec2 p) {
  float a = pic(p).a;
  vec3 c = vec3(0.985, 0.976, 0.95) * tooth(p, 6u);
  float g = noise(p / (1.7 * uK), 21u) * 0.55 + noise(p / (3.6 * uK), 22u) * 0.45; // the paper's tooth
  for (int i = 0; i < TIMES(2); i++) { // colored in twice, the second time across and lighter
    float an = uAng + (i == 0 ? 0.0 : 1.15) + (rl(2 + i) - 0.5) * 0.22;
    vec2 q = rot(p, an);
    q.y += (noise(vec2(q.x / (90.0 * uK), q.y / (60.0 * uK)), uLay + uint(i)) - 0.5) * uLen * 1.5;
    float v = q.y / uLen + rl(5 + i), b = floor(v), f = abs(v - b - 0.5) * 2.0;
    vec2 mid = vec2(q.x, q.y + (b + 0.5 - v) * uLen);
    mid.x = (floor(mid.x / (uLen * 1.6)) + 0.5) * uLen * 1.6; // a stroke changes color only now and then
    vec3 o = un(avg(unrot(mid, an), uLen * 0.7)), near = un(avg(p, uLen * 0.3));
    o = sat(mix(near, o, 0.45), 1.45);
    float press = 0.18 + 1.0 * uAmt + (1.0 - lum(o)) * 0.3 + (h1(ivec2(int(b), i), uLay) - 0.5) * 0.3;
    press -= f * f * 0.42 + (i == 1 ? 0.42 : 0.0);
    float wax = smoothstep(-0.16, 0.3, press - g * 0.98);
    wax *= 0.88 + 0.12 * noise(vec2(q.x / (uLen * 2.5), q.y / (1.4 * uK)), uLay ^ 5u); // drag lines
    c = mix(c, o * (0.94 + 0.1 * g), wax * 0.96);
  }
  return vec4(clamp(c, 0.0, 1.0), 1.0) * a;
}`,

  strips: /* glsl */ `
vec4 look(vec2 p) {
  float S = uLen, E = max(1.0, 1.5 * uK);
  vec2 off = vec2(rl(1), rl(2));
  if (STYLE == 2) { // squares, each knocked out of place
    vec2 q = rot(p, uAng) / S + off;
    ivec2 b = ivec2(floor(q));
    float top = -1.0, sh = 0.0;
    vec4 o = pic(p);
    o.rgb *= 0.55;
    for (int pass = 0; pass < TIMES(2); pass++) for (int i = 0; i < TIMES(9); i++) {
      ivec2 id = b + ivec2(i % 3 - 1, i / 3 - 1);
      float pri = h1(id, uLay ^ 1u);
      vec2 j = (h2(id, uLay ^ 2u) - 0.5) * uAmt * 0.62;
      float t = (h1(id, uLay ^ 3u) - 0.5) * uAmt * 0.42;
      vec2 mid = vec2(id) + 0.5, f = rot(q - mid - j, t);
      float d = max(abs(f.x), abs(f.y));
      if (pass == 0) {
        if (d > 0.5 || pri < top) continue;
        top = pri;
        o = pic(unrot((mid + f - off) * S, uAng));
        float e = (0.5 - d) * S;
        o.rgb = mix(o.rgb, vec3(0.98) * o.a, smoothstep(E, E * 0.35, e) * 0.85);
      } else if (pri > top) { // the pieces above throw a shadow
        vec2 g = rot(q + LIGHT * 5.0 * uK / S - mid - j, t);
        sh = max(sh, smoothstep(0.5 + 4.0 * uK / S, 0.5 - 4.0 * uK / S, max(abs(g.x), abs(g.y))));
      }
    }
    return vec4(o.rgb * (1.0 - 0.36 * sh), o.a);
  }
  vec2 q = rot(p, uAng);
  float v = q.y / S + off.y, wob = (h1(ivec2(int(floor(v + 0.5)), 4), uLay) - 0.5) * 0.24;
  float cut = floor(v + 0.5) + wob, b = v < cut ? floor(v + 0.5) - 1.0 : floor(v + 0.5); // uneven widths
  float e = abs(v - cut) * S;
  ivec2 id = ivec2(int(b), 1);
  float x = (h1(id, uLay ^ 5u) * 2.0 - 1.0) * uAmt * S * 1.4;
  vec4 s = pic(unrot(vec2(q.x + x, q.y), uAng));
  if (STYLE == 1 && (int(b) & 1) == 0) {
    float l = lum(un(s));
    l = mix(l, l * l * (3.0 - 2.0 * l), 0.7) + (noise(p / (1.3 * uK), uLay) - 0.5) * 0.14;
    s.rgb = vec3(clamp(l, 0.0, 1.0)) * s.a;
  }
  bool over = h1(id, uLay ^ 6u) > h1(ivec2(int(v < cut ? b + 1.0 : b - 1.0), 1), uLay ^ 6u);
  if (over) s.rgb = mix(s.rgb, vec3(0.98) * s.a, smoothstep(E, E * 0.35, e) * 0.9);
  else s.rgb *= 1.0 - 0.42 * exp(-e / (4.5 * uK));
  return s;
}`,

  drag: /* glsl */ `
float wave(float t, uint s) { return (noise(vec2(t, 0.5), s) - 0.5) * 2.0; }
vec2 pull(vec2 q) {
  float y = q.y / uLen;
  float x = wave(y, uLay) + 0.45 * wave(y * 2.3 + 5.0, uLay ^ 1u);
  x = sign(x) * pow(abs(x), 1.25);
  return vec2(x * 0.72, wave(y * 1.15 + 11.0, uLay ^ 2u) * 0.62) * uAmt * uLen;
}
vec4 look(vec2 p) {
  vec2 q = rot(p, uAng), d = pull(q);
  float speed = abs(pull(q + vec2(0.0, 2.0)).x - d.x) * 0.5; // colors part where it was pulled fast
  vec2 o = vec2(min(speed * 2.2, 6.0) * uK, 0.0);
  vec2 at = q + d;
  vec4 r = pic(unrot(at + o, uAng)), g = pic(unrot(at, uAng)), b = pic(unrot(at - o, uAng));
  vec4 c = vec4(r.r, g.g, b.b, max(g.a, max(r.a, b.a)));
  c.rgb *= 1.0 - 0.05 * min(1.0, speed) * step(0.5, fract(q.y / (3.0 * uK)));
  return c;
}`,

  zoom: /* glsl */ `
vec4 look(vec2 p) {
  float z = 1.0 + uAmt * 3.0;
  vec2 mid = uArea.xy + uArea.zw * 0.5, q = (p - mid) / (uArea.zw * 0.5);
  float r = length(q);
  if (STYLE == 0) return pic(uAnchor + (p - uAnchor) / z);
  z = mix(z, 1.0, 0.8 * pow(clamp(r, 0.0, 1.0), 3.5)); // a lens lets go at its rim
  vec4 c = pic(uAnchor + (p - uAnchor) / z);
  vec2 h = q - LIGHT * 0.62;
  float shine = smoothstep(0.42, 0.0, length(rot(h, 0.93) * vec2(1.0, 2.1)));
  c.rgb += c.a * shine * 0.2;
  c.rgb *= 1.0 - 0.38 * smoothstep(0.72, 1.02, r);
  return c;
}`,

  crumple: /* glsl */ `
vec4 look(vec2 p) {
  vec3 f = scrunch(p, uLen, uLay);
  vec2 o = f.xy * uLen * 0.055 * uAmt; // the picture bends over the folds
  vec4 s = pic(p + o);
  vec3 c = un(s);
  float lit = dot(f.xy, LIGHT);
  c *= 1.0 + clamp(lit * 0.42, -0.6, 0.4) * uAmt;
  c += max(0.0, lit) * 0.075 * uAmt;
  c = mix(c, vec3(0.97), f.z * (0.2 + 0.6 * noise(p / (9.0 * uK), 3u)) * uAmt); // ink cracked along them
  return vec4(clamp(c, 0.0, 1.0), 1.0) * s.a;
}`,

  glitter: /* glsl */ `
vec3 metal(int style, float t, float hue) {
  if (style == 1) return mix(vec3(0.46, 0.27, 0.05), vec3(1.0, 0.86, 0.46), t);
  if (style == 2) return mix(vec3(0.36, 0.38, 0.43), vec3(0.97, 0.98, 1.0), t);
  return hsv(hue, 0.62, 0.45 + 0.6 * t);
}
vec4 look(vec2 p) {
  vec4 s = pic(p);
  vec3 under = un(s);
  // flakes too small to see fill the gaps: the glue between them is never bare
  float dust = noise(p / (1.2 * uK), uLay) * 0.7 + 0.45, l = lum(under);
  vec3 o = STYLE == 0 ? sat(under, 1.3) * dust : metal(STYLE, 0.18 + 0.5 * l * dust, noise(p / (40.0 * uK), 5u) + 0.2);
  o = mix(under, o, min(1.0, uAmt * 1.5));
  float glow = 0.0;
  for (int L = 0; L < TIMES(2); L++) {
    float S = uLen * (L == 0 ? 0.92 : 0.7);
    vec2 q = p / S + float(L) * 0.41;
    ivec2 b = ivec2(floor(q));
    for (int i = 0; i < TIMES(9); i++) {
      ivec2 id = b + ivec2(i % 3 - 1, i / 3 - 1);
      uint k = 60u + uint(L);
      if (h1(id, k) > uAmt * 1.15) continue;
      vec2 mid = vec2(id) + 0.5 + (h2(id, k ^ 9u) - 0.5) * 0.8, d = rot(q - mid, h1(id, k ^ 3u) * 3.0);
      float size = 0.34 + 0.2 * h1(id, k ^ 4u);
      float hex = max(abs(d.x) * 0.866 + abs(d.y) * 0.5, abs(d.y));
      float tilt = h1(id, uLay ^ (k * 13u)), shine = pow(tilt, 2.4);
      if (tilt > 0.955) glow += exp(-length(q - mid) * 3.1) + 0.7 * (exp(-abs(d.x) * 13.0 - abs(d.y) * 2.6) + exp(-abs(d.y) * 13.0 - abs(d.x) * 2.6)); // a glint
      if (hex > size) continue;
      vec3 c = STYLE == 0 ? sat(un(avg(mid * S - float(L) * 0.41 * S, S * 0.5)), 1.4) * (0.5 + 1.15 * shine) + shine * 0.35
        : metal(STYLE, (0.2 + 1.0 * shine) * (0.5 + 0.75 * l), h1(id, k ^ 6u) * 0.35 + tilt);
      o = mix(o, c, smoothstep(size, size - 1.3 / S, hex));
    }
  }
  o += glow * 0.75;
  return vec4(clamp(o, 0.0, 1.0), 1.0) * s.a;
}`,

  foil: /* glsl */ `
vec3 ramp(vec3 a, vec3 b, vec3 c, float t) { return t < 0.55 ? mix(a, b, t / 0.55) : mix(b, c, (t - 0.55) / 0.45); }
vec4 look(vec2 p) {
  vec4 s = pic(p);
  float l = lum(un(avg(p, 2.6 * uK)));
  vec3 f = scrunch(p, uLen, 90u);
  vec2 g = slope(p, 3.2 * uK); // the picture is pressed into it
  g *= smoothstep(0.02, 0.09, length(g));
  vec2 n = f.xy * 0.62 - g * 2.3;
  float swirl = fbm(p / (uLen * 3.2), 92u) * 5.0 + float(uLay % 16u) * 1.7;
  float e = 0.5 + 0.5 * sin(n.x * 3.1 + n.y * 4.0 + swirl); // what it reflects
  e = mix(0.52, e, 0.35 + 0.65 * uAmt);
  float spec = pow(clamp(0.5 + 0.5 * sin(n.x * 5.0 - n.y * 3.3 + swirl * 1.7), 0.0, 1.0), 14.0) * uAmt;
  float t = clamp(e * 0.72 + (l - 0.5) * 0.62 + 0.13, 0.0, 1.0);
  vec3 c;
  if (STYLE == 0) c = ramp(vec3(0.30, 0.16, 0.02), vec3(0.84, 0.60, 0.17), vec3(1.0, 0.94, 0.66), t);
  else if (STYLE == 1) c = ramp(vec3(0.20, 0.22, 0.26), vec3(0.67, 0.70, 0.75), vec3(0.99, 0.99, 1.0), t);
  else if (STYLE == 2) c = ramp(vec3(0.33, 0.13, 0.11), vec3(0.87, 0.57, 0.50), vec3(1.0, 0.90, 0.85), t);
  else c = mix(hsv(fract(n.x * 0.42 + n.y * 0.33 + swirl * 0.21 + p.y / (uLen * 9.0)), 0.55, 0.55 + 0.6 * t), vec3(1.0), smoothstep(0.75, 1.0, t) * 0.5);
  c += spec * 0.55;
  c += f.z * 0.14 * uAmt;
  return vec4(clamp(c, 0.0, 1.0), 1.0) * s.a;
}`,

  reveal: /* glsl */ `vec4 look(vec2 p) { return pic(p); }`, // uUnder is the picture as it was before the one that is cut

  lift: /* glsl */ `
vec4 look(vec2 p) {
  vec2 q = (uBack * vec3(p, 1.0)).xy;
  if (q.x < 0.0 || q.y < 0.0 || q.x > uSize.x || q.y > uSize.y) return vec4(0.0);
  return pic(q);
}`,
};

export const LOOK_UNIFORMS = ['uUnder', 'uMask', 'uPaper', 'uSize', 'uBox', 'uArea', 'uMove', 'uBoil', 'uBoilSeed', 'uFlipH', 'uAmt', 'uLen', 'uAng', 'uK', 'uOpacity', 'uMix',
  'uClear', 'uPaperPx', 'uLay', 'uInk', 'uBase', 'uAnchor', 'uBack'];

/** A look in one of its styles, as numbered in LOOKS: what there is a program for. */
export type LookProgram = `${LookKind}:${number}`;
export const lookProgram = ({ kind, style }: Pick<Look, 'kind' | 'style'>): LookProgram => `${kind}:${Math.max(0, LOOKS[kind].styles?.findIndex(([id]) => id === style) ?? 0)}`;

/**
 * The program of a look in one of its styles (as numbered in LOOKS): all of them in one took compilers up to 8 seconds.
 * `gain`: the boil noise's gain per octave (BOIL.fbmGain), so the mask wobbles exactly like the boil pass.
 */
export function lookFragment(kind: Exclude<LookKind, 'plain'>, gain: number, style = 0): string {
  return `${HEAD.replace('\n', `\n#define STYLE ${style}\n`)}\n${BODIES[kind]}\n${TAIL.replace('BOIL_GAIN', Number.isInteger(gain) ? gain.toFixed(1) : String(gain))}`;
}
