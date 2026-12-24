import { caret, el, iconButton, wordButton } from './dom';

/**
 * The top bar: two panels, as wide as the side panels under them, and nothing in between. On the left the way back, the
 * drawing by its name (its menu) and undo / redo; on the right what to add, the view, export and hide everything.
 */
export interface TopBarHost {
  back(): void;
  undo(): void;
  redo(): void;
  /** Opens (or closes) a menu under the panel its button is in. */
  menu(what: 'drawing' | 'add' | 'view', button: HTMLElement, panel: HTMLElement): void;
  layers(button: HTMLElement): void;
  export(): void;
  hide(): void;
}

export interface TopBar { root: HTMLElement; left: HTMLElement; right: HTMLElement; undo: HTMLButtonElement; redo: HTMLButtonElement; setName(name: string): void }

export function buildTopBar(host: TopBarHost): TopBar {
  const root = el('header', 'bp-topbar'), left = el('div', 'bp-tb left'), right = el('div', 'bp-tb right');
  const on = <B extends HTMLButtonElement>(b: B, fn: (b: B) => void): B => { b.addEventListener('click', () => fn(b)); return b; };

  const name = on(iconButton('paper', 'This drawing: paper, print and scan, boil, sound', 'bp-btn bp-name'), (b) => host.menu('drawing', b, left)); // (the icon shows where the name has no room)
  const text = el('span');
  name.append(text, caret());
  const undo = on(iconButton('undo', 'Undo', 'bp-btn bp-tb-undo'), host.undo), redo = on(iconButton('redo', 'Redo', 'bp-btn bp-tb-undo'), host.redo);
  left.append(on(iconButton('back', 'Back to projects'), host.back), name, undo, redo);

  const sep = () => el('i', 'bp-sep');
  right.append(
    on(wordButton('plus', 'Add', 'Add a picture, video, sound or sticker'), (b) => host.menu('add', b, right)), sep(),
    on(wordButton('studio', 'View', 'View: layout, colors, size of buttons, drawing hand'), (b) => host.menu('view', b, right)), sep(),
    on(wordButton('export', 'Export', 'Export'), host.export), sep(),
    on(iconButton('layers', 'Layers', 'bp-btn bp-tb-layers'), host.layers),
    on(iconButton('focus', 'Hide everything but the canvas'), host.hide),
  );
  root.append(left, el('i', 'bp-tb-gap'), right);
  return { root, left, right, undo, redo, setName: (n) => { text.textContent = n; } };
}
