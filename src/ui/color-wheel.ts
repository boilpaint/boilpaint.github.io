import { hexToRgb, hsvToRgb, isHex, rgbToHex, rgbToHsv } from './palette-panel';
import { el } from './tools';

export interface ColorWheel {
  root: HTMLElement;
  /** Show a color picked somewhere else (keeps the hue when the color is gray). `fresh`: it is about another color now, with nothing to go back to. */
  set(c: string, fresh?: boolean): void;
}

/**
 * A hue ring around a saturation/brightness square. Drag on the ring to change the hue, in the square for how vivid
 * and how light. Below, or beside it between two other things: the color's code, with the color before it at its start
 * (tap to go back). Sizes itself to its box.
 */
export function colorWheel(initial: string, onPick: (c: string) => void, beside?: { over: HTMLElement; under: HTMLElement }): ColorWheel {
  let [h, s, v] = rgbToHsv(...hexToRgb(initial));
  let shown = rgbToHex(...hsvToRgb(h, s, v));
  let before = shown; // the color until the last pick

  const root = el('div', 'bp-wheel' + (beside ? ' beside' : ''));
  const box = el('div', 'bp-wheel-box');
  const cv = el('canvas', 'bp-wheel-canvas');
  const ringKnob = el('div', 'bp-knob bp-wheel-ringknob');
  const svKnob = el('div', 'bp-knob');
  box.append(cv, ringKnob, svKnob);
  const code = el('div', 'bp-code'), was = el('button', 'bp-was');
  was.type = 'button';
  was.title = 'Back to the color before';
  was.setAttribute('aria-label', was.title);
  const hex = el('input', 'bp-hex');
  hex.type = 'text'; hex.maxLength = 7; hex.spellcheck = false; hex.autocomplete = 'off';
  hex.setAttribute('aria-label', 'Color code');
  code.append(hex, was);
  if (beside) {
    const col = el('div', 'bp-wheel-col');
    col.append(beside.over, code, beside.under);
    root.append(box, col);
  } else root.append(box, code);

  let size = 0, ringW = 0, sq = 0;
  let svCache: { hue: number; img: OffscreenCanvas } | null = null;
  let ringCache: OffscreenCanvas | null = null;

  const layout = () => {
    if (!box.clientWidth) return; // not on the page now
    const dpr = window.devicePixelRatio || 1;
    const css = Math.max(120, Math.floor(box.clientWidth));
    box.style.height = css + 'px';
    const px = Math.round(css * dpr);
    if (px !== size) {
      size = px;
      cv.width = cv.height = px;
      ringW = Math.round(px * 0.11);
      sq = Math.floor(((px / 2 - ringW - px * 0.03) * 2) / Math.SQRT2);
      ringCache = null; svCache = null;
    }
    paint();
  };

  const paint = () => {
    was.style.background = before;
    was.hidden = before === shown;
    if (document.activeElement !== hex) hex.value = shown;
    if (!size) return;
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, size, size);
    if (!ringCache) {
      ringCache = new OffscreenCanvas(size, size);
      const rg = ringCache.getContext('2d')!;
      const cg = rg.createConicGradient(0, size / 2, size / 2);
      for (let i = 0; i <= 12; i++) cg.addColorStop(i / 12, `hsl(${i * 30}, 100%, 50%)`);
      rg.fillStyle = cg;
      rg.beginPath();
      rg.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
      rg.arc(size / 2, size / 2, size / 2 - ringW, 0, Math.PI * 2, true);
      rg.fill('evenodd');
    }
    g.drawImage(ringCache, 0, 0);
    if (!svCache || svCache.hue !== h) {
      const img = svCache?.img ?? new OffscreenCanvas(sq, sq);
      const c = img.getContext('2d')!;
      c.fillStyle = `hsl(${h}, 100%, 50%)`;
      c.fillRect(0, 0, sq, sq);
      const white = c.createLinearGradient(0, 0, sq, 0);
      white.addColorStop(0, '#fff'); white.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = white; c.fillRect(0, 0, sq, sq);
      const black = c.createLinearGradient(0, 0, 0, sq);
      black.addColorStop(0, 'rgba(0,0,0,0)'); black.addColorStop(1, '#000');
      c.fillStyle = black; c.fillRect(0, 0, sq, sq);
      svCache = { hue: h, img };
    }
    const o = (size - sq) / 2;
    g.drawImage(svCache.img, o, o);
    // knobs (in CSS %)
    const a = (h / 360) * Math.PI * 2, rr = (size / 2 - ringW / 2) / size;
    ringKnob.style.left = (0.5 + Math.cos(a) * rr) * 100 + '%';
    ringKnob.style.top = (0.5 + Math.sin(a) * rr) * 100 + '%';
    ringKnob.style.background = `hsl(${h}, 100%, 50%)`;
    svKnob.style.left = ((o + s * sq) / size) * 100 + '%';
    svKnob.style.top = ((o + (1 - v) * sq) / size) * 100 + '%';
    svKnob.style.background = shown;
  };

  const emit = () => {
    shown = rgbToHex(...hsvToRgb(h, s, v));
    paint();
    onPick(shown);
  };

  let mode: 'ring' | 'sv' | null = null;
  box.style.touchAction = 'none';
  const at = (e: PointerEvent, start: boolean) => {
    const r = box.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * size, y = ((e.clientY - r.top) / r.height) * size;
    const dx = x - size / 2, dy = y - size / 2;
    if (start) mode = Math.hypot(dx, dy) > size / 2 - ringW - size * 0.02 ? 'ring' : 'sv';
    if (mode === 'ring') {
      h = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    } else {
      const o = (size - sq) / 2;
      s = Math.min(1, Math.max(0, (x - o) / sq));
      v = 1 - Math.min(1, Math.max(0, (y - o) / sq));
    }
    emit();
  };
  box.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    before = shown;
    try { box.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    at(e, true);
  });
  box.addEventListener('pointermove', (e) => { if (mode && box.hasPointerCapture(e.pointerId)) at(e, false); });
  const end = () => { mode = null; };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  was.addEventListener('click', () => { set(before); onPick(shown); });
  hex.addEventListener('input', () => {
    const t = hex.value.trim();
    if (!isHex(t)) return;
    set(t.startsWith('#') ? t : '#' + t);
    onPick(shown);
  });
  hex.addEventListener('blur', paint);

  function set(c: string, fresh = false): void {
    const [r, g, b] = hexToRgb(c), last = shown;
    const [nh, ns, nv] = rgbToHsv(r, g, b);
    if (ns > 0 && nv > 0) h = nh; // grays keep the hue the ring is on
    s = ns; v = nv;
    shown = rgbToHex(r, g, b);
    if (fresh) before = shown; else if (last !== shown) before = last;
    paint();
  }

  new ResizeObserver(layout).observe(box);
  requestAnimationFrame(layout);
  return { root, set };
}
