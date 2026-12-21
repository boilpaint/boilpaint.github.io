/**
 * The Android app (a WebView) puts `window.BoilpaintAndroid` on the page for what a WebView can't do:
 * saving files through Android's screens, the backup folder and updates. Everything crossing the bridge
 * is a string. The app answers through the window event `boilpaint-native`.
 * On the website none of this exists and `nativeBridge()` is null.
 */
export type SaveTarget = 'pick' | 'folder';

export interface NativeBridge {
  beginSave(name: string, mime: string, target: SaveTarget): string;
  appendSave(id: string, base64: string): void;
  finishSave(id: string): void;
  cancelSave(id: string): void;
  chooseBackupFolder(): void;
  backupFolderName(): string;
  listBackups(): string;
  deleteBackup(name: string): boolean;
  appVersion(): string;
  checkForUpdates(): void;
  installUpdate(): void;
}

export type NativeEvent =
  | { type: 'saved'; id: string; ok: boolean }
  | { type: 'folder'; name: string | null }
  | { type: 'update'; state: 'none' | 'ready' | 'failed'; version?: string }
  | { type: 'opened'; url: string; name: string };

export const NATIVE_EVENT = 'boilpaint-native';
/** Raw bytes per appendSave: a backup of hundreds of MB never becomes one giant string. */
export const SAVE_CHUNK = 512 * 1024;

/** The app's bridge, read each time (tests and late injection both see the current value). */
export function nativeBridge(): NativeBridge | null {
  return typeof window === 'undefined' ? null : ((window as any).BoilpaintAndroid ?? null);
}

/** The bridge as it was when the page loaded. */
export const native: NativeBridge | null = nativeBridge();

export function onNative(fn: (e: NativeEvent) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const h = (e: Event) => fn((e as CustomEvent<NativeEvent>).detail);
  window.addEventListener(NATIVE_EVENT, h);
  return () => window.removeEventListener(NATIVE_EVENT, h);
}

/**
 * Files opened or shared into the app can arrive before the drawings screen is up (at launch) or while a
 * drawing is open. They wait here until a screen calls handleOpened, which takes them all and the ones after.
 */
type Opened = Extract<NativeEvent, { type: 'opened' }>;
const waitingOpened: Opened[] = [];
let openedHandler: ((e: Opened) => void) | null = null;
onNative((e) => {
  if (e.type !== 'opened') return;
  if (openedHandler) openedHandler(e); else waitingOpened.push(e);
});
export function handleOpened(fn: (e: Opened) => void): () => void {
  openedHandler = fn;
  for (const e of waitingOpened.splice(0)) fn(e);
  return () => { if (openedHandler === fn) openedHandler = null; };
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

let inFlight = 0;
/** Saves sent to the app and not answered yet (an automatic backup waits for them, to keep memory low). */
export const savesInFlight = (): number => inFlight;

/** Stream a file to the app in chunks; resolves true once saved, false if the save was cancelled or failed. */
export async function nativeSave(
  blob: Blob,
  name: string,
  target: SaveTarget,
  bridge: NativeBridge | null = nativeBridge(),
): Promise<boolean> {
  if (!bridge) throw new Error('Not in the Boilpaint app');
  const id = bridge.beginSave(name, blob.type || 'application/octet-stream', target);
  inFlight++;
  try {
    for (let at = 0; at < blob.size; at += SAVE_CHUNK) {
      const piece = new Uint8Array(await blob.slice(at, at + SAVE_CHUNK).arrayBuffer());
      bridge.appendSave(id, toBase64(piece));
    }
  } catch (e) {
    try { bridge.cancelSave(id); } catch { /* the bridge is gone too */ }
    inFlight--;
    throw e;
  }
  return new Promise<boolean>((resolve) => {
    const off = onNative((e) => {
      if (e.type === 'saved' && e.id === id) { off(); inFlight--; resolve(e.ok); }
    });
    bridge.finishSave(id);
  });
}
