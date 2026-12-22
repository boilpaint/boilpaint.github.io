import { animHold, animOf, animSteps } from './anim';
import { playRange, rangeAnim } from './cels';
import { VIDEO_FPS, type Project, type Sound } from './types';

/** Everything is heard, shown and exported at this rate (samples a second). */
export const SOUND_RATE = 48000;
/** The longest sound kept: it is unpacked in memory to play. */
export const MAX_SOUND_S = 600;
export const MAX_SOUND_BYTES = 60 * 1024 * 1024;
/** Loudest points kept for each second of the picture of a sound. */
export const PEAKS_PER_S = 100;

/** A sound read from an untrusted file, or undefined. */
export function sanitizeSound(x: unknown): Sound | undefined {
  if (!x || typeof x !== 'object') return undefined;
  const s = x as Partial<Sound>;
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (typeof s.asset !== 'string' || !s.asset || !num(s.duration) || s.duration <= 0) return undefined;
  const lim = (v: unknown, lo: number, hi: number, d: number) => (num(v) ? Math.max(lo, Math.min(hi, v)) : d);
  return {
    asset: s.asset, name: typeof s.name === 'string' ? s.name.slice(0, 80) : 'Sound', duration: s.duration,
    offset: lim(s.offset, -MAX_SOUND_S, MAX_SOUND_S, 0), volume: Math.round(lim(s.volume, 0, 100, 100)),
  };
}

/** One pass of what playback loops: how long it is, and where in the drawing's own time it starts (seconds). */
export function playPass(p: Project): { seconds: number; from: number } {
  const a = rangeAnim(p), hold = animHold(a) / VIDEO_FPS;
  return { seconds: animSteps(a) * hold, from: playRange(p)[0] * hold };
}
/** One pass of an export (never just the looped part); a still drawing plays its sound straight through. */
export function exportPass(p: Project): number {
  const a = animOf(p);
  return a.count > 1 ? (animSteps(a) * animHold(a)) / VIDEO_FPS : Infinity;
}

/**
 * Writes the sound heard from `at` (in samples since the start) into `out`: every `pass` samples it starts over, `offset`
 * samples of it are skipped (or, below 0, are silence first), and past its end there is silence. Pure.
 */
export function fillSound(out: Float32Array, src: Float32Array, at: number, pass: number, offset: number, gain: number): void {
  for (let i = 0; i < out.length; i++) {
    const t = Number.isFinite(pass) ? (at + i) % pass : at + i, s = t + offset;
    out[i] = s >= 0 && s < src.length ? src[s] * gain : 0;
  }
}

/** The loudest point (0..1) of each 1/PEAKS_PER_S second. Pure. */
export function soundPeaks(channels: Float32Array[], rate = SOUND_RATE): Float32Array {
  const step = rate / PEAKS_PER_S, n = Math.ceil((channels[0]?.length ?? 0) / step), out = new Float32Array(n);
  for (const c of channels) for (let i = 0; i < n; i++) {
    let m = out[i];
    for (let j = Math.floor(i * step), e = Math.min(c.length, Math.floor((i + 1) * step)); j < e; j++) { const v = Math.abs(c[j]); if (v > m) m = v; }
    out[i] = Math.min(1, m);
  }
  return out;
}
/** The loudest point between two moments of the sound (seconds); 0 outside it. Pure. */
export function peakBetween(peaks: Float32Array, a: number, b: number): number {
  let m = 0;
  for (let i = Math.max(0, Math.floor(a * PEAKS_PER_S + 1e-6)), e = Math.min(peaks.length, Math.max(Math.ceil(b * PEAKS_PER_S - 1e-6), Math.floor(a * PEAKS_PER_S + 1e-6) + 1)); i < e; i++) if (peaks[i] > m) m = peaks[i];
  return m;
}

const AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|weba)$/i;
export function isAudioFile(f: { type: string; name?: string }): boolean {
  return f.type ? f.type.startsWith('audio/') : AUDIO_EXT.test(f.name ?? '');
}
