import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } from 'mediabunny';
import { fillSound, MAX_SOUND_BYTES, MAX_SOUND_S, SOUND_RATE, soundPeaks } from '../model/sound';
import type { Sound } from '../model/types';

/** Why a file gave no sound, in words for the person. */
export class SoundError extends Error { constructor(message: string) { super(message); this.name = 'SoundError'; } }

const unpacked = new WeakMap<Blob, Promise<AudioBuffer>>();
/** A stored sound, unpacked at SOUND_RATE (remembered while its blob is around). */
export function decodeSound(blob: Blob): Promise<AudioBuffer> {
  let job = unpacked.get(blob);
  if (!job) {
    job = blob.arrayBuffer().then((b) => new OfflineAudioContext(2, 1, SOUND_RATE).decodeAudioData(b));
    unpacked.set(blob, job);
    job.catch(() => unpacked.delete(blob));
  }
  return job;
}
export const channelsOf = (b: AudioBuffer): Float32Array[] => Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, i) => b.getChannelData(i));

/** Whether a video or audio file has sound in it. */
export async function hasSound(file: Blob): Promise<boolean> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try { return !!(await input.getPrimaryAudioTrack()); } catch { return false; } finally { input.dispose(); }
}

/** The sound of a file, small enough to keep with the drawing: an audio file as it is, or just the audio of a video. */
export async function takeSound(file: Blob): Promise<{ blob: Blob; duration: number }> {
  let blob: Blob = file, video = false;
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new SoundError('That file has no sound');
    if ((await track.computeDuration()) > MAX_SOUND_S) throw new SoundError(`That sound is too long (up to ${MAX_SOUND_S / 60} minutes)`);
    video = !!(await input.getPrimaryVideoTrack());
    if (video) {
      const target = new BufferTarget();
      const job = await Conversion.init({ input, output: new Output({ format: new Mp4OutputFormat(), target }), tracks: 'primary', video: { discard: true }, showWarnings: false });
      if (job.isValid) { await job.execute(); blob = new Blob([target.buffer!], { type: 'audio/mp4' }); video = false; }
    }
  } catch (e) {
    if (e instanceof SoundError) throw e;
    console.warn('could not take the sound out, trying the browser', e);
  } finally {
    input.dispose();
  }
  if (blob.size > (video ? 5 : 1) * MAX_SOUND_BYTES) throw new SoundError('That sound file is too big');
  let pcm: AudioBuffer;
  try { pcm = await decodeSound(blob); } catch (e) { console.error('sound decode failed', e); throw new SoundError('That sound did not open'); }
  if (pcm.duration > MAX_SOUND_S) throw new SoundError(`That sound is too long (up to ${MAX_SOUND_S / 60} minutes)`);
  if (video) { // its audio could not be lifted out as it is: keep it uncompressed
    blob = wav(channelsOf(pcm), SOUND_RATE);
    if (blob.size > MAX_SOUND_BYTES) throw new SoundError('That sound file is too big');
  }
  return { blob, duration: pcm.duration };
}

function wav(ch: Float32Array[], rate: number): Blob {
  const n = ch[0].length, k = ch.length, v = new DataView(new ArrayBuffer(44 + n * k * 2));
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); v.setUint32(4, 36 + n * k * 2, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, k, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * k * 2, true); v.setUint16(32, k * 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, n * k * 2, true);
  for (let i = 0, at = 44; i < n; i++) for (const c of ch) { v.setInt16(at, Math.max(-1, Math.min(1, c[i])) * 32767, true); at += 2; }
  return new Blob([v.buffer], { type: 'audio/wav' });
}

export const peaksOf = async (blob: Blob): Promise<Float32Array> => soundPeaks(channelsOf(await decodeSound(blob)));

/** `frames` samples of the drawing's sound from sample `at` on, starting over every `pass` seconds. */
export function soundChunk(pcm: AudioBuffer, s: Sound, at: number, frames: number, pass: number, from = 0, gain = s.volume / 100): AudioBuffer {
  const out = new AudioBuffer({ length: frames, numberOfChannels: 2, sampleRate: SOUND_RATE }), ch = channelsOf(pcm);
  for (let c = 0; c < 2; c++) fillSound(out.getChannelData(c), ch[c] ?? ch[0], at, Math.round(pass * SOUND_RATE), Math.round((s.offset + from) * SOUND_RATE), gain);
  return out;
}

/** Plays a drawing's sound in step with its frames: one pass, looped without a gap. */
export class SoundPlayer {
  private ctx: AudioContext | null = null;
  private node: AudioBufferSourceNode | null = null;
  private turn = 0;

  /** `now`: seconds into the pass, asked for again once the sound is ready. */
  async play(s: Sound, blob: Blob, pass: { seconds: number; from: number }, now: () => number): Promise<void> {
    this.stop();
    const turn = this.turn;
    this.ctx ??= new AudioContext({ latencyHint: 'interactive' });
    const ctx = this.ctx;
    const [pcm] = await Promise.all([decodeSound(blob), ctx.resume()]);
    if (turn !== this.turn) return;
    const node = ctx.createBufferSource();
    node.buffer = soundChunk(pcm, s, 0, Math.max(1, Math.round(pass.seconds * SOUND_RATE)), Infinity, pass.from);
    node.loop = true;
    node.connect(ctx.destination);
    node.start(0, Math.max(0, now()) % pass.seconds);
    this.node = node;
  }
  stop(): void {
    this.turn++;
    try { this.node?.stop(); } catch { /* never started */ }
    this.node?.disconnect();
    this.node = null;
  }
  dispose(): void {
    this.stop();
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
