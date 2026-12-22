import { ANIM_FPS, MAX_ANIM_FRAMES } from '../model/anim';
import { newId } from '../model/project';
import type { AnimFps, Project, Sound, VideoLayer } from '../model/types';
import { clampStart, clipRate, estimateBytes, maxEnd, midTimes, sampleSize, sampleTimes, smoothTimes } from '../model/video-sampling';
import { hasSound, SoundError, takeSound } from '../media/sound';
import { smoothFrames, videoLayerFor } from '../model/video';
import { PLACE_LABELS, type PlaceMode } from '../model/presets';
import { PLACE_MODES } from './import-image';
import { decodeFrames, probeVideo } from '../media/video-decode';
import type { EditorAssets } from './editor';
import { button, modal } from './projects';
import { chips, el } from './tools';

export interface VideoImportResult { layer: Omit<VideoLayer, 'id' | 'kind'>; fps: AnimFps; /** The drawing's new sound; null: none; undefined: leave it as it is. */ sound?: Sound | null }
/** What to call a sound: its file's name without the ending. */
export const soundName = (f: Blob): string => (((f as File).name ?? '').replace(/\.[^.]+$/, '') || 'Sound').slice(0, 80);

const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
const mb = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`);

/**
 * The import window: trim the clip, pick the frame rate it is sampled at, then decode. Each frame is stored as a JPEG
 * asset as it arrives (frames of a cancelled import are left unreferenced and cleaned up when the drawing closes).
 * Resolves null when cancelled or when the clip can't be used (after telling the person why).
 */
export async function openVideoImport(file: Blob, p: Project, assets: EditorAssets,
  opts: { defaultFps: AnimFps; hasFrames: boolean; currentFps: AnimFps; say(msg: string): void }): Promise<VideoImportResult | null> {
  let info;
  try { info = await probeVideo(file); } catch (e) { console.error('video probe failed', e); opts.say('That video did not open'); return null; }
  if (!Number.isFinite(info.duration) || info.duration <= 0 || !info.width || !info.height) { opts.say('That video did not open'); return null; }
  if (info.duration < 1 / ANIM_FPS[ANIM_FPS.length - 1]) { opts.say('That clip is too short'); return null; }
  let mode: PlaceMode = 'fit';
  let [w, h] = sampleSize(info.width, info.height, info.rotation, p.width, p.height, mode);
  const duration = info.duration;

  return new Promise((resolve) => {
    let fps: AnimFps = opts.defaultFps;
    let start = 0;
    let end = maxEnd(0, fps, duration), endSet = false; // until End is moved, it stays as late as the frame rate allows
    const rate = clipRate(info.fps);
    let full = true; // the video keeps its own speed under the drawings
    const smoothOn = () => full && rate > fps;
    let importing: AbortController | null = null;
    let done = false;
    const finish = (r: VideoImportResult | null) => { if (done) return; done = true; close(); resolve(r); };

    const box = el('div', 'bp-vimport');
    box.appendChild(el('h2', 'bp-modal-title', 'Import video'));
    const url = URL.createObjectURL(file);
    const preview = el('video', 'bp-vimport-preview');
    preview.muted = true; preview.playsInline = true; preview.preload = 'auto'; preview.src = url;
    box.appendChild(preview);

    const range = (label: string) => {
      const row = el('label', 'bp-row');
      const r = el('input', 'bp-range');
      r.type = 'range'; r.min = '0'; r.max = String(duration); r.step = 'any';
      const out = el('span', 'bp-row-value');
      row.append(el('span', 'bp-row-label', label), r, out);
      box.appendChild(row);
      return { r, out };
    };
    const s = range('Start'), e = range('End');
    box.appendChild(el('div', 'bp-row-label bp-sub', 'Frames you draw on, per second'));
    const fpsLabels = Object.fromEntries(ANIM_FPS.map((f) => [String(f), String(f)])) as Record<string, string>;
    box.appendChild(chips(ANIM_FPS.map(String), fpsLabels, String(fps), (v) => {
      if (importing) return;
      fps = +v as AnimFps;
      if (!endSet) end = maxEnd(start, fps, duration);
      update();
    }));
    const under = el('div');
    under.append(el('div', 'bp-row-label bp-sub', 'The video plays at'), chips<'full' | 'same'>(['full', 'same'],
      { full: `Full speed (${rate} fps)`, same: 'The same as your drawings' }, 'full', (v) => { if (importing) return; full = v === 'full'; update(); }));
    box.appendChild(under);
    box.appendChild(el('div', 'bp-row-label bp-sub', 'Size on the canvas'));
    const placeChips = chips<PlaceMode>(PLACE_MODES, PLACE_LABELS, mode, (m) => {
      if (importing) return; // frames already decoding at the old size
      mode = m;
      [w, h] = sampleSize(info.width, info.height, info.rotation, p.width, p.height, mode);
      update();
    });
    box.appendChild(placeChips);
    const summary = el('p', 'bp-vimport-sum');
    const note = el('p', 'bp-note');
    const warn = el('p', 'bp-note bp-warn');
    const bar = el('div', 'bp-progress');
    const fill = el('div', 'bp-progress-fill');
    bar.appendChild(fill);
    bar.hidden = true;
    box.append(summary, note, warn, bar);

    const actions = el('div', 'bp-actions');
    const cancel = button('Cancel', '', () => { if (importing) importing.abort(); else finish(null); });
    const go = button('Import', 'primary', () => void run());
    actions.append(cancel, go);
    box.appendChild(actions);

    // Whose sound goes with it. The one picked from another file is read right away, so a bad file shows now.
    type From = 'own' | 'keep' | 'other' | 'none';
    let own = false, soundFrom: From = p.sound ? 'keep' : 'none', other: { name: string; blob: Blob; duration: number } | null = null, reading = false;
    const soundBox = el('div');
    const soundFile = el('input');
    soundFile.type = 'file'; soundFile.accept = 'audio/*,video/*';
    const showSound = (msg = '') => {
      const options: From[] = [...(own ? ['own' as const] : []), ...(p.sound ? ['keep' as const] : []), 'other', 'none'];
      soundBox.replaceChildren(el('div', 'bp-row-label bp-sub', 'Sound'), chips<From>(options, {
        own: "The video's own", keep: `Keep “${p.sound?.name ?? ''}”`, other: other ? `♪ ${other.name}` : 'From another video or audio file…', none: 'No sound',
      }, soundFrom, (v) => {
        if (importing || reading) { showSound(); return; }
        if (v === 'other') { showSound(); soundFile.click(); return; } // the choice changes once a file is read
        soundFrom = v;
        showSound();
      }));
      if (msg) soundBox.appendChild(el('p', 'bp-note', msg));
      go.disabled = reading || !!importing || !summary.textContent?.startsWith('→');
    };
    soundFile.addEventListener('change', () => {
      const f = soundFile.files?.[0];
      soundFile.value = '';
      if (!f) return;
      reading = true;
      showSound('Reading the sound…');
      takeSound(f).then((s) => { other = { name: soundName(f), ...s }; soundFrom = 'other'; reading = false; showSound(); },
        (err) => { reading = false; showSound(err instanceof SoundError ? err.message : 'That sound did not open'); });
    });
    void hasSound(file).then((yes) => { if (done || importing) return; own = yes; if (yes && soundFrom === 'none' && !p.sound) soundFrom = 'own'; showSound(yes ? '' : 'This video has no sound of its own'); });
    box.insertBefore(soundBox, summary);

    const update = () => {
      const limit = maxEnd(start, fps, duration);
      const clamped = end > limit + 1e-6;
      if (clamped) end = limit;
      if (end <= start) end = Math.min(duration, start + 1 / fps);
      s.r.value = String(start); e.r.value = String(end);
      s.out.textContent = fmt(start); e.out.textContent = fmt(end);
      const n = sampleTimes(start, end, fps).length;
      under.hidden = rate <= fps;
      summary.textContent = n ? `→ ${n} frames to draw on · about ${mb(estimateBytes(smoothOn() ? smoothTimes(start, end, rate).length : n, w, h))}` : 'Too short for one frame at this frame rate';
      go.disabled = n === 0 || !!importing || reading;
      const limited = limit < duration - 1e-6 && (clamped || end >= limit - 1e-6);
      note.textContent = limited ? `Up to ${MAX_ANIM_FRAMES} frames at this frame rate` : '';
      warn.textContent = opts.hasFrames && fps !== opts.currentFps ? `This drawing's timing will change to ${fps} fps` : '';
      warn.hidden = !warn.textContent;
      note.hidden = !note.textContent;
    };
    s.r.addEventListener('input', () => {
      start = clampStart(+s.r.value, duration, fps);
      if (end <= start) end = start + 1 / fps;
      preview.currentTime = start;
      update();
    });
    e.r.addEventListener('input', () => {
      endSet = true;
      end = Math.max(+e.r.value, start + 1 / fps);
      preview.currentTime = Math.max(0, Math.min(end, duration) - 0.05);
      update();
    });

    async function run(): Promise<void> {
      const smooth = smoothOn(), at = fps, from = start;
      const times = smooth ? smoothTimes(start, end, rate) : midTimes(sampleTimes(start, end, fps), end, fps);
      if (!times.length) return;
      importing = new AbortController();
      go.disabled = true;
      s.r.disabled = e.r.disabled = true;
      placeChips.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      bar.hidden = false;
      const ids = new Array<string>(times.length);
      try {
        await decodeFrames(file, times, w, h, (i, jpeg) => {
          const id = newId();
          ids[i] = id;
          assets.putBlob?.(id, jpeg);
          fill.style.width = `${Math.round(((i + 1) / times.length) * 100)}%`;
        }, importing.signal);
        let sound: Sound | null | undefined; // undefined: the drawing's sound stays as it is
        if (soundFrom === 'none') sound = null;
        else if (soundFrom !== 'keep') {
          try {
            const s = soundFrom === 'other' && other ? other : { name: soundName(file), ...(await takeSound(file)) };
            const asset = newId();
            assets.putBlob?.(asset, s.blob);
            // The video's own sound starts where the video was cut.
            sound = { asset, name: s.name, duration: s.duration, offset: soundFrom === 'own' ? from : 0, volume: 100 };
          } catch (err) { console.error('sound import failed', err); opts.say("The video is in, but its sound couldn't be read"); }
        }
        if (importing.signal.aborted) { finish(null); return; }
        const got = ids.filter(Boolean);
        if (!got.length) throw new Error('no frames decoded');
        const { frames, smooth: clip } = smooth ? smoothFrames(got, rate, at) : { frames: got, smooth: undefined };
        finish({ layer: { ...videoLayerFor(p, w, h, frames, mode), ...(clip ? { smooth: clip } : {}) }, fps: at, sound });
      } catch (err) {
        if ((err as Error).name === 'AbortError') { finish(null); return; }
        console.error('video import failed', err);
        opts.say('That video did not open');
        finish(null);
      }
    }

    const close = modal(box, () => !importing, () => {
      URL.revokeObjectURL(url);
      preview.removeAttribute('src');
      if (!done) { done = true; resolve(null); }
    });
    update();
    showSound();
  });
}
