import { assetsToDecode } from '../model/assets';
import { saveDrawingAsSticker, stickerSaveMessage } from './stickers';
import { decodeBitmap } from '../render/assets';
import { CANVAS_PRESETS, clampCanvasSize, closestPreset, matchCanvasSize } from '../model/presets';
import { probeVideo } from '../media/video-decode';
import { isVideoFile } from '../model/video-sampling';
import { createProject, newId } from '../model/project';
import type { Project } from '../model/types';
import { deleteProject, getAssets, listProjects, loadProject, putAsset, saveProject, type ProjectMeta } from '../storage/db';
import { openBoilFile, saveBoilFile } from '../storage/file';
import { saveOrShare } from './share';
import { el, safeStorage } from './tools';
import { RestoreStopped, backupAll, backupDue, isBackupFile, readBackupLog, restoreBackup, writeBackupLog, type RestoreResult } from '../storage/backup';
import { handleOpened, nativeBridge, onNative, savesInFlight } from '../platform/native';
import { appBackupState, autoBackupDue, readAutoLog, runAutoBackup } from '../storage/autobackup';
import { MOVE_HASH, MOVE_WAIT_MS, NEW_HOME, isOldHome, newHomeIsUp, newOrigin, parseMoveMessage, OLD_HOMES } from '../storage/move';

export interface ProjectsDeps {
  onOpen(id: string): void;
  /** A new project to open (saved already when storage works; `assets` only when it does not). */
  onCreated(p: Project, assets?: Map<string, Blob>, video?: Blob): void;
  /** False when IndexedDB is unavailable: drawings are kept in memory only. */
  storageOk: boolean;
}

const BACKGROUNDS = ['#ffffff', '#fff6dc', '#ffe3ec', '#dff3ff', '#e5f7e1', '#2b2840'];
export const fileName = (name: string) => (name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'drawing') + '.boil';

/**
 * A small modal over the screen; returns a close function. Backdrop/Escape close it unless `canDismiss` says no.
 * `onClose` runs once however it closes.
 */
export function modal(content: HTMLElement, canDismiss: () => boolean = () => true, onClose?: () => void): () => void {
  const back = el('div', 'bp-modal-back');
  const box = el('div', 'bp-modal');
  box.appendChild(content);
  back.appendChild(box);
  let open = true;
  const close = () => {
    if (!open) return;
    open = false;
    back.remove();
    document.removeEventListener('keydown', onKey);
    onClose?.();
  };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && canDismiss()) close(); };
  back.addEventListener('pointerdown', (e) => { if (e.target === back && canDismiss()) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(back);
  return close;
}

export function button(label: string, cls: string, fn: () => void): HTMLButtonElement {
  const b = el('button', 'bp-mbtn ' + cls, label);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
}

function aspectIcon(w: number, h: number): HTMLElement {
  const box = el('span', 'bp-aspect');
  const k = 34 / Math.max(w, h);
  box.style.width = Math.round(w * k) + 'px';
  box.style.height = Math.round(h * k) + 'px';
  return box;
}

export function openNewCanvasDialog(onCreate: (opts: { width: number; height: number; background: string }) => void,
  opts: { match?: [number, number] } = {}): void {
  const box = el('div', 'bp-newcanvas');
  box.appendChild(el('h2', 'bp-modal-title', 'New Canvas'));
  box.appendChild(el('div', 'bp-row-label', 'Aspect ratio'));
  // "Match": the imported file's own shape, sized like the presets. It comes first and is picked when given.
  const presets = opts.match ? [{ label: 'Match', w: opts.match[0], h: opts.match[1] }, ...CANVAS_PRESETS] : CANVAS_PRESETS;
  let [w, h] = opts.match ?? [1080, 1920];
  let bg = BACKGROUNDS[0];
  const grid = el('div', 'bp-presets');
  const wIn = el('input', 'bp-num'), hIn = el('input', 'bp-num');
  for (const i of [wIn, hIn]) { i.type = 'number'; i.inputMode = 'numeric'; i.min = '16'; i.max = '4096'; }
  const res = el('span', 'bp-res');
  const presetBtns: HTMLButtonElement[] = [];
  const sync = (fromPreset = false) => {
    const [cw, ch] = clampCanvasSize(+wIn.value || 0, +hIn.value || 0);
    w = cw; h = ch;
    res.textContent = `${w} × ${h}`;
    let on = false; // only one lights up when Match equals a preset
    presets.forEach((p, i) => { const hit = !on && p.w === w && p.h === h; on ||= hit; presetBtns[i].classList.toggle('on', hit); });
    if (fromPreset) { wIn.value = String(w); hIn.value = String(h); }
  };
  presets.forEach((p) => {
    const b = el('button', 'bp-preset');
    b.type = 'button';
    b.append(aspectIcon(p.w, p.h), el('span', '', p.label));
    b.addEventListener('click', () => { wIn.value = String(p.w); hIn.value = String(p.h); sync(true); });
    presetBtns.push(b);
    grid.appendChild(b);
  });
  wIn.value = String(w); hIn.value = String(h);
  wIn.addEventListener('input', () => sync());
  hIn.addEventListener('input', () => sync());
  box.appendChild(grid);

  const custom = el('div', 'bp-custom');
  custom.append(el('span', 'bp-row-label', 'Custom'), wIn, el('span', '', '×'), hIn);
  box.appendChild(custom);

  box.appendChild(el('div', 'bp-row-label', 'Background'));
  const sw = el('div', 'bp-bgs');
  BACKGROUNDS.forEach((c) => {
    const b = el('button', 'bp-bg' + (c === bg ? ' on' : ''));
    b.type = 'button';
    b.style.background = c;
    b.setAttribute('aria-label', 'Background ' + c);
    b.addEventListener('click', () => { bg = c; sw.querySelectorAll('.bp-bg').forEach((x) => x.classList.toggle('on', x === b)); });
    sw.appendChild(b);
  });
  box.appendChild(sw);

  const resRow = el('div', 'bp-res-row');
  resRow.append(el('span', 'bp-row-label', 'Resolution'), res);
  box.appendChild(resRow);
  sync();

  const actions = el('div', 'bp-actions');
  const close = modal(box);
  actions.append(
    button('Cancel', '', close),
    button('Create', 'primary', () => {
      sync();
      close();
      onCreate({ width: w, height: h, background: bg });
    }),
  );
  box.appendChild(actions);
}

function askText(title: string, value: string, ok: string, done: (v: string) => void): void {
  const box = el('div');
  box.appendChild(el('h2', 'bp-modal-title', title));
  const input = el('input', 'bp-text');
  input.type = 'text'; input.value = value; input.maxLength = 60;
  box.appendChild(input);
  const actions = el('div', 'bp-actions');
  const close = modal(box);
  const go = () => { const v = input.value.trim(); close(); if (v) done(v); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  actions.append(button('Cancel', '', close), button(ok, 'primary', go));
  box.appendChild(actions);
  input.focus();
  input.select();
}

function confirmDelete(name: string, done: () => void): void {
  const box = el('div');
  box.appendChild(el('h2', 'bp-modal-title', 'Delete this drawing?'));
  box.appendChild(el('p', 'bp-note', `"${name}" will be gone for good. Save it as a file first if you might want it back.`));
  const actions = el('div', 'bp-actions');
  const close = modal(box);
  actions.append(button('Keep it', '', close), button('Delete', 'danger', () => { close(); done(); }));
  box.appendChild(actions);
}

async function duplicate(id: string): Promise<void> {
  const [p, assets] = await Promise.all([loadProject(id), getAssets(id)]);
  if (!p) return;
  const now = Date.now();
  const copy: Project = { ...p, id: newId(), name: `${p.name} copy`, createdAt: now, updatedAt: now };
  for (const [aid, blob] of assets) await putAsset(copy.id, aid, blob);
  await saveProject(copy);
}

/** Decodes the drawing's pictures (not video frames: stickers leave video out). */
async function decodeBlobs(blobs: Map<string, Blob>, p: Project): Promise<{ bitmaps: Map<string, ImageBitmap> }> {
  const bitmaps = new Map<string, ImageBitmap>();
  const wanted = assetsToDecode(p, blobs.keys());
  for (const [id, b] of blobs) { if (!wanted.has(id)) continue; try { bitmaps.set(id, await decodeBitmap(b)); } catch { /* left out of the thumbnail */ } }
  return { bitmaps };
}

async function exportFile(id: string): Promise<void> {
  const [p, assets] = await Promise.all([loadProject(id), getAssets(id)]);
  if (!p) return;
  await saveOrShare(await saveBoilFile(p, assets), fileName(p.name));
}

const restoredText = (r: RestoreResult): string => {
  const parts = [`${r.added} drawing${r.added === 1 ? '' : 's'} added`];
  if (r.copied) parts.push(r.copied === 1 ? '1 other version added as a copy' : `${r.copied} other versions added as copies`);
  if (r.skipped) parts.push(`${r.skipped} already here`);
  return parts.join(', ');
};
/** What to say when a restore stops partway (storage full, say), or fails before anything arrived. */
const stoppedText = (e: unknown, fallback: string): string =>
  e instanceof RestoreStopped ? `${restoredText(e.done)}, then it stopped. The device may be full.` : fallback;
/** "today", "yesterday", "5 days ago". */
export const ago = (ms: number): string => {
  const d = Math.floor(ms / 86_400_000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};

export function nextDrawingName(names: string[]): string {
  let n = 0;
  for (const name of names) {
    const m = /^Drawing (\d+)$/.exec(name);
    if (m) n = Math.max(n, +m[1]);
  }
  return `Drawing ${n + 1}`;
}

/**
 * In the Android app: save a backup to the chosen folder when one is due (or `force`, right after a folder is picked).
 * Runs one at a time; reads the drawings fresh, so it also works while a drawing is open.
 */
let autoRunning: Promise<'saved' | 'no-folder' | 'failed' | 'skipped'> | null = null;
export function maybeAutoBackup(force = false): Promise<'saved' | 'no-folder' | 'failed' | 'skipped'> {
  const bridge = nativeBridge();
  if (!bridge) return Promise.resolve('skipped');
  // A forced run (a folder was just picked) waits for any run already going, then goes to the new folder.
  if (autoRunning) return force ? autoRunning.then(() => maybeAutoBackup(true)) : autoRunning;
  // While a file is being saved, packing every drawing too would double the memory: try again later.
  if (!force && savesInFlight()) return Promise.resolve('skipped');
  autoRunning = (async () => {
    try {
      if (!bridge.backupFolderName()) return 'no-folder';
      const metas = await listProjects();
      const lastChange = Math.max(0, ...metas.map((m) => m.updatedAt));
      if (!metas.length || (!force && !autoBackupDue({ lastChange, lastAuto: readAutoLog(safeStorage()).lastAuto, now: Date.now() }))) return 'skipped';
      return await runAutoBackup({ bridge, now: Date.now, storage: safeStorage(), backup: () => backupAll() });
    } catch (e) {
      console.warn('automatic backup', e);
      return 'failed';
    }
  })();
  const run = autoRunning;
  void run.then(() => { if (autoRunning === run) autoRunning = null; }); // after the assignment, even if it finished at once
  return run;
}
// Back up a little after Boilpaint comes back to the front, not as it goes behind: in the background Android may
// stop a page holding hundreds of MB, and a Save or file screen covering Boilpaint also hides it.
let autoTimer = 0;
if (nativeBridge()) document.addEventListener('visibilitychange', () => {
  clearTimeout(autoTimer);
  if (!document.hidden) autoTimer = window.setTimeout(() => void maybeAutoBackup(), 8000);
});

/** Renders the projects screen into root; returns a teardown. */
export function openProjectsScreen(root: HTMLElement, deps: ProjectsDeps): { close(): void } {
  const screen = el('div', 'bp-projects');
  const head = el('header', 'bp-phead');
  head.appendChild(el('h1', 'bp-ptitle', 'Boilpaint'));
  const openBtn = button('Open file', 'bp-openfile', () => fileInput.click());
  const importBtn = button('Import photo or video', 'bp-openfile primary', () => mediaInput.click());
  const mediaInput = el('input');
  mediaInput.type = 'file';
  mediaInput.accept = 'image/*,video/*';
  mediaInput.hidden = true;
  mediaInput.addEventListener('change', () => {
    const f = mediaInput.files?.[0];
    mediaInput.value = '';
    if (f) void newFromMedia(f).catch((e) => { console.error(e); say('That file did not open'); });
  });
  const fileInput = el('input');
  fileInput.type = 'file';
  // Drive and chat apps often label .boil files as octet-stream; listing it keeps them pickable. The contents are checked on open.
  fileInput.accept = '.boil,application/zip,application/octet-stream,video/*';
  fileInput.hidden = true;
  const backupBtn = button('Back up all', 'bp-openfile', () => void backUp());
  const headBtns = el('div', 'bp-phead-btns');
  headBtns.append(importBtn, openBtn, backupBtn);
  head.append(headBtns, fileInput, mediaInput);
  const grid = el('div', 'bp-pgrid');
  const toast = el('div', 'bp-toast');
  screen.append(head);
  if (!deps.storageOk) screen.appendChild(el('div', 'bp-notice', "Storage unavailable — drawings won't be kept; use Save file."));
  const safety = el('div', 'bp-safety');
  safety.hidden = true;
  screen.append(safety, grid, toast);
  root.appendChild(screen);

  let urls: string[] = [];
  let metas: ProjectMeta[] = [];
  let disposed = false;
  let toastTimer = 0;
  const say = (m: string) => {
    toast.textContent = m;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('show'), 2400);
  };

  const guard = (fn: () => Promise<void>, fail: string) => async () => {
    try { await fn(); } catch (e) { console.error(e); say(fail); }
  };

  /** A video starts a new drawing shaped like the clip; the editor then opens the import window for it. */
  async function newFromVideo(f: File): Promise<void> {
    let w = 1920, h = 1080;
    try { const info = await probeVideo(f); if (info.width && info.height) { w = info.width; h = info.height; } } catch (e) { console.warn(e); }
    const preset = closestPreset(w, h);
    const name = f.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Video drawing';
    deps.onCreated(createProject({ name, width: preset.w, height: preset.h, background: '#ffffff' }), undefined, f);
  }

  /** Home-screen import: New Canvas opens set to the file's own shape, then the editor imports the file into it. */
  async function newFromMedia(f: File): Promise<void> {
    let w = 1920, h = 1080;
    if (isVideoFile(f)) {
      try { const info = await probeVideo(f); if (info.width && info.height) [w, h] = info.rotation === 90 || info.rotation === 270 ? [info.height, info.width] : [info.width, info.height]; } catch (e) { console.warn(e); }
    } else {
      const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
      [w, h] = [bmp.width, bmp.height];
      bmp.close();
    }
    const name = f.name.replace(/\.[^.]+$/, '').slice(0, 40) || nextDrawingName(metas.map((x) => x.name));
    openNewCanvasDialog((o) => deps.onCreated(createProject({ name, ...o }), undefined, f), { match: matchCanvasSize(w, h) });
  }

  async function importFile(f: File): Promise<void> {
    if (isVideoFile(f)) { await newFromVideo(f); return; }
    // A single drawing is usually a .boil; only other files are checked for being a whole backup (it reads the file).
    if (deps.storageOk && !/\.boil$/i.test(f.name) && await isBackupFile(f)) {
      try { say(restoredText(await restoreBackup(f))); } catch (e) { console.error(e); say(stoppedText(e, 'That backup did not open')); }
      await refresh().catch(() => {});
      return;
    }
    try {
      const { project, assets } = await openBoilFile(f);
      const now = Date.now();
      const p = { ...project, updatedAt: now };
      if (!deps.storageOk) { deps.onCreated(p, assets); return; }
      for (const [id, blob] of assets) await putAsset(p.id, id, blob);
      await saveProject(p);
      say(`Opened "${p.name}"`);
      await refresh();
    } catch (e) {
      say((e as Error).message === 'Not a Boilpaint file' ? 'That is not a Boilpaint file' : 'That file did not open');
      if ((e as Error).message !== 'Not a Boilpaint file') console.error(e);
    }
  }
  fileInput.addEventListener('change', () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (f) void importFile(f);
  });
  function openMenu(anchor: HTMLElement, m: ProjectMeta): void {
    document.querySelector('.bp-menu')?.remove();
    const menu = el('div', 'bp-menu');
    const item = (label: string, fn: () => void, cls = '') => {
      const b = el('button', 'bp-menu-item ' + cls, label);
      b.type = 'button';
      b.addEventListener('click', () => { menu.remove(); fn(); });
      menu.appendChild(b);
    };
    item('Rename', () => askText('Rename', m.name, 'Save', (v) => void guard(async () => {
      const p = await loadProject(m.id);
      if (p) { await saveProject({ ...p, name: v, updatedAt: Date.now() }); await refresh(); }
    }, 'Could not rename')()));
    item('Duplicate', () => void guard(async () => { await duplicate(m.id); await refresh(); }, 'Could not duplicate')());
    item('Save as file', () => void guard(() => exportFile(m.id), 'Could not save the file')());
    item('Save as sticker', () => void guard(async () => {
      const [p, blobs] = await Promise.all([loadProject(m.id), getAssets(m.id)]);
      if (!p) return;
      const { bitmaps } = await decodeBlobs(blobs, p);
      try {
        const r = await saveDrawingAsSticker(p, (id) => blobs.get(id), { get: (id) => bitmaps.get(id) });
        say(stickerSaveMessage(r));
      } finally {
        for (const b of bitmaps.values()) b.close();
      }
    }, 'Could not save the sticker')());
    item('Delete', () => confirmDelete(m.name, () => void guard(async () => { await deleteProject(m.id); await refresh(); }, 'Could not delete')()), 'danger');
    anchor.parentElement!.appendChild(menu);
    const off = (e: Event) => {
      if (menu.contains(e.target as Node) || anchor.contains(e.target as Node)) return;
      menu.remove();
      document.removeEventListener('pointerdown', off, true);
    };
    document.addEventListener('pointerdown', off, true);
  }

  function tile(m: ProjectMeta): HTMLElement {
    const t = el('div', 'bp-tile');
    const open = el('button', 'bp-tile-art');
    open.type = 'button';
    open.setAttribute('aria-label', `Open ${m.name}`);
    if (m.thumb) {
      const url = URL.createObjectURL(m.thumb);
      urls.push(url);
      const img = el('img');
      img.src = url; img.alt = ''; img.draggable = false;
      open.appendChild(img);
    } else {
      open.classList.add('empty');
    }
    open.addEventListener('click', () => deps.onOpen(m.id));
    const more = el('button', 'bp-tile-more', '⋯');
    more.type = 'button';
    more.setAttribute('aria-label', `${m.name} menu`);
    more.addEventListener('click', () => openMenu(more, m));
    t.append(open, more, el('div', 'bp-tile-name', m.name));
    return t;
  }

  /** Saves every drawing as one file (share sheet or download) and remembers when, for the reminder. */
  async function backUp(): Promise<void> {
    if (!deps.storageOk) { say('Storage unavailable: use Save file on each drawing'); return; }
    backupBtn.disabled = true;
    try {
      say('Packing your drawings…');
      const { blob, count } = await backupAll();
      if (!count) { say('No drawings to back up yet'); return; }
      if (await saveOrShare(blob, `boilpaint-backup-${new Date().toISOString().slice(0, 10)}.zip`)) {
        writeBackupLog(safeStorage(), { ...readBackupLog(safeStorage()), lastBackup: Date.now() });
        say(`Backed up ${count} drawing${count === 1 ? '' : 's'}`);
        void showSafety();
      }
    } catch (e) { console.error(e); say('Could not make the backup'); } finally { backupBtn.disabled = false; }
  }

  /** The old address: opens the new one and sends it every drawing (see storage/move.ts). */
  const moveStatus = el('p', 'bp-note bp-safety-status'); // made once, so a refresh mid-move keeps showing progress
  let moving = false;
  function moveDrawings(btn: HTMLButtonElement): void {
    if (moving) return;
    const status = moveStatus;
    const target = newOrigin();
    const fallback = "Didn't connect. Tap Save a backup file, then open it in the new Boilpaint with Open file.";
    const w = window.open(NEW_HOME + MOVE_HASH, '_blank');
    if (!w) { status.textContent = fallback; return; }
    moving = true;
    btn.disabled = true;
    status.textContent = 'Opening the new Boilpaint…';
    let answered = false;
    const finish = () => { moving = false; btn.disabled = false; window.removeEventListener('message', onMsg); clearTimeout(timer); };
    const timer = window.setTimeout(() => { if (!answered) { status.textContent = fallback; finish(); } }, MOVE_WAIT_MS);
    const onMsg = async (e: MessageEvent) => {
      if (e.origin !== target || e.source !== w) return;
      const m = parseMoveMessage(e.data);
      if (!m) return;
      if (m.type === 'boilpaint-move-ready') {
        if (answered) return;
        answered = true;
        clearTimeout(timer);
        try {
          const { blob } = await backupAll((d, n) => { status.textContent = `Packing your drawings… ${d} of ${n}`; });
          w.postMessage({ type: 'boilpaint-move', backup: blob }, target);
          status.textContent = 'Sending…';
        } catch (err) { console.error(err); status.textContent = 'Could not pack the drawings. Try Save a backup file.'; finish(); }
      } else if (m.type === 'boilpaint-move-done') {
        status.textContent = `Moved: ${restoredText(m)}. Use the new Boilpaint from now on; these copies stay here too.`;
        writeBackupLog(safeStorage(), { ...readBackupLog(safeStorage()), lastBackup: Date.now() });
        finish();
      } else if (m.type === 'boilpaint-move-failed') {
        status.textContent = "The new Boilpaint couldn't take them all. Try Save a backup file.";
        finish();
      }
    };
    window.addEventListener('message', onMsg);
  }

  /** The card above the drawings: the move (on the old address), else a storage warning or a backup reminder. */
  async function showSafety(): Promise<void> {
    if (disposed || !deps.storageOk) return;
    const card = (title: string, note: string, ...btns: HTMLElement[]) => {
      const row = el('div', 'bp-safety-btns');
      row.append(...btns);
      safety.replaceChildren(el('div', 'bp-safety-title', title), el('p', 'bp-note', note), row);
      safety.hidden = false;
      safety.classList.remove('quiet');
    };
    if (isOldHome(location.origin)) {
      // Only once the new home is up (never a card that leads to a missing page), and only with drawings to move.
      if (!metas.length || !(await newHomeIsUp()) || disposed) { safety.hidden = true; return; }
      const move: HTMLButtonElement = button('Move my drawings', 'primary', () => moveDrawings(move));
      move.disabled = moving;
      card('Boilpaint has a new home',
        'Other apps on this address could wipe your drawings. Move them to the new Boilpaint, where only Boilpaint keeps them.',
        move, button('Save a backup file', '', () => void backUp()));
      safety.appendChild(moveStatus);
      return;
    }
    if (location.hash === MOVE_HASH && !window.opener) {
      // Opened from the old Boilpaint, but the link to it was cut (an installed app opens links elsewhere): use the file.
      card('Bring your drawings over', 'In the old Boilpaint, tap Save a backup file. Then open that file here.',
        button('Open the backup file', 'primary', () => fileInput.click()));
      return;
    }
    const app = nativeBridge();
    if (app) {
      // The Android app keeps drawings safe from Chrome; what matters here is the backup folder.
      const folder = app.backupFolderName();
      const auto = readAutoLog(safeStorage()), now = Date.now();
      const lastChange = Math.max(0, ...metas.map((m) => m.updatedAt));
      const choose = () => button('Choose a folder', 'primary', () => app.chooseBackupFolder());
      const state = appBackupState({ folder, lastAuto: auto.lastAuto, failed: auto.failed, lastChange, now });
      if (state === 'setup') {
        card('Turn on automatic backups',
          'Pick a folder (Documents or Drive). Boilpaint saves a backup there each day you draw, and keeps the last 5.', choose());
      } else if (state === 'paused') {
        card('Backups paused', `Boilpaint couldn't save to ${folder || 'your backup folder'}. Choose the folder again.`, choose());
      } else {
        safety.replaceChildren(el('p', 'bp-note',
          auto.lastAuto ? `Backed up to ${folder} · ${ago(now - auto.lastAuto)}` : `Backups go to ${folder}`));
        safety.hidden = false;
        safety.classList.add('quiet');
      }
      return;
    }
    const persisted = (await navigator.storage?.persisted?.().catch(() => false)) ?? false;
    const now = Date.now(), log = readBackupLog(safeStorage());
    if (metas.length && !log.firstSeen) writeBackupLog(safeStorage(), { ...log, firstSeen: (log.firstSeen = now) });
    const lastChange = Math.max(0, ...metas.map((m) => m.updatedAt));
    const due = backupDue({ drawings: metas.length, lastChange, lastBackup: log.lastBackup, firstSeen: log.firstSeen, now });
    const changed = metas.filter((m) => m.updatedAt > log.lastBackup).length;
    const last = log.lastBackup ? `Last backup: ${ago(now - log.lastBackup)}.` : 'No backup yet.';
    const backNow = button('Back up now', 'primary', () => void backUp());
    if (disposed) return;
    if (!persisted && metas.length && (due || !log.lastBackup)) { // a recent backup protects them too
      card("Your drawings aren't protected yet",
        `Chrome may clear them when the device runs low on space. Install Boilpaint (⋮ → Install app) and keep a backup. ${last}`, backNow);
    } else if (due) {
      card('Time for a backup', `${last} ${changed} drawing${changed === 1 ? '' : 's'} changed since.`, backNow);
    } else safety.hidden = true;
  }

  async function refresh(): Promise<void> {
    metas = deps.storageOk ? await listProjects() : [];
    if (disposed) return;
    for (const u of urls) URL.revokeObjectURL(u);
    urls = [];
    grid.replaceChildren();
    const nt = el('div', 'bp-tile');
    const nb = el('button', 'bp-tile-art bp-new');
    nb.type = 'button';
    nb.setAttribute('aria-label', 'New drawing');
    nb.append(el('span', 'bp-plus', '+'), el('span', 'bp-new-label', 'New'));
    nb.addEventListener('click', () => openNewCanvasDialog(async (o) => {
      try {
        const p = createProject({ name: nextDrawingName(metas.map((x) => x.name)), ...o });
        if (deps.storageOk) await saveProject(p);
        deps.onCreated(p);
      } catch (e) { console.error(e); say('Could not create the canvas'); }
    }));
    nt.append(nb, el('div', 'bp-tile-name', ' '));
    grid.appendChild(nt);
    for (const m of metas) grid.appendChild(tile(m));
    if (!metas.length) grid.appendChild(el('p', 'bp-empty', 'Nothing here yet. Tap New to start your first wobbly drawing, or open a .boil file or backup.'));
    void showSafety();
    if (nativeBridge()) void maybeAutoBackup().then((r) => { if (r === 'saved' || r === 'failed') void showSafety(); });
  }
  refresh().catch((e) => { console.error(e); say('Could not load your drawings'); });

  // The Android app: files opened or shared into it, the backup folder, and updates.
  const app = nativeBridge();
  let offOpened = () => {}, offNative = () => {};
  if (app) {
    offOpened = handleOpened(async ({ url, name }) => {
      try {
        const blob = await (await fetch(url)).blob();
        await importFile(new File([blob], name, { type: blob.type }));
      } catch (e) { console.error(e); say('That file did not open'); }
    });
    const ver = el('button', 'bp-app-version', `Boilpaint ${app.appVersion()} · Check for updates`);
    ver.type = 'button';
    let ready = false;
    ver.addEventListener('click', () => {
      if (ready) { app.installUpdate(); return; }
      ver.textContent = 'Checking…';
      app.checkForUpdates();
    });
    screen.insertBefore(ver, toast);
    offNative = onNative((e) => {
      if (e.type === 'folder' && e.name) {
        void showSafety();
        void maybeAutoBackup(true).then((r) => {
          if (r === 'saved') say(`Backed up to ${e.name}`);
          else if (r === 'failed') say(`Couldn't save to ${e.name}`);
          void showSafety();
        });
      } else if (e.type === 'update') {
        ready = e.state === 'ready';
        ver.textContent = e.state === 'ready' ? `${e.version ?? 'A new version'} is ready, tap to install`
          : e.state === 'none' ? 'Up to date' : "Couldn't check";
      }
    });
  }

  // The new address, opened by the old one to receive the drawings.
  // Only from the very window that opened this one, once, within a few minutes of opening.
  const moveOpenedAt = Date.now();
  let moveTaken = false;
  const onMoveIn = async (e: MessageEvent) => {
    if (moveTaken || !OLD_HOMES.includes(e.origin) || e.origin === location.origin || !e.source || e.source !== window.opener) return;
    if (Date.now() - moveOpenedAt > 5 * 60_000) return;
    const m = parseMoveMessage(e.data);
    if (m?.type !== 'boilpaint-move') return;
    moveTaken = true;
    window.removeEventListener('message', onMoveIn);
    const reply = (msg: unknown) => (e.source as Window).postMessage(msg, e.origin);
    say('Bringing your drawings over…');
    try {
      const r = await restoreBackup(m.backup);
      reply({ type: 'boilpaint-move-done', ...r });
      writeBackupLog(safeStorage(), { ...readBackupLog(safeStorage()), lastBackup: Date.now() }); // the old site still has them
      say(`Welcome! ${restoredText(r)}`);
    } catch (err) { console.error(err); reply({ type: 'boilpaint-move-failed' }); say(stoppedText(err, "Your drawings didn't arrive")); }
    history.replaceState(null, '', location.pathname + location.search);
    await refresh().catch(() => {});
  };
  if (location.hash === MOVE_HASH && window.opener && deps.storageOk) {
    window.addEventListener('message', onMoveIn);
    for (const o of OLD_HOMES) { try { (window.opener as Window).postMessage({ type: 'boilpaint-move-ready' }, o); } catch { /* not that one */ } }
  }

  return {
    close() {
      disposed = true;
      offOpened();
      offNative();
      window.removeEventListener('message', onMoveIn);
      for (const u of urls) URL.revokeObjectURL(u);
      clearTimeout(toastTimer);
      document.querySelector('.bp-menu')?.remove();
      screen.remove();
    },
  };
}
