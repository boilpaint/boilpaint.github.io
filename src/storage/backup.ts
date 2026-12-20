import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { getAssets, listProjects, loadProject, putAsset, saveProject } from './db';
import { openBoilFile, saveBoilFile } from './file';
import { makeThumb } from './thumb';
import { assetsToDecode } from '../model/assets';

/**
 * One file with every drawing on this device: a zip of backup.json plus drawings/<n>.boil (each a normal .boil file).
 * Drawings live only on the device, so this file is their one copy elsewhere. Restoring keeps each drawing's id, so
 * restoring twice adds nothing, and a drawing changed since the backup keeps its newer copy.
 */
const FORMAT = 'boilpaint-backup';
const MAX_DRAWINGS = 5000;

export async function backupAll(): Promise<{ blob: Blob; count: number }> {
  const metas = await listProjects();
  const files: Zippable = {};
  let count = 0;
  for (const m of metas) {
    const [p, assets] = await Promise.all([loadProject(m.id), getAssets(m.id)]);
    if (!p) continue;
    const boil = await saveBoilFile(p, assets);
    files[`drawings/${String(count).padStart(4, '0')}.boil`] = [new Uint8Array(await boil.arrayBuffer()), { level: 0 }]; // already zipped
    count++;
  }
  files['backup.json'] = [strToU8(JSON.stringify({ format: FORMAT, version: 1, count, createdAt: Date.now() })), { level: 6 }];
  return { blob: new Blob([zipSync(files) as BlobPart], { type: 'application/zip' }), count };
}

function entriesOf(bytes: Uint8Array): Record<string, Uint8Array> | null {
  try {
    let n = 0;
    const out = unzipSync(bytes, { filter: (f) => { if (++n > MAX_DRAWINGS + 1) throw new Error('too many'); return f.name === 'backup.json' || /^drawings\/\d{1,6}\.boil$/.test(f.name); } });
    const head = out['backup.json'];
    if (!head) return null;
    const doc = JSON.parse(strFromU8(head)) as { format?: unknown; version?: unknown };
    return doc.format === FORMAT && doc.version === 1 ? out : null;
  } catch {
    return null;
  }
}

/** Whether this file is a whole backup (not a single drawing). */
export async function isBackupFile(blob: Blob): Promise<boolean> {
  return entriesOf(new Uint8Array(await blob.arrayBuffer())) !== null;
}

export type RestoreStep = 'add' | 'update' | 'skip';
/** For each incoming drawing: add it (new here), update it (the backup's copy is newer) or skip it. Pure. */
export function restorePlan(have: { id: string; updatedAt: number }[], incoming: { id: string; updatedAt: number }[]): RestoreStep[] {
  const byId = new Map(have.map((h) => [h.id, h.updatedAt]));
  return incoming.map((p) => {
    const t = byId.get(p.id);
    return t === undefined ? 'add' : p.updatedAt > t ? 'update' : 'skip';
  });
}

/** Puts a backup's drawings on this device (see restorePlan). A drawing that doesn't open is counted as skipped. */
export async function restoreBackup(blob: Blob): Promise<{ added: number; updated: number; skipped: number }> {
  const entries = entriesOf(new Uint8Array(await blob.arrayBuffer()));
  if (!entries) throw new Error('Not a Boilpaint backup');
  const have = await listProjects();
  const r = { added: 0, updated: 0, skipped: 0 };
  for (const [name, bytes] of Object.entries(entries)) {
    if (name === 'backup.json') continue;
    let d: Awaited<ReturnType<typeof openBoilFile>>;
    try { d = await openBoilFile(new Blob([bytes as BlobPart]), { keepId: true }); } catch { r.skipped++; continue; }
    const [step] = restorePlan(have, [d.project]);
    if (step === 'skip') { r.skipped++; continue; }
    for (const [id, b] of d.assets) await putAsset(d.project.id, id, b);
    await saveProject(d.project, await previewOf(d.project, d.assets));
    have.push({ id: d.project.id, name: d.project.name, updatedAt: d.project.updatedAt });
    r[step === 'add' ? 'added' : 'updated']++;
  }
  return r;
}

/** The drawing's little picture for the drawings screen (a .boil file doesn't carry one). None where it can't be drawn. */
async function previewOf(p: Parameters<typeof makeThumb>[0], blobs: Map<string, Blob>): Promise<Blob | undefined> {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return undefined;
  const bitmaps = new Map<string, ImageBitmap>();
  try {
    const wanted = assetsToDecode(p, blobs.keys()); // not every video frame: the picture is the first frame
    for (const [id, b] of blobs) { if (!wanted.has(id)) continue; try { bitmaps.set(id, await createImageBitmap(b)); } catch { /* left out of the picture */ } }
    return await makeThumb(p, { get: (id) => bitmaps.get(id) });
  } catch {
    return undefined;
  } finally {
    for (const b of bitmaps.values()) b.close();
  }
}

export const BACKUP_DAYS = 3;
/**
 * Whether to remind about a backup: there are drawings, something changed since the last backup, and the last backup
 * (or, if there never was one, the first time Boilpaint saw drawings) is BACKUP_DAYS old. Pure; times in ms.
 */
export function backupDue(s: { drawings: number; lastChange: number; lastBackup: number; firstSeen: number; now: number }): boolean {
  if (s.drawings === 0 || s.lastChange <= s.lastBackup) return false;
  const since = s.lastBackup || s.firstSeen || s.now;
  return s.now - since >= BACKUP_DAYS * 86_400_000;
}

/** When the last backup was made and when drawings were first seen, kept in localStorage. */
const KEY = 'boilpaint.backup.v1';
export interface BackupLog { lastBackup: number; firstSeen: number }
export function readBackupLog(storage: Pick<Storage, 'getItem'> | null): BackupLog {
  try {
    const v = JSON.parse(storage?.getItem(KEY) ?? '{}') as Partial<BackupLog>;
    return { lastBackup: Number(v.lastBackup) || 0, firstSeen: Number(v.firstSeen) || 0 };
  } catch {
    return { lastBackup: 0, firstSeen: 0 };
  }
}
export function writeBackupLog(storage: Pick<Storage, 'setItem'> | null, log: BackupLog): void {
  try { storage?.setItem(KEY, JSON.stringify(log)); } catch { /* not kept: the reminder just comes back */ }
}
