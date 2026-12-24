import { ICONS } from './icons';

/** Small pieces of page that every panel is built from. */

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function iconButton(icon: keyof typeof ICONS, label: string, cls = 'bp-btn'): HTMLButtonElement {
  const b = el('button', cls);
  b.type = 'button';
  b.innerHTML = ICONS[icon];
  b.title = label;
  b.setAttribute('aria-label', label);
  return b;
}

export interface Slider { row: HTMLElement; input: HTMLInputElement; out: HTMLElement }

/** A labeled slider. `text`: what its value reads as, kept up to date (without it, the caller fills in `out`). */
export function slider(label: string, min: number, max: number, value: number, onInput: (v: number) => void, text?: (v: number) => string): Slider {
  const row = el('label', 'bp-row');
  row.appendChild(el('span', 'bp-row-label', label));
  const input = el('input', 'bp-range');
  input.type = 'range';
  input.min = String(min); input.max = String(max); input.value = String(value);
  row.appendChild(input);
  const out = el('span', 'bp-row-value');
  if (text) out.textContent = text(+input.value);
  input.addEventListener('input', () => { if (text) out.textContent = text(+input.value); onInput(+input.value); });
  row.appendChild(out);
  return { row, input, out };
}

export function chips<T extends string>(options: readonly T[], labels: Record<T, string>, value: T, onPick: (v: T) => void): HTMLElement {
  const wrap = el('div', 'bp-chips');
  const all: HTMLButtonElement[] = [];
  for (const o of options) {
    const c = el('button', 'bp-chip', labels[o]);
    c.type = 'button';
    c.classList.toggle('on', o === value);
    c.addEventListener('click', () => { all.forEach((x) => x.classList.toggle('on', x === c)); onPick(o); });
    all.push(c);
    wrap.appendChild(c);
  }
  return wrap;
}

/** A labeled row of choices: the name of the setting above them. */
export function choice<T extends string>(label: string, options: readonly T[], labels: Record<T, string>, value: T, onPick: (v: T) => void): HTMLElement {
  const box = el('div', 'bp-choice');
  box.append(el('div', 'bp-row-label bp-sub', label), chips(options, labels, value, onPick));
  return box;
}

/** Choices shown as pictures; the name is the tooltip. One stays marked. */
export function picks<T extends string>(cls: string, options: readonly T[], name: (v: T) => string, face: (v: T) => HTMLElement, value: T, onPick: (v: T) => void): HTMLElement {
  const wrap = el('div', cls);
  const all: HTMLButtonElement[] = [];
  for (const o of options) {
    const b = el('button', 'bp-pick');
    b.type = 'button';
    b.title = name(o);
    b.setAttribute('aria-label', name(o));
    b.appendChild(face(o));
    b.classList.toggle('on', o === value);
    b.addEventListener('click', () => { all.forEach((x) => x.classList.toggle('on', x === b)); onPick(o); });
    all.push(b);
    wrap.appendChild(b);
  }
  return wrap;
}
