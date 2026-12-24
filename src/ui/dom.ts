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

/** Another icon and name for a button that turns into its opposite (play and pause); the same ones are left alone. */
export function setIcon(b: HTMLButtonElement, icon: keyof typeof ICONS, label: string): void {
  if (b.title === label) return;
  b.innerHTML = ICONS[icon];
  b.title = label;
  b.setAttribute('aria-label', label);
}

/** A button with an icon and a word; `label` is the longer name it goes by. The word hides where it gets narrow (.bp-word). */
export function wordButton(icon: keyof typeof ICONS, word: string, label: string, cls = ''): HTMLButtonElement {
  const b = iconButton(icon, label, `bp-btn ${cls}`.trim());
  b.appendChild(el('span', 'bp-word', word));
  return b;
}

/** The small triangle that says there is more behind something. */
export const caret = (): HTMLElement => el('i', 'bp-caret');

export const heading = (text: string): HTMLElement => el('h3', 'bp-h', text);

type Part = HTMLElement | null | undefined | false;
const filled = (tag: 'section' | 'div', cls: string, parts: Part[]): HTMLElement => { const e = el(tag, cls); e.append(...parts.filter((x): x is HTMLElement => !!x)); return e; };
/** Things that belong together. */
export const group = (...parts: Part[]): HTMLElement => filled('section', '', parts);
/** The inside of a popover, in groups. */
export const panel = (...groups: Part[]): HTMLElement => filled('div', 'bp-panel bp-groups', groups);

/** A line of a menu: an icon and what it does. */
export function menuItem(icon: keyof typeof ICONS, label: string, fn: () => void, cls: '' | 'danger' = ''): HTMLButtonElement {
  const b = el('button', `bp-mi ${cls}`.trim());
  b.type = 'button';
  b.innerHTML = ICONS[icon];
  b.append(label);
  b.addEventListener('click', fn);
  return b;
}

/** One of a few, as joined buttons (`small`: in small text, for four or more; `two`: two to a line, where it's narrow). */
export function segment<T extends string>(options: readonly T[], labels: Record<T, string>, value: T | null, onPick: (v: T) => void, cls: '' | 'small' | 'two' = ''): HTMLElement {
  return oneOf(`bp-seg ${cls}`.trim(), '', options, labels, value, onPick);
}

export interface Fold { root: HTMLDetailsElement; body: HTMLElement; say(words: string): void }
/** One line that says how something is set, and opens to its settings. */
export function fold(label: string, words: string, cls: '' | 'fill' = ''): Fold {
  const root = el('details', `bp-fold ${cls}`.trim()), line = el('summary'), out = el('span', 'bp-fold-words', words), body = el('div', 'bp-fold-body');
  line.append(el('span', '', label), out, caret());
  root.append(line, body);
  return { root, body, say: (w) => { out.textContent = w; } };
}

/** A small menu under a button, inside `holder`: a second tap on the button or a tap anywhere else closes it. */
export function dropMenu(holder: HTMLElement, button: HTMLElement, fill: (menu: HTMLElement, close: () => void) => void): void {
  const open = holder.querySelector(':scope > .bp-menu');
  if (open) { open.dispatchEvent(new Event('bp-close')); return; }
  const menu = el('div', 'bp-menu');
  const off = (e: Event) => { const t = e.target as Node; if (!menu.contains(t) && !button.contains(t)) close(); };
  const close = () => { menu.remove(); button.classList.remove('open'); document.removeEventListener('pointerdown', off, true); };
  menu.addEventListener('bp-close', close);
  document.addEventListener('pointerdown', off, true);
  button.classList.add('open');
  fill(menu, close);
  holder.append(menu);
}

/** A control with its name beside it. */
export function labelled(label: string, content: HTMLElement): HTMLElement {
  const box = el('div', 'bp-lab');
  box.append(el('span', '', label), content);
  return box;
}

/** On or off: a line with a switch at its end. */
export function switchRow(label: string, on: boolean, set: (on: boolean) => void, title = ''): HTMLLabelElement {
  const line = el('label', 'bp-line'), box = el('input', 'bp-sw');
  box.type = 'checkbox';
  box.setAttribute('role', 'switch');
  box.checked = on;
  box.addEventListener('change', () => set(box.checked));
  line.title = title;
  line.append(el('span', '', label), box);
  return line;
}

/** A number to go up or down by one. */
export function stepper(value: number, min: number, max: number, onPick: (v: number) => void, name: string): HTMLElement {
  const box = el('div', 'bp-stp'), out = el('b'), ends: HTMLButtonElement[] = [];
  const show = () => { out.textContent = String(value); ends[0].disabled = value <= min; ends[1].disabled = value >= max; };
  for (const [sign, by, what] of [['\u2212', -1, 'fewer'], ['+', 1, 'more']] as const) {
    const b = el('button', '', sign);
    b.type = 'button';
    b.setAttribute('aria-label', `${name}: ${what}`);
    b.addEventListener('click', () => { value += by; show(); onPick(value); });
    ends.push(b);
  }
  show();
  box.append(ends[0], out, ends[1]);
  return box;
}

export interface Slider { row: HTMLElement; input: HTMLInputElement; out: HTMLElement; set(v: number): void }

/** A labeled slider. `text`: what its value reads as, kept up to date (without it, the caller fills in `out`). */
export function slider(label: string, min: number, max: number, value: number, onInput: (v: number) => void, text?: (v: number) => string): Slider {
  const row = el('label', 'bp-row');
  row.appendChild(el('span', 'bp-row-label', label));
  const input = el('input', 'bp-range');
  input.type = 'range';
  input.min = String(min); input.max = String(max); input.value = String(value);
  row.appendChild(input);
  const out = el('span', 'bp-row-value');
  const show = () => {
    if (text) out.textContent = text(+input.value);
    row.dataset.at = +input.value <= min ? 'min' : +input.value >= max ? 'max' : ''; // empty and full bars have no marker
  };
  input.addEventListener('input', () => { show(); onInput(+input.value); });
  row.appendChild(out);
  show();
  return { row, input, out, set: (v) => { input.value = String(v); show(); } };
}

function oneOf<T extends string>(cls: string, item: string, options: readonly T[], labels: Record<T, string>, value: T | null, onPick: (v: T) => void): HTMLElement {
  const wrap = el('div', cls);
  const all: HTMLButtonElement[] = [];
  for (const o of options) {
    const c = el('button', item, labels[o]);
    c.type = 'button';
    c.classList.toggle('on', o === value);
    c.addEventListener('click', () => { all.forEach((x) => x.classList.toggle('on', x === c)); onPick(o); });
    all.push(c);
    wrap.appendChild(c);
  }
  return wrap;
}

/** One of many: they take as many lines as they need (`four`: four to a line, in small text). */
export function chips<T extends string>(options: readonly T[], labels: Record<T, string>, value: T, onPick: (v: T) => void, cls = ''): HTMLElement {
  return oneOf(`bp-chips ${cls}`.trim(), 'bp-chip', options, labels, value, onPick);
}

/** One of a few with the setting's name above: joined buttons, or loose ones when there are many (or as you say). */
export function choice<T extends string>(label: string, options: readonly T[], labels: Record<T, string>, value: T, onPick: (v: T) => void, as: 'chips' | 'segment' = options.length > 4 ? 'chips' : 'segment'): HTMLElement {
  const box = el('div', 'bp-choice');
  box.append(el('div', 'bp-sub', label), (as === 'chips' ? chips : segment)(options, labels, value, onPick));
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
