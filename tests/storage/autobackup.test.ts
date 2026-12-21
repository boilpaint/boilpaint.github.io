import { afterEach, expect, test, vi } from 'vitest';
import { NATIVE_EVENT, type NativeBridge, type NativeEvent } from '../../src/platform/native';
import { AUTO_EVERY_MS, AUTO_KEY, autoBackupDue, autoBackupName, backupsToDelete, runAutoBackup } from '../../src/storage/autobackup';
import { readBackupLog } from '../../src/storage/backup';

afterEach(() => { vi.unstubAllGlobals(); });

const H = 3_600_000;

test('autoBackupName uses the local date', () => {
  expect(autoBackupName(new Date(2026, 11, 21, 23, 30))).toBe('boilpaint-auto-2026-12-21.zip');
});

test('autoBackupDue', () => {
  expect(autoBackupDue({ lastChange: 5, lastAuto: 10, now: 10 + 30 * H })).toBe(false); // nothing changed
  expect(autoBackupDue({ lastChange: 20, lastAuto: 10, now: 10 + 19 * H })).toBe(false);
  expect(autoBackupDue({ lastChange: 20, lastAuto: 10, now: 10 + 20 * H })).toBe(true);
  expect(AUTO_EVERY_MS).toBe(20 * H);
});

test('backupsToDelete keeps the newest 5 auto backups and never touches other files', () => {
  const names = [...[1, 2, 3, 4, 5, 6, 7].map((d) => `boilpaint-auto-2026-12-0${d}.zip`), 'my-notes.zip'].reverse();
  expect(backupsToDelete(names, 5).sort()).toEqual(['boilpaint-auto-2026-12-01.zip', 'boilpaint-auto-2026-12-02.zip']);
});

function memStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

function setup(opts: { folder?: string; ok?: boolean; files?: string[] } = {}) {
  const w = new EventTarget();
  vi.stubGlobal('window', w);
  const fire = (e: NativeEvent) => w.dispatchEvent(new CustomEvent(NATIVE_EVENT, { detail: e }));
  const deleted: string[] = [];
  const begun: string[][] = [];
  const bridge: NativeBridge = {
    beginSave: (n, m, t) => { begun.push([n, m, t]); return 'a1'; },
    appendSave: () => {},
    finishSave: (id) => queueMicrotask(() => fire({ type: 'saved', id, ok: opts.ok ?? true })),
    cancelSave: () => {},
    chooseBackupFolder: () => {},
    backupFolderName: () => opts.folder ?? 'Documents',
    listBackups: () => JSON.stringify(opts.files ?? []),
    deleteBackup: (n) => { deleted.push(n); return true; },
    appVersion: () => '1.0.0',
    checkForUpdates: () => {},
    installUpdate: () => {},
  };
  const storage = memStorage();
  const backup = vi.fn(async () => ({ blob: new Blob(['zip'], { type: 'application/zip' }), count: 2 }));
  const now = new Date(2026, 11, 21, 10).getTime();
  return { bridge, storage, backup, deleted, begun, now, deps: { bridge, storage, backup, now: () => now } };
}

test("runAutoBackup returns 'no-folder' without making a backup", async () => {
  const s = setup({ folder: '' });
  await expect(runAutoBackup(s.deps)).resolves.toBe('no-folder');
  expect(s.backup).not.toHaveBeenCalled();
});

test("runAutoBackup returns 'failed' and leaves lastAuto alone when the folder save fails", async () => {
  const s = setup({ ok: false });
  s.storage.setItem(AUTO_KEY, JSON.stringify({ lastAuto: 123 }));
  await expect(runAutoBackup(s.deps)).resolves.toBe('failed');
  expect(JSON.parse(s.storage.getItem(AUTO_KEY)!).lastAuto).toBe(123);
  expect(s.deleted).toEqual([]);
});

test("runAutoBackup returns 'saved', deletes the extras and counts as a backup", async () => {
  const files = [1, 2, 3, 4, 5, 6].map((d) => `boilpaint-auto-2026-12-1${d}.zip`);
  const s = setup({ files });
  await expect(runAutoBackup(s.deps)).resolves.toBe('saved');
  expect(s.begun[0]).toEqual(['boilpaint-auto-2026-12-21.zip', 'application/zip', 'folder']);
  expect(s.deleted).toEqual(['boilpaint-auto-2026-12-11.zip']);
  expect(JSON.parse(s.storage.getItem(AUTO_KEY)!).lastAuto).toBe(s.now);
  expect(readBackupLog(s.storage).lastBackup).toBe(s.now);
});

test('appBackupState: never set up, paused, or fine', async () => {
  const { appBackupState } = await import('../../src/storage/autobackup');
  const D = 86_400_000, now = 100 * D;
  expect(appBackupState({ folder: '', lastAuto: 0, failed: false, lastChange: now, now })).toBe('setup');
  // backups worked before and the folder is gone or its permission was taken away: paused, not "turn on"
  expect(appBackupState({ folder: '', lastAuto: now - D, failed: false, lastChange: now, now })).toBe('paused');
  expect(appBackupState({ folder: 'Docs', lastAuto: now - D, failed: true, lastChange: now, now })).toBe('paused');
  expect(appBackupState({ folder: 'Docs', lastAuto: now - 4 * D, failed: false, lastChange: now, now })).toBe('paused');
  expect(appBackupState({ folder: 'Docs', lastAuto: now - 4 * D, failed: false, lastChange: now - 5 * D, now })).toBe('ok');
  expect(appBackupState({ folder: 'Docs', lastAuto: 0, failed: false, lastChange: now, now })).toBe('ok');
});
