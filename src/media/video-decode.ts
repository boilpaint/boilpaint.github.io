import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';

/** Frames are stored as JPEG: video has no transparency, so PNG would only cost space. */
const JPEG_QUALITY = 0.85;
const ENCODE_LANES = 3;

export interface VideoInfo { duration: number; width: number; height: number; rotation: 0 | 90 | 180 | 270; /** Pictures per second, when the file says. */ fps?: number }

const abortError = () => new DOMException('Import cancelled', 'AbortError');

/**
 * Duration and upright display size of a clip. Width and height already have the file's rotation applied (phone
 * clips filmed upright come out portrait), so `rotation` is 0. Falls back to a <video> element if mediabunny can't
 * read the container.
 */
export async function probeVideo(file: Blob): Promise<VideoInfo> {
  try {
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error('no video track');
      const duration = await track.computeDuration();
      const fps = await track.computePacketStats(120).then((s) => s.averagePacketRate, () => undefined);
      return { duration, width: await track.getDisplayWidth(), height: await track.getDisplayHeight(), rotation: 0, fps };
    } finally {
      input.dispose();
    }
  } catch (e) {
    console.warn('mediabunny could not read the clip, trying <video>', e);
    return withVideoElement(file, (v) => Promise.resolve({ duration: v.duration, width: v.videoWidth, height: v.videoHeight, rotation: 0 as const }));
  }
}

/**
 * Decodes the frames at `times` (seconds, ascending), scaled to w x h, and hands each over as a JPEG as soon as it is
 * ready. Uses WebCodecs through mediabunny, or seeks a hidden <video> when this device can't decode the track that
 * way. Rejects with an AbortError when `signal` aborts.
 */
export async function decodeFrames(file: Blob, times: number[], w: number, h: number,
  onFrame: (i: number, jpeg: Blob) => void, signal: AbortSignal): Promise<void> {
  // Compressing takes longer than decoding: a few pictures at a time, each on its own canvas.
  const lanes = Array.from({ length: ENCODE_LANES }, () => {
    const out = new OffscreenCanvas(w, h);
    const g = out.getContext('2d', { alpha: false })!;
    g.imageSmoothingQuality = 'high';
    return { out, g, busy: Promise.resolve() };
  });
  const emit = async (i: number, src: CanvasImageSource | null) => {
    const lane = lanes[i % lanes.length];
    await lane.busy;
    lane.g.fillStyle = '#000';
    lane.g.fillRect(0, 0, w, h);
    if (src) lane.g.drawImage(src, 0, 0, w, h);
    lane.busy = lane.out.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY }).then((jpeg) => { if (!signal.aborted) onFrame(i, jpeg); });
    lane.busy.catch(() => {}); // reported when the lane is next waited for
  };
  const settle = () => Promise.all(lanes.map((l) => l.busy));

  let input: Input | null = null;
  try {
    input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (track && (await track.canDecode())) {
      const sink = new CanvasSink(track, { width: w, height: h, fit: 'fill' });
      let i = 0, last: CanvasImageSource | null = null;
      for await (const frame of sink.canvasesAtTimestamps(times)) {
        if (signal.aborted) throw abortError();
        if (frame) last = frame.canvas; // a time before the first frame repeats the nearest one we have
        await emit(i++, frame ? frame.canvas : last);
      }
      await settle();
      return;
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    console.warn('WebCodecs decode failed, seeking a <video> instead', e);
  } finally {
    input?.dispose();
  }

  await withVideoElement(file, async (v) => {
    for (let i = 0; i < times.length; i++) {
      if (signal.aborted) throw abortError();
      await seek(v, times[i]);
      await emit(i, v);
    }
    await settle();
  });
}

async function withVideoElement<T>(file: Blob, run: (v: HTMLVideoElement) => Promise<T>): Promise<T> {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.src = url;
  try {
    await timed(new Promise<void>((res, rej) => {
      v.onloadeddata = () => res();
      v.onerror = () => rej(new Error('video did not load'));
    }), LOAD_TIMEOUT_MS, 'video did not load in time');
    return await run(v);
  } finally {
    v.removeAttribute('src');
    v.load();
    URL.revokeObjectURL(url);
  }
}

/** Some devices never fire `seeked` (or `loadeddata`) for a clip they can't play: give up instead of hanging. */
const LOAD_TIMEOUT_MS = 20000;
const SEEK_TIMEOUT_MS = 8000;

function timed<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  let timer = 0;
  return Promise.race([p, new Promise<never>((_, rej) => { timer = window.setTimeout(() => rej(new Error(msg)), ms); })])
    .finally(() => clearTimeout(timer));
}

function seek(v: HTMLVideoElement, t: number): Promise<void> {
  return timed(new Promise((res, rej) => {
    v.onseeked = () => res();
    v.onerror = () => rej(new Error('seek failed'));
    v.currentTime = Math.min(t, Math.max(0, v.duration - 0.001));
  }), SEEK_TIMEOUT_MS, 'seek timed out');
}
