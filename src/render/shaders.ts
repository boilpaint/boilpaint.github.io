import { modernBoil, planOf, SPARK_SHAPES, spread, type Modern, type Move } from '../model/boils';
import type { BoilSetting } from '../model/types';

/**
 * Coordinates: every canvas-sized render target stores canvas row y at texel row y (top-down),
 * matching textures uploaded without FLIP_Y. So in passes drawn into a canvas-sized target,
 * gl_FragCoord.xy is the canvas pixel position (pixel centers at +0.5).
 */

/** Full-target triangle driven by gl_VertexID (no buffers). */
export const FULLSCREEN_VS = /* glsl */ `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Artboard quad: corner (0..1)² → canvas px → clip via uToClip. Draw as a 4-vertex TRIANGLE_STRIP. */
export const QUAD_VS = /* glsl */ `#version 300 es
uniform vec2 uCanvasSize;
uniform mat3 uToClip;
out vec2 vUV;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vUV = c;
  vec3 p = uToClip * vec3(c * uCanvasSize, 1.0);
  gl_Position = vec4(p.xy, 0.0, 1.0);
}`;

/**
 * The artboard, multiplied by the paper tile (uPaperK = 0: no paper), then Print & scan (uScanK = 0: off):
 * printed tones (lifted blacks, a little less color, a gentle S-curve, ink thin in the paper's pits) and, when
 * uSheetOn, the whole sheet shifted and tilted (uSheet = cos, sin, dx, dy) over a darker scanner bed (uBed), with a
 * soft shadow along the sheet's edge when uEdge > 0 (its width in canvas px). With uFill the bed never shows: the
 * picture carries on past the sheet's edge, mirrored, and the paper and the tape (uTapeM: its margin) go on with it.
 */
export const QUAD_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform sampler2D uPaper;
uniform float uPaperK;
uniform vec2 uCanvasSize;
uniform vec2 uPaperOff;
uniform float uPaperSize;
uniform float uScanK;
uniform vec4 uSheet;
uniform float uSheetOn;
uniform float uEdge;
uniform float uFill;
uniform vec3 uBed;
uniform sampler2D uDust; // dust and hairs on the glass (fixed; over everything)
uniform float uDustOn;
uniform sampler2D uTape; // tape on the sheet's corners (moves with the sheet)
uniform float uTapeOn;
uniform float uTapeM;
in vec2 vUV;
out vec4 outColor;
void main() {
  vec2 px = vUV * uCanvasSize;
  vec2 src = px;
  if (uSheetOn > 0.5) {
    vec2 ctr = uCanvasSize * 0.5;
    vec2 d = px - ctr - uSheet.zw;
    src = ctr + vec2(uSheet.x * d.x + uSheet.y * d.y, -uSheet.y * d.x + uSheet.x * d.y);
  }
  vec2 inside = step(vec2(0.0), src) * step(src, uCanvasSize), at = src;
  bool off = inside.x * inside.y < 0.5;
  if (off && uFill > 0.5) at = uCanvasSize - abs(uCanvasSize - abs(src));
  else if (off) {
    vec3 bed = uBed;
    if (uEdge > 0.0) {
      vec2 out2 = max(-src, src - uCanvasSize);
      float dist = length(max(out2, vec2(0.0)));
      bed *= mix(0.72, 1.0, smoothstep(0.0, uEdge, dist));
    }
    outColor = vec4(bed, 1.0);
    if (uDustOn > 0.5) { vec4 d = texture(uDust, vUV); outColor.rgb = outColor.rgb * (1.0 - d.a) + d.rgb; }
    return;
  }
  vec4 c = texture(uTex, at / uCanvasSize);
  vec3 t = vec3(1.0);
  if (uPaperK > 0.0) {
    t = texture(uPaper, (src + uPaperOff) / uPaperSize).rgb;
    c.rgb *= mix(vec3(1.0), t, uPaperK);
  }
  if (uScanK > 0.0) {
    vec3 col = c.rgb / max(c.a, 1e-4);
    float l = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(col, vec3(l), 0.15 * uScanK);
    col = mix(col, col * col * (3.0 - 2.0 * col), 0.35 * uScanK);
    float g = dot(t, vec3(1.0 / 3.0));
    col += (1.0 - g) * (1.0 - l) * 0.6 * uScanK; // ink doesn't reach the pits
    float lift = 0.08 * uScanK;
    col = lift + col * (1.0 - lift);
    c.rgb = clamp(col, 0.0, 1.0) * c.a;
  }
  if (uTapeOn > 0.5) { vec4 tp = texture(uTape, (src + uTapeM) / (uCanvasSize + 2.0 * uTapeM)); c = tp + c * (1.0 - tp.a); }
  if (uDustOn > 0.5) { vec4 d = texture(uDust, vUV); c = d + c * (1.0 - d.a); }
  outColor = c;
}`;

/** The names of the settings (uniforms) these shaders take. Pure. */
export const uniformsIn = (...sources: string[]): string[] => [...new Set(sources.flatMap((s) => [...s.matchAll(/^uniform \w+ (\w+);/gm)].map((m) => m[1])))];

/** Copies a canvas-sized premultiplied texture 1:1, scaled by opacity (layer → composite); with uInk (alpha above 0), as a shape in that color. */
export const LAYER_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform float uOpacity;
uniform vec4 uInk;
out vec4 outColor;
void main() {
  vec4 c = texelFetch(uTex, ivec2(gl_FragCoord.xy), 0);
  outColor = (uInk.a > 0.0 ? uInk * c.a : c) * uOpacity;
}`;

/** Tunables (canvas px unless noted). */
export const BOIL = {
  noiseScale: 1 / 24, // fBm base frequency
  maxDisp: 6, // displacement at strength 100
  seedStep: 7.31, // seed advance per boil frame
  fbmGain: 0.42, // amplitude per octave (brief: 0.5); lower keeps edges inky instead of furry
  shakeAmp: 1.2, // whole-stroke jump per frame, x displacement
  smallBoil: 0.35, // the little ordinary boil that goes with a shake or a drip, x displacement
};

/** The bits of a 32-bit float, as the shader's floatBitsToUint sees them. */
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
function hashU(x: number): number {
  x = Math.imul((x ^ (x >>> 16)) >>> 0, 0x7feb352d) >>> 0;
  x = Math.imul((x ^ (x >>> 15)) >>> 0, 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}
/** A number 0..1 that goes with v. */
const hashF = (v: number, salt: number): number => { f32[0] = v; return (hashU((u32[0] ^ salt) >>> 0) >>> 8) / 16777216; };

/** How much bigger or smaller something gets over `wide` (-100..100): 1 in the middle, `by` at its end. */
const grown = (wide: number, by: number): number => by ** (wide / 100);
/** The sizes of the ways to move that aren't noise: how long a wave is, how high a slice, how wide a drip, and how far each goes. */
function wayOf(m: Modern): { size: number; far: number } {
  const s = m.strength / 100;
  switch (m.type) {
    case 'wave': { const size = 150 * grown(m.wide, 3); return { size, far: s * size * 0.06 }; }
    case 'slices': return { size: 20 * grown(m.wide, 3.5), far: s * 16 };
    case 'drip': return { size: 20 * grown(m.wide, 2.5), far: s * 70 };
    default: return { size: 1, far: 0 };
  }
}
/** How far from the line glints can be when they are around it. */
const aroundOf = (size: number): number => 24 + size * 0.9;

/**
 * How a line wobbles under a boil setting: noise frequency, how far (canvas px), and a jump of the whole piece. The mask
 * of a modifier wobbles by the same numbers. Pure.
 */
export function wobbleOf(b: BoilSetting | undefined, seed: number): [number, number, number, number] {
  if (!b) return [0, 0, 0, 0];
  const m = modernBoil(b), s = m.strength / 100;
  if (!s || (m.type !== 'boil' && m.type !== 'shake' && m.type !== 'drip')) return [0, 0, 0, 0];
  const [fine, far] = m.type === 'boil' ? spread(m.wide) : [1, BOIL.smallBoil], jump = m.type === 'shake' ? 2 * s * BOIL.maxDisp * BOIL.shakeAmp : 0;
  // Past strength 100 the noise also gets broader, so big wobbles bend the line instead of tearing it.
  return [(BOIL.noiseScale * fine) / Math.max(1, Math.sqrt(s)), s * BOIL.maxDisp * far, (hashF(seed, 0x31) - 0.5) * jump, (hashF(seed, 0x32) - 0.5) * jump];
}

/** How far (canvas px) a boil setting's pass can reach beyond what was drawn. Pure. */
export function effectPad(b: BoilSetting): number {
  const { move, extras } = planOf(b), m = modernBoil(b);
  if (move === 'none' && !extras.length) return 2;
  const D = BOIL.maxDisp * (m.strength / 100) * Math.SQRT2, way = wayOf(m).far;
  let reach = move === 'boil' ? D * spread(m.wide)[1] : move === 'shake' ? D * (BOIL.shakeAmp + BOIL.smallBoil) : move === 'drip' ? D * BOIL.smallBoil + way : move === 'none' ? 0 : way;
  let more = 0;
  for (const k of extras) {
    if (k === 'sparkle') more = Math.max(more, m.fx.sparkle!.size / 2 + 1 + (m.fx.sparkle!.around ? aroundOf(m.fx.sparkle!.size) : 0));
    if (k === 'glow') more = Math.max(more, m.fx.glow!.size);
    if (k === 'echo') more = Math.max(more, m.fx.echo!.far);
  }
  reach += more;
  return Math.ceil(reach) + 4;
}

/** A way to move and what goes on top, as the name of the program that draws it: 'boil', 'none+sparkle+glow'. */
export type BoilProgram = `${Move}${string}`;
/** (Reshuffle lays the thing down again instead: see model/runs.ts.) */
export const boilProgram = (b: BoilSetting): BoilProgram => { const { move, extras } = planOf(b); return [move === 'reshuffle' ? 'none' : move, ...extras].join('+') as BoilProgram; };

const TURN = Math.PI * 2;
const rgbOf = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
/** What a boil setting's program is told on boil step `fi` of `frames`; `hash`: the run's own number. Pure. */
export function boilNumbers(b: BoilSetting, fi: number, frames: number, hash: number): Record<string, number[]> {
  const m = modernBoil(b), { move, extras } = planOf(b), seed = fi * BOIL.seedStep + hash, phase = fi / frames, out: Record<string, number[]> = { uSeed: [seed], uRun: [hash], uPhase: [phase] };
  const [freq, amp, jx, jy] = move === 'none' ? [0, 0, 0, 0] : wobbleOf(b, seed);
  out.uMove = [freq, amp, jx, jy];
  if (move === 'wave' || move === 'slices' || move === 'drip') { const { size, far } = wayOf(m); out.uWay = [move === 'wave' ? TURN / size : size, far]; }
  for (const k of extras) {
    if (k === 'sparkle') {
      const s = m.fx.sparkle!;
      out.uSpark = [s.size, 1 - (1 - s.amount * 0.0035) ** ((s.size / 10) ** 1.5), s.size * (s.shape === 'plus' ? 0.3 : 0.2), s.size * 0.5];
      out.uSparkHow = [SPARK_SHAPES.indexOf(s.shape), s.around ? aroundOf(s.size) : 0, s.twinkle ? 1 : 0, s.color === 'own' ? 1 : s.color === 'rainbow' ? 2 : 0];
      out.uSparkInk = s.color[0] === '#' ? rgbOf(s.color) : [1, 1, 1];
    }
    if (k === 'glow') {
      const g = m.fx.glow!;
      out.uGlow = [g.size, (g.amount / 100) * (0.85 + 0.15 * Math.cos(TURN * phase)), hashF(seed, 0x77) * TURN]; // (it breathes once per loop)
      out.uGlowInk = g.color ? [...rgbOf(g.color), 1] : [0, 0, 0, 0];
    }
    if (k === 'echo') { const e = m.fx.echo!, a = hashF(seed, 0xe1) * TURN; out.uEcho = [e.far * Math.cos(a), e.far * Math.sin(a), e.amount / 100]; }
    if (k === 'chalk') out.uChalk = [m.fx.chalk!.size, m.fx.chalk!.amount / 100];
    if (k === 'shimmer') { const v = m.fx.shimmer!.amount / 100; out.uShimmer = [1 + 1.2 * v * (hashF(seed, 0x51) - 0.5), (hashF(seed, 0xa3) - 0.5) * 2 * v * (Math.PI / 3)]; }
  }
  return out;
}

const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));

/**
 * How often a loop goes, said so that it can't be known ahead: compilers write a loop with a known number of turns out in
 * full, noise and all, and take seconds over it (up to 6 for a line with everything on top).
 */
export const TIMES = '#define TIMES(n) (uOpacity < 0.0 ? 0 : (n))';

/**
 * The run / image-layer effect pass: one program for each way to move with what goes on top of it.
 * Uniforms (boilNumbers makes the ones that aren't about the picture):
 *   uTex      source texture (premultiplied)
 *   uInv      canvas px → source px (identity for drawing runs; inverse image transform for image layers)
 *   uSrcSize  source size in px
 *   uPost     posterize levels (0 = off)
 *   uSeed     frameIndex * 7.31 + runHash, and uRun: runHash alone
 *   uPhase    frameIndex / frames (0..1), for smooth parts that must loop
 *   uOpacity  output multiplier (layer opacity when drawn straight into the composite)
 */
export function boilFragment(name: BoilProgram): string {
  const [move, ...extras] = name.split('+');
  return /* glsl */ `#version 300 es
precision highp float;
precision highp int;
#define ${move.toUpperCase()}
${extras.map((k) => `#define ${k.toUpperCase()}`).join('\n')}

uniform sampler2D uTex;
uniform mat3 uInv;
uniform vec2 uSrcSize;
uniform float uPost;
uniform float uSeed;
uniform float uRun;
uniform float uPhase;
uniform float uOpacity;
uniform vec4 uMove;
uniform vec2 uWay;
uniform vec4 uSpark;
uniform vec4 uSparkHow;
uniform vec3 uSparkInk;
uniform vec3 uGlow;
uniform vec4 uGlowInk;
uniform vec3 uEcho;
uniform vec2 uChalk;
uniform vec2 uShimmer;
out vec4 outColor;
const float TURN = 6.2831853;
${TIMES}

// --- hashing (integer, precise on mobile GPUs) ---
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
// Cells are offset so slightly negative coordinates stay positive before the uint cast.
float hashCell(ivec2 c, uint s) {
  uint h = hashU(uint(c.x + 65536) ^ hashU(uint(c.y + 65536) ^ hashU(s)));
  return float(h >> 8) * (1.0 / 16777216.0);
}

// --- value noise fBm, 4 octaves, result in 0..1 ---
// Between the hashCell of the four corners around q, worked out together: one by one, compilers take four times as long.
float vnoise(vec2 q) {
  vec2 i = floor(q);
  vec2 t = q - i;
  t = t * t * (3.0 - 2.0 * t);
  uvec2 a = uvec2(ivec2(i) + 65536), b = a + 1u;
  vec4 h = vec4(hashU(uvec4(a.x, b.x, a.x, b.x) ^ hashU(uvec4(a.y, a.y, b.y, b.y))) >> 8) * (1.0 / 16777216.0);
  return mix(mix(h.x, h.y, t.x), mix(h.z, h.w, t.x), t.y);
}
float fbm(vec2 q) {
  float s = 0.0, amp = 1.0, norm = 0.0;
  // Each octave doubles frequency and rotates ~37° so the lattice never lines up (no grid look).
  for (int k = 0; k < TIMES(4); k++) {
    s += amp * vnoise(q);
    norm += amp;
    q = mat2(1.6, 1.2, -1.2, 1.6) * q + vec2(3.7, 1.3);
    amp *= ${f(BOIL.fbmGain)};
  }
  return s / norm;
}

/** Where the ink at p comes from. */
vec2 moved(vec2 p, float salt) {
#if defined(BOIL) || defined(SHAKE) || defined(DRIP)
  vec2 q = p * uMove.x + uSeed + salt;
  return p + (vec2(fbm(q), fbm(q + 19.1)) - 0.5) * 2.0 * uMove.y + uMove.zw;
#elif defined(WAVE)
  // two smooth waves through it, one step further on each frame
  float t = TURN * uPhase + uRun + salt;
  return p + uWay.y * vec2(sin(p.y * uWay.x + t) + 0.3 * sin(p.y * uWay.x * 2.3 - t), 0.75 * sin(p.x * uWay.x * 0.83 + t + 1.1));
#elif defined(SLICES)
  // strips, cut a little aslant, some of them pushed to a side
  uint s = floatBitsToUint(uSeed + salt);
  float v = (p.y + p.x * (hashCell(ivec2(1, 3), s) - 0.5) * 0.24) / uWay.x + hashCell(ivec2(5, 2), s) * 9.0;
  int row = int(floor(v));
  float k = hashCell(ivec2(row, 7), s);
  if (hashCell(ivec2(row - (row & 1), 11), s) < 0.4) k = 0.5; // two together stay put
  return p + vec2((k - 0.5) * 2.0 * uWay.y, 0.0);
#else
  return p;
#endif
}

// --- source sampling: transform, bounds check (outside = transparent), posterize ---
vec4 src(vec2 p) {
  vec2 q = (uInv * vec3(p, 1.0)).xy;
  if (q.x < 0.0 || q.y < 0.0 || q.x > uSrcSize.x || q.y > uSrcSize.y) return vec4(0.0);
  vec4 c = textureLod(uTex, q / uSrcSize, 0.0); // (one size only: said so, loops needn't be unrolled, and are made ready sooner)
  if (uPost > 1.0 && c.a > 0.0) {
    float l = uPost - 1.0;
    vec3 u = clamp(c.rgb / c.a, 0.0, 1.0);
    c.rgb = (floor(u * l + 0.5) / l) * c.a;
  }
  return c;
}
vec3 plain(vec4 c) { return c.a > 0.0 ? c.rgb / c.a : vec3(0.0); }

vec3 hueRotate(vec3 c, float a) {
  float co = cos(a), si = sin(a), k = (1.0 - co) / 3.0, r = sqrt(1.0 / 3.0) * si;
  mat3 m = mat3(co + k, k + r, k - r,
                k - r, co + k, k + r,
                k + r, k - r, co + k);
  return m * c;
}

#ifdef SPARKLE
float heartAt(vec2 q) { // about -1..1 across, below 0 inside
  q = vec2(abs(q.x) * 0.62, 0.56 - q.y * 0.62);
  if (q.y + q.x > 1.0) return length(q - vec2(0.25, 0.75)) - 0.35355;
  vec2 a = q - vec2(0.0, 1.0), b = q - 0.5 * max(q.x + q.y, 0.0);
  return sqrt(min(dot(a, a), dot(b, b))) * sign(q.x - q.y);
}
#endif

void main() {
  vec2 p = gl_FragCoord.xy;
  vec2 at = moved(p, 0.0);
  vec4 c = src(at);

#ifdef DRIP
  // Ink runs down in drops: each strip of the drawing may have one, with straight sides and a round end. They hang there
  // and swell a little.
  float x = p.x / uWay.x + uRun, len = 0.0;
  for (int k = -1; k <= 1; k++) {
    ivec2 cell = ivec2(int(floor(x)) + k, 0);
    float half_ = 0.2 + 0.24 * hashCell(cell, 0xd1u), d = abs(x - float(cell.x) - 0.5 - 0.5 * (hashCell(cell, 0xd2u) - 0.5)) / half_;
    float drop = hashCell(cell, 0xd3u);
    drop = drop < 0.35 ? 0.0 : uWay.y * (0.25 + 0.75 * (drop - 0.35) / 0.65) * (0.8 + 0.2 * cos(TURN * (uPhase + hashCell(cell, 0xd4u))));
    if (d < 1.0) len = max(len, drop * sqrt(1.0 - d * d * d * d));
    len = max(len, 0.16 * drop * exp(-d * d * 0.7)); // (where it leaves the line)
  }
  if (len > 0.5) for (int k = 1; k <= TIMES(18); k++) {
    vec4 up = src(at - vec2(0.0, len * float(k) / 18.0));
    if (up.a > c.a) c = up;
  }
#endif

#ifdef CHALK
  // Grain knocked out of the line, other grain on every frame.
  vec2 g = p / uChalk.x + uSeed * 3.1;
  float grit = vnoise(g) * 0.55 + vnoise(mat2(1.7, 1.1, -1.1, 1.7) * g + 7.7) * 0.3 + hashCell(ivec2(floor(p * 0.8)), floatBitsToUint(uSeed)) * 0.15;
  float hole = mix(0.24, 0.74, uChalk.y);
  c *= mix(0.16, 1.0, smoothstep(hole - 0.07, hole + 0.07, grit));
#endif

#ifdef ECHO
  // A fainter copy of the line, knocked off in a new direction each frame, moving on its own.
  vec4 e = src(moved(p, 41.7) + uEcho.xy) * uEcho.z;
  c = c + e * (1.0 - c.a);
#endif

#ifdef SHIMMER
  c.rgb = clamp(hueRotate(c.rgb * uShimmer.x, uShimmer.y), 0.0, c.a);
#endif

#ifdef GLOW
  float halo = 0.0;
  vec4 lamp = vec4(0.0);
  if (uGlow.x < 9.5) {
    // small: 12 taps, 6 at each of two radii (offset half a step), turned on each frame
    for (int k = 0; k < TIMES(12); k++) {
      bool inner = k < 6;
      float ang = uGlow.z + float(k) * 1.0471976 + (inner ? 0.0 : 0.5235988);
      vec4 sc = src(at + uGlow.x * (inner ? 0.4444444 : 1.0) * vec2(cos(ang), sin(ang)));
      float w = sc.a * (inner ? 1.0 : 0.6);
      if (w > halo) { halo = w; lamp = sc; }
    }
  } else {
    // wide: 4 rings of 8, each px turned its own way, so it fades out in a fine grain
    float turn = uGlow.z + TURN * hashCell(ivec2(p), 0x77u);
    for (int k = 0; k < TIMES(32); k++) {
      float r = (float(k / 8) + hashCell(ivec2(p), uint(k / 8) + 3u)) / 4.0, ang = turn + float(k) * 0.7853982 + float(k / 8) * 0.39;
      vec4 sc = src(at + uGlow.x * r * vec2(cos(ang), sin(ang)));
      float w = (1.0 - r) * (1.0 - r);
      halo = max(halo, sc.a * w);
      lamp += sc * w;
    }
    halo = mix(halo, min(1.0, lamp.a * 0.35), 0.6);
  }
  float ha = halo * uGlow.y;
  c = c + vec4(mix(plain(lamp), uGlowInk.rgb, uGlowInk.a) * ha, ha) * (1.0 - c.a);
#endif

#ifdef SPARKLE
  bool stay = uSparkHow.z > 0.5;
  uint s = floatBitsToUint(stay ? uRun : uSeed);
  ivec2 base = ivec2(floor(p / uSpark.x));
  vec4 glint = vec4(0.0);
  for (int n = 0; n < TIMES(9); n++) { // its cell and the ones around it
    ivec2 cc = base + ivec2(n % 3 - 1, n / 3 - 1);
    if (hashCell(cc, s) <= 1.0 - uSpark.y) continue;
    vec2 ctr = floor((vec2(cc) + vec2(hashCell(cc, s ^ 0x1234u), hashCell(cc, s ^ 0x5678u))) * uSpark.x) + 0.5;
    float arm = mix(uSpark.z, uSpark.w, hashCell(cc, s ^ 0x9abcu)) + 0.5, on = 1.0, g = 0.0;
    if (stay) { on = 0.5 + 0.5 * cos(TURN * (uPhase + hashCell(cc, s ^ 0x7777u))); arm *= 0.4 + 0.6 * on; }
    vec2 d = p - ctr, q = abs(d);
    if (uSparkHow.x < 0.5) { vec2 k = pow(q / arm, vec2(0.6)); g = clamp((1.0 - k.x - k.y) * arm * 0.6, 0.0, 1.0); }
    else if (uSparkHow.x < 1.5) {
      float wide = max(1.0, arm * 0.14);
      if (q.y < wide) g = max(g, 1.0 - q.x / arm);
      if (q.x < wide) g = max(g, 1.0 - q.y / arm);
    }
    else if (uSparkHow.x < 2.5) g = clamp(arm * 0.62 - length(d) + 0.5, 0.0, 1.0);
    else { float t = (hashCell(cc, s ^ 0x2222u) - 0.5) * 0.9; g = clamp(0.5 - heartAt(mat2(cos(t), sin(t), -sin(t), cos(t)) * d / (arm * 0.86)) * arm * 1.3, 0.0, 1.0); }
    g *= on;
    if (g <= glint.a) continue; // (most of it isn't in a star: only then is it worth looking what is under one)
    vec2 near = ctr;
    if (uSparkHow.y > 0.0) { // around the line: where a step to a random side finds ink
      float a = TURN * hashCell(cc, s ^ 0x3333u);
      near += uSparkHow.y * sqrt(hashCell(cc, s ^ 0x4444u)) * vec2(cos(a), sin(a));
    }
    vec4 under = src(moved(near, 0.0));
    if (under.a <= 0.0) continue;
    vec3 ink = uSparkInk;
    if (uSparkHow.w > 1.5) ink = 0.62 + 0.38 * cos(TURN * (hashCell(cc, s ^ 0x6666u) + vec3(0.0, 0.33, 0.67)));
    else if (uSparkHow.w > 0.5) ink = mix(plain(under), vec3(1.0), 0.6);
    glint = vec4(ink, g);
  }
  c = mix(c, vec4(glint.rgb, 1.0), clamp(glint.a, 0.0, 1.0));
#endif

  outColor = c * uOpacity;
}`;
}
