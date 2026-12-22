import { afterEach, expect, test, vi } from 'vitest';
import { NATIVE_EVENT, SAVE_CHUNK, nativeSave, type NativeBridge, type NativeEvent } from '../../src/platform/native';
import { saveOrShare } from '../../src/ui/share';

afterEach(() => { vi.unstubAllGlobals(); });

/** Tests run in node: a window that is just an EventTarget, holding the fake app bridge. */
function fakeWindow(bridge?: NativeBridge) {
  const w = Object.assign(new EventTarget(), bridge ? { BoilpaintAndroid: bridge } : {});
  vi.stubGlobal('window', w);
  return w;
}
const fire = (e: NativeEvent) => (globalThis as any).window.dispatchEvent(new CustomEvent(NATIVE_EVENT, { detail: e }));

/** A bridge that records calls; `answer` decides what the finished save reports. */
function fakeBridge(answer: (id: string) => NativeEvent | null = (id) => ({ type: 'saved', id, ok: true })) {
  const chunks: string[] = [];
  const calls = { begin: [] as string[][], finish: 0, cancel: 0 };
  const bridge: NativeBridge = {
    beginSave: (name, mime, target) => { calls.begin.push([name, mime, target]); return 's1'; },
    appendSave: (_id, b64) => { chunks.push(b64); },
    finishSave: (id) => { calls.finish++; const e = answer(id); if (e) queueMicrotask(() => fire(e)); },
    cancelSave: () => { calls.cancel++; },
    chooseBackupFolder: () => {},
    backupFolderName: () => '',
    listBackups: () => '[]',
    deleteBackup: () => true,
    appVersion: () => '1.0.0',
    checkForUpdates: () => {},
    installUpdate: () => {},
  };
  return { bridge, chunks, calls };
}

const decode = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

test('nativeSave sends a 1.5 MiB blob as 3 chunks and resolves true', async () => {
  fakeWindow();
  const bytes = new Uint8Array(SAVE_CHUNK * 3);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + 7) & 255;
  const { bridge, chunks, calls } = fakeBridge();
  const ok = await nativeSave(new Blob([bytes], { type: 'application/zip' }), 'b.zip', 'pick', bridge);
  expect(ok).toBe(true);
  expect(chunks).toHaveLength(3);
  const joined = new Uint8Array(chunks.flatMap((c) => [...decode(c)]));
  expect(joined).toEqual(bytes);
  expect(calls.finish).toBe(1);
  expect(calls.begin[0]).toEqual(['b.zip', 'application/zip', 'pick']);
});

test('nativeSave resolves false when the save screen is cancelled', async () => {
  fakeWindow();
  const { bridge } = fakeBridge((id) => ({ type: 'saved', id, ok: false }));
  await expect(nativeSave(new Blob(['x']), 'a.boil', 'pick', bridge)).resolves.toBe(false);
});

test('nativeSave ignores answers for other saves', async () => {
  fakeWindow();
  const { bridge } = fakeBridge((id) => ({ type: 'saved', id: id + '-other', ok: true }));
  let settled = false;
  const p = nativeSave(new Blob(['x']), 'a.boil', 'pick', bridge).then(() => { settled = true; });
  await new Promise((r) => setTimeout(r, 20));
  expect(settled).toBe(false);
  fire({ type: 'saved', id: 's1', ok: true });
  await p;
  expect(settled).toBe(true);
});

test('nativeSave cancels the save when sending fails', async () => {
  fakeWindow();
  const { bridge, calls } = fakeBridge();
  bridge.appendSave = () => { throw new Error('bridge gone'); };
  await expect(nativeSave(new Blob(['x']), 'a.boil', 'pick', bridge)).rejects.toThrow('bridge gone');
  expect(calls.cancel).toBe(1);
  expect(calls.finish).toBe(0);
});

test('saveOrShare goes through the app when it is there', async () => {
  const { bridge, calls } = fakeBridge();
  fakeWindow(bridge);
  const share = vi.fn(async () => {});
  vi.stubGlobal('navigator', { canShare: () => true, share });
  await expect(saveOrShare(new Blob(['x']), 'a.boil')).resolves.toBe(true);
  expect(share).not.toHaveBeenCalled();
  expect(calls.finish).toBe(1);
});

test('savesInFlight counts a save until the app answers', async () => {
  const { savesInFlight } = await import('../../src/platform/native');
  fakeWindow();
  const { bridge } = fakeBridge();
  expect(savesInFlight()).toBe(0);
  const p = nativeSave(new Blob(['x']), 'a.boil', 'pick', bridge);
  expect(savesInFlight()).toBe(1);
  await p;
  expect(savesInFlight()).toBe(0);
});

test('Save to device goes through the Android app, where browser downloads do nothing', async () => {
  const { saveToDevice } = await import('../../src/ui/share');
  const { bridge, calls } = fakeBridge();
  fakeWindow(bridge);
  await expect(saveToDevice(new Blob(['x'], { type: 'video/mp4' }), 'a.mp4')).resolves.toBe(true);
  expect(calls.begin[0]).toEqual(['a.mp4', 'video/mp4', 'pick']);
  expect(calls.finish).toBe(1);
});

test('Save to device resolves false when the app save is cancelled', async () => {
  const { saveToDevice } = await import('../../src/ui/share');
  const { bridge } = fakeBridge((id) => ({ type: 'saved', id, ok: false }));
  fakeWindow(bridge);
  await expect(saveToDevice(new Blob(['x']), 'a.mp4')).resolves.toBe(false);
});
