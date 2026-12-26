import { mulberry32 } from '../model/rng';
import { el } from './dom';
import { ICONS } from './icons';

/**
 * How a video moves under the drawings, shown instead of told: the clip plays in two small pictures with a doodle on
 * top, once smooth and once a new picture with each new drawing, and under each one second as two rows of frames.
 */

/** What each row of the strip has in one second, and which one shows `t` seconds in. Pure. */
export function stripAt(t: number, fps: number, rate: number, smooth: boolean): { drawings: number; drawing: number; pictures: number; picture: number } {
  const u = Math.max(0, t) % 1, pictures = smooth ? rate : fps;
  return { drawings: fps, drawing: Math.min(fps - 1, Math.floor(u * fps + 1e-6)), pictures, picture: Math.min(pictures - 1, Math.floor(u * pictures + 1e-6)) };
}

/** The name and the small print under each picture; one without a name when there is nothing to choose. `sizes`: smooth, in steps. Pure. */
export function clipWords(fps: number, rate: number, sizes: readonly [string, string]): Array<[string, string]> {
  if (rate === fps) return [['', 'You draw on every picture of the video']];
  if (rate < fps) return [['', `The video has ${rate} pictures a second, so some show twice`]];
  return [['Smooth video', `${rate} pictures a second · ${sizes[0]}`], ['Steps with your drawings', `${fps} pictures a second · ${sizes[1]}`]];
}

/** The doodle for drawing `k`: a star in one line, never twice the same. Points around 0, about 1 big. Pure. */
export function doodleAt(k: number): Array<[number, number]> {
  const rnd = mulberry32(977 + k * 131), turn = (rnd() - 0.5) * 0.5;
  return Array.from({ length: 6 }, (_, i): [number, number] => {
    const a = -Math.PI / 2 + turn + (i * 4 * Math.PI) / 5, r = 0.88 + rnd() * 0.24;
    return [Math.cos(a) * r + (rnd() - 0.5) * 0.12, Math.sin(a) * r + (rnd() - 0.5) * 0.12];
  });
}

export interface ClipLook { fps: number; rate: number; start: number; end: number; smooth: boolean; sizes: readonly [string, string] }
export interface ClipChoice {
  root: HTMLElement;
  set(look: ClipLook): void;
  /** Holds still on this moment (a trim bar is moving), then plays on from `from`. */
  still(t: number, from: number): void;
  /** Plays no more (the import has begun, or the window closed). */
  stop(): void;
}

const PIC_H = 120, ROW_H = 10, ROW_GAP = 4;

/** `video`: the clip, muted; it is played here. */
export function clipChoice(video: HTMLVideoElement, onPick: (smooth: boolean) => void): ClipChoice {
  const root = el('div', 'bp-clips'), css = getComputedStyle(document.documentElement);
  const color = (name: string, or: string) => css.getPropertyValue(name).trim() || or;
  const accent = color('--bp-accent', '#8266b8'), pale = color('--bp-fill-3', '#cdbfe6');
  let look: ClipLook = { fps: 8, rate: 30, start: 0, end: 1, smooth: true, sizes: ['', ''] };
  const tiles = [true, false].map((smooth) => {
    const b = el('button', 'bp-btile bp-clip'), pic = el('canvas', 'bp-clip-pic'), rows = el('div', 'bp-clip-rows'), strip = el('canvas', 'bp-clip-strip');
    const icons = el('span', 'bp-clip-icons'), name = el('b'), say = el('span', 'bp-btile-name');
    b.type = 'button';
    icons.innerHTML = ICONS.pencil + ICONS.image;
    rows.append(icons, strip);
    b.append(pic, rows, name, say);
    b.addEventListener('click', () => onPick(smooth));
    root.appendChild(b);
    return { smooth, b, pic, strip, name, say, shown: '', step: -1, was: '' };
  });
  type Tile = (typeof tiles)[number];

  /** A canvas as big as it shows, in real px. */
  const fit = (c: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D => {
    const k = Math.min(2, window.devicePixelRatio || 1), W = Math.max(1, Math.round(w * k)), H = Math.round(h * k), g = c.getContext('2d')!;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; c.style.width = `${w}px`; c.style.height = `${h}px`; }
    g.setTransform(k, 0, 0, k, 0, 0);
    return g;
  };
  function paintPicture(t: Tile, drawing: number): void {
    const iw = video.videoWidth, ih = video.videoHeight;
    if (!iw || !ih) return;
    const room = Math.max(40, t.b.clientWidth - 8), s = Math.min(room / iw, PIC_H / ih), w = Math.round(iw * s), h = Math.round(ih * s), g = fit(t.pic, w, h);
    g.drawImage(video, 0, 0, w, h);
    // The doodle: a drawing of its own for every step, a little further each time.
    const r = Math.min(w, h) * 0.17, a = drawing * 0.8, x = w * (0.5 + 0.2 * Math.cos(a)), y = h * (0.3 + 0.08 * Math.sin(a)), pts = doodleAt(drawing);
    g.beginPath();
    pts.forEach(([px, py], i) => (i ? g.lineTo(x + px * r, y + py * r) : g.moveTo(x + px * r, y + py * r)));
    g.lineJoin = g.lineCap = 'round';
    g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(3, r * 0.34); g.stroke();
    g.strokeStyle = accent; g.lineWidth = Math.max(1.5, r * 0.16); g.stroke();
  }
  function paintStrip(t: Tile, at: ReturnType<typeof stripAt>): void {
    const key = Object.values(at).join();
    if (t.shown === key) return;
    t.shown = key;
    const w = Math.max(40, t.b.clientWidth - 32), g = fit(t.strip, w, ROW_H * 2 + ROW_GAP);
    g.clearRect(0, 0, w, ROW_H * 2 + ROW_GAP);
    const row = (n: number, on: number, y: number) => {
      const gap = n > 12 ? 1 : 2, cell = w / n;
      for (let i = 0; i < n; i++) { g.fillStyle = i === on ? accent : pale; g.fillRect(i * cell, y, Math.max(1, cell - gap), ROW_H); }
    };
    row(at.drawings, at.drawing, 0);
    row(at.pictures, at.picture, ROW_H + ROW_GAP);
  }

  let raf = 0, over = false, rest = 0, held = false;
  const choice = () => look.rate > look.fps;
  function frame(): void {
    raf = 0;
    if (over || !root.isConnected) return;
    raf = requestAnimationFrame(frame);
    const now = video.currentTime;
    if (!held && !video.seeking && (now >= look.end - 0.02 || now < look.start - 0.3 || video.ended)) { video.currentTime = look.start; return; }
    const t = Math.max(0, now - look.start), drawing = Math.floor(t * look.fps + 1e-6);
    for (const x of tiles) {
      if (x.b.hidden) continue;
      const smooth = x.smooth && choice(), step = Math.floor(t * (smooth ? look.rate : look.fps) + 1e-6), key = `${step} ${drawing} ${held ? now : ''} ${x.b.clientWidth}`;
      paintStrip(x, stripAt(t, look.fps, look.rate, smooth));
      if (key !== x.was && video.readyState >= 2) { x.was = key; paintPicture(x, drawing); }
    }
  }
  const play = () => { held = false; if (!over) void video.play().catch(() => { /* it stays a still picture */ }); };
  video.addEventListener('loadeddata', () => { play(); if (!raf) raf = requestAnimationFrame(frame); }, { once: true });

  return {
    root,
    set(next) {
      look = next;
      const words = clipWords(next.fps, next.rate, next.sizes);
      root.classList.toggle('one', words.length === 1);
      tiles.forEach((t, i) => {
        t.b.hidden = !words[i];
        if (!words[i]) return;
        [t.name.textContent, t.say.textContent] = words[i];
        t.name.hidden = !words[i][0];
        t.b.classList.toggle('on', words.length > 1 && t.smooth === next.smooth);
        t.b.setAttribute('aria-pressed', String(t.smooth === next.smooth));
        t.shown = t.was = '';
      });
    },
    still(t, from) {
      held = true;
      video.pause();
      video.currentTime = t;
      clearTimeout(rest);
      rest = window.setTimeout(() => { if (over) return; video.currentTime = from; play(); }, 700);
    },
    stop() { over = true; clearTimeout(rest); cancelAnimationFrame(raf); video.pause(); },
  };
}
