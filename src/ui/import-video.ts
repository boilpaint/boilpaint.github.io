import { ANIM_FPS, frameCount, MAX_ANIM_FRAMES } from '../model/anim';
import { newId } from '../model/project';
import type { AnimFps, Project, Sound, VideoLayer } from '../model/types';
import { clampStart, clipRate, estimateBytes, maxEnd, midTimes, sampleSize, sampleTimes, smoothTimes } from '../model/video-sampling';
import { hasSound, SoundError, takeSound } from '../media/sound';
import { fitClip, smoothFrames, videoLayerFor, videosIn, type VideoPlace } from '../model/video';
import { PLACE_LABELS, type PlaceMode } from '../model/presets';
import { PLACE_MODES } from './import-image';
import { decodeFrames, probeVideo } from '../media/video-decode';
import type { EditorAssets } from './editor';
import { button, modal } from './projects';
import { chips, el } from './tools';

export interface VideoImportResult { layer: Omit<VideoLayer, 'id' | 'kind'>; fps: AnimFps; place: VideoPlace; /** The drawing's new sound; null: none; undefined: leave it as it is. */ sound?: Sound | null }
/** What to call a sound: its file's name without the ending. */
export const soundName = (f: Blob): string => (((f as File).name ?? '').replace(/\.[^.]+$/, '') || 'Sound').slice(0, 80);

const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
const mb = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`);
/** From here on a drawing's file is slow to open, and may not open on a small device. */
const HUGE = 450e6;

/** One sheet of a small stack: a picture (cut to fit), or a plain sheet while there is none. */
function sheet(g: CanvasRenderingContext2D, img: CanvasImageSource | null, iw: number, ih: number, [x, y, w, h]: readonly [number, number, number, number], isNew: boolean, faint = false): void {
  const css = getComputedStyle(document.documentElement), accent = css.getPropertyValue('--bp-accent').trim() || '#8266b8';
  g.save();
  g.globalAlpha = faint ? 0.3 : 1;
  g.beginPath();
  g.roundRect(x, y, w, h, 5);
  g.save();
  g.shadowColor = 'rgba(40,25,70,0.35)'; g.shadowBlur = 5; g.shadowOffsetY = 1.5;
  g.fillStyle = '#efe8f8';
  g.fill();
  g.restore();
  g.save();
  g.clip();
  if (img && iw && ih) { const k = Math.max(w / iw, h / ih); g.drawImage(img, x + (w - iw * k) / 2, y + (h - ih * k) / 2, iw * k, ih * k); }
  g.restore();
  g.lineWidth = isNew ? 3 : 1.5;
  g.strokeStyle = isNew ? accent : '#ffffff';
  g.stroke();
  g.restore();
}

/**
 * The import window: trim the clip, pick the frame rate it is sampled at, then decode. Each frame is stored as a JPEG
 * asset as it arrives (frames of a cancelled import are left unreferenced and cleaned up when the drawing closes).
 * Resolves null when cancelled or when the clip can't be used (after telling the person why).
 */
export async function openVideoImport(file: Blob, p: Project, assets: EditorAssets,
  opts: { defaultFps: AnimFps; hasFrames: boolean; currentFps: AnimFps; places: VideoPlace[]; say(msg: string): void }): Promise<VideoImportResult | null> {
  let info;
  try { info = await probeVideo(file); } catch (e) { console.error('video probe failed', e); opts.say('That video did not open'); return null; }
  if (!Number.isFinite(info.duration) || info.duration <= 0 || !info.width || !info.height) { opts.say('That video did not open'); return null; }
  if (info.duration < 1 / ANIM_FPS[ANIM_FPS.length - 1]) { opts.say('That clip is too short'); return null; }
  const there = videosIn(p), count = frameCount(p);
  let place = opts.places[0];
  /** Whether another video stays in the drawing: they share its frame rate. */
  const beside = () => there.some((v) => !('replace' in place && place.replace === v.id));
  let mode: PlaceMode = beside() ? 'fill' : 'fit'; // a window shows what is under the picture anywhere on it
  let [w, h] = sampleSize(info.width, info.height, info.rotation, p.width, p.height, mode);
  const duration = info.duration;

  return new Promise((resolve) => {
    let fps: AnimFps = beside() ? opts.currentFps : opts.defaultFps;
    let start = 0;
    // Until End is moved it is as late as the frame rate allows, or, beside another video, where the drawing ends.
    const lastEnd = () => Math.min(maxEnd(start, fps, duration), beside() ? start + count / fps : Infinity);
    let end = lastEnd(), endSet = false;
    let loops = there.length > 0; // a clip shorter than the drawing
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
    if (there.length) {
      // Where it goes, shown with the pictures themselves: this clip has the colored rim.
      const swapOnly = opts.places.every((x) => 'replace' in x);
      box.insertBefore(el('div', 'bp-row-label bp-sub', swapOnly ? 'It takes the place of' : 'Where it goes'), preview.nextSibling);
      const tiles = el('div', 'bp-vplaces');
      const old = (id: string) => assets.get(there.find((v) => v.id === id)?.asset ?? '') ?? null;
      const mid = there[there.length - 1];
      const label = (x: VideoPlace) => ('at' in x ? (x.at === 'under' ? 'Under it' : 'On top') : swapOnly ? there.find((v) => v.id === x.replace)?.name ?? 'Video' : 'Instead');
      const all = opts.places.map((x) => {
        const b = el('button', 'bp-btile'), c = el('canvas', 'bp-vplace'), dpr = window.devicePixelRatio || 1;
        b.type = 'button';
        b.append(c, el('span', 'bp-btile-name', label(x)));
        c.width = Math.round(96 * dpr); c.height = Math.round(72 * dpr);
        const paint = () => {
          const g = c.getContext('2d')!, k = Math.min(52 / p.width, 58 / p.height), sw = p.width * k, sh = p.height * k;
          const back = [48 - sw / 2 - 11, 36 - sh / 2 - 4, sw, sh] as const, front = [48 - sw / 2 + 11, 36 - sh / 2 + 4, sw, sh] as const;
          const was = old('replace' in x ? x.replace : mid.id), clip = (r: typeof back) => sheet(g, preview.videoWidth ? preview : null, preview.videoWidth, preview.videoHeight, r, true);
          const kept = (r: typeof back, faint = false) => sheet(g, was, was?.width ?? 0, was?.height ?? 0, r, false, faint);
          g.setTransform(dpr, 0, 0, dpr, 0, 0);
          g.clearRect(0, 0, 96, 72);
          if ('replace' in x) { kept(back, true); clip(front); } else if (x.at === 'under') { clip(back); kept(front); } else { kept(back); clip(front); }
        };
        b.addEventListener('click', () => {
          if (importing) return;
          place = x;
          fps = beside() ? opts.currentFps : fps;
          if (!endSet) end = lastEnd();
          showFps();
          mark();
          update();
        });
        tiles.appendChild(b);
        return { x, b, paint };
      });
      const mark = () => { for (const t of all) t.b.classList.toggle('on', t.x === place); };
      const paint = () => { for (const t of all) t.paint(); };
      preview.addEventListener('loadeddata', paint);
      preview.addEventListener('seeked', paint);
      void assets.ensure?.call(assets, there.map((v) => v.asset))?.then(paint);
      paint();
      mark();
      box.insertBefore(tiles, preview.nextSibling!.nextSibling);
    }
    const s = range('Start'), e = range('End');
    const fpsLabels = Object.fromEntries(ANIM_FPS.map((f) => [String(f), String(f)])) as Record<string, string>;
    const fpsBox = el('div');
    const showFps = () => { fpsBox.hidden = beside(); fpsBox.replaceChildren(...(beside() ? [] : [el('div', 'bp-row-label bp-sub', 'Frames you draw on, per second'), chips(ANIM_FPS.map(String), fpsLabels, String(fps), (v) => {
      if (importing) return;
      fps = +v as AnimFps;
      if (!endSet) end = lastEnd();
      update();
    })])); };
    showFps();
    box.appendChild(fpsBox);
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
    const ends = el('div');
    ends.append(el('div', 'bp-row-label bp-sub', 'When it ends before the drawing does'), chips<'over' | 'hold'>(['over', 'hold'], { over: 'It starts over', hold: 'It holds its last picture' },
      loops ? 'over' : 'hold', (v) => { if (!importing) loops = v === 'over'; }));
    box.appendChild(ends);
    const summary = el('p', 'bp-vimport-sum');
    const note = el('p', 'bp-note');
    const warn = el('p', 'bp-note bp-warn');
    const bar = el('div', 'bp-progress');
    const fill = el('div', 'bp-progress-fill');
    bar.appendChild(fill);
    bar.hidden = true;
    const foot = el('div', 'bp-vimport-foot'); // what comes out of it stays in view under the choices
    foot.append(summary, note, warn, bar);
    box.appendChild(foot);

    const actions = el('div', 'bp-actions');
    const cancel = button('Cancel', '', () => { if (importing) importing.abort(); else finish(null); });
    const go = button('Import', 'primary', () => void run());
    actions.append(cancel, go);
    foot.appendChild(actions);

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
    box.insertBefore(soundBox, foot);

    /** What the videos already here take, by layer id. */
    const sizes = new Map(there.map((v) => [v.id, [...new Set([...v.frames, ...(v.smooth?.frames ?? [])])].reduce((sum, id) => sum + (assets.blob?.(id)?.size ?? 0), 0)]));
    const update = () => {
      const limit = maxEnd(start, fps, duration);
      const clamped = end > limit + 1e-6;
      if (clamped) end = limit;
      if (end <= start) end = Math.min(duration, start + 1 / fps);
      s.r.value = String(start); e.r.value = String(end);
      s.out.textContent = fmt(start); e.out.textContent = fmt(end);
      const n = sampleTimes(start, end, fps).length;
      under.hidden = rate <= fps;
      ends.hidden = n >= count || !n;
      const bytes = estimateBytes(smoothOn() ? smoothTimes(start, end, rate).length : n, w, h);
      summary.textContent = n ? `→ ${n} ${beside() ? 'frames' : 'frames to draw on'} · about ${mb(bytes)}` : 'Too short for one frame at this frame rate';
      go.disabled = n === 0 || !!importing || reading;
      const limited = limit < duration - 1e-6 && (clamped || end >= limit - 1e-6);
      note.textContent = limited ? `Up to ${MAX_ANIM_FRAMES} frames at this frame rate` : '';
      const total = bytes + there.reduce((sum, v) => sum + ('replace' in place && place.replace === v.id ? 0 : sizes.get(v.id)!), 0);
      warn.textContent = opts.hasFrames && fps !== opts.currentFps ? `This drawing's timing will change to ${fps} fps`
        : beside() && n > count ? `The drawing gets longer: ${count} → ${n} frames`
          : total > HUGE ? `This makes a very big drawing (about ${mb(total)}). A shorter clip opens and backs up more easily` : '';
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
        finish({ layer: fitClip({ ...videoLayerFor(p, w, h, frames, mode), ...(clip ? { smooth: clip } : {}) }, count, loops), fps: at, place, sound });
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
