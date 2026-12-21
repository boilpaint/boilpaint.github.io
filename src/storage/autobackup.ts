/**
 * Automatic backups in the Android app: once a day you draw, a "Back up all" zip goes to a folder you picked
 * (Documents, Drive…), and only the newest AUTO_KEEP are kept. Pure helpers plus one runner with its parts passed in.
 */
import { nativeSave, type NativeBridge } from '../platform/native';
import { readBackupLog, writeBackupLog } from './backup';

export const AUTO_KEY = 'boilpaint.autobackup.v1';
export const AUTO_EVERY_MS = 20 * 3_600_000;
export const AUTO_KEEP = 5;
const AUTO_NAME = /^boilpaint-auto-\d{4}-\d{2}-\d{2}\.zip$/;

const pad = (n: number) => String(n).padStart(2, '0');
export function autoBackupName(now: Date): string {
  return `boilpaint-auto-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.zip`;
}

export function autoBackupDue(s: { lastChange: number; lastAuto: number; now: number }): boolean {
  return s.lastChange > s.lastAuto && s.now - s.lastAuto >= AUTO_EVERY_MS;
}

/** The auto backups beyond the newest `keep` (names sort by date). Any other file in the folder is left alone. */
export function backupsToDelete(names: string[], keep = AUTO_KEEP): string[] {
  return names.filter((n) => AUTO_NAME.test(n)).sort().reverse().slice(keep);
}

/** When the last automatic backup was saved, and whether the latest try failed. */
export interface AutoLog { lastAuto: number; failed: boolean }
export function readAutoLog(storage: Pick<Storage, 'getItem'> | null): AutoLog {
  try {
    const v = JSON.parse(storage?.getItem(AUTO_KEY) ?? '{}') as Partial<AutoLog>;
    return { lastAuto: Number(v.lastAuto) || 0, failed: !!v.failed };
  } catch {
    return { lastAuto: 0, failed: false };
  }
}
function writeAutoLog(storage: Pick<Storage, 'setItem'> | null, log: AutoLog): void {
  try { storage?.setItem(AUTO_KEY, JSON.stringify(log)); } catch { /* next time it just tries again */ }
}

/**
 * What the drawings screen says about automatic backups in the app:
 * 'setup' never turned on; 'paused' they worked before but the last one failed, the folder or its permission is gone,
 * or drawings changed and none went out for 3 days; 'ok' otherwise.
 */
export function appBackupState(s: { folder: string; lastAuto: number; failed: boolean; lastChange: number; now: number }): 'setup' | 'paused' | 'ok' {
  if (!s.folder) return s.lastAuto > 0 ? 'paused' : 'setup';
  if (s.failed || (s.lastAuto > 0 && s.lastChange > s.lastAuto && s.now - s.lastAuto > 3 * 86_400_000)) return 'paused';
  return 'ok';
}

export async function runAutoBackup(deps: {
  bridge: NativeBridge;
  now: () => number;
  storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  backup: () => Promise<{ blob: Blob; count: number }>;
}): Promise<'saved' | 'no-folder' | 'failed'> {
  const { bridge, storage } = deps;
  if (!bridge.backupFolderName()) return 'no-folder';
  const log = readAutoLog(storage);
  let ok = false;
  try {
    const { blob } = await deps.backup();
    ok = await nativeSave(blob, autoBackupName(new Date(deps.now())), 'folder', bridge);
  } catch (e) {
    console.warn('automatic backup failed', e);
  }
  if (!ok) {
    writeAutoLog(storage, { ...log, failed: true });
    return 'failed';
  }
  try {
    for (const name of backupsToDelete(JSON.parse(bridge.listBackups()) as string[])) bridge.deleteBackup(name);
  } catch (e) {
    console.warn('could not tidy old backups', e); // the new one is saved; tidying waits for next time
  }
  const at = deps.now();
  writeAutoLog(storage, { lastAuto: at, failed: false });
  writeBackupLog(storage, { ...readBackupLog(storage), lastBackup: at });
  return 'saved';
}
