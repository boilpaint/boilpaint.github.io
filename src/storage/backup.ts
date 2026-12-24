import { Zip, ZipPassThrough, strFromU8, strToU8, unzipSync } from 'fflate';
import { getAssets, listProjects, loadProject, restoreDrawing } from './db';
import { openBoilFile, saveBoilBytes } from './file';
import { makeThumb } from './thumb';
import { assetsToDecode } from '../model/assets';
import type { Project } from '../model/types';

/**
 * One file with every drawing on this device: a zip of backup.json plus drawings/<n>.boil (each a normal .boil file).
 * Drawings live only on the device, so this file is their one copy elsewhere.
 * Restoring keeps each drawing's id and never replaces one: a drawing already here is left as it is, and a different
 * version of it from the backup comes in beside it as "<name> (from backup)", once.
 * Both directions work one drawing at a time, so a tablet holds about one drawing in memory, not the whole backup.
 */
const FORMAT = 'boilpaint-backup';
const MAX_DRAWINGS = 5000;
const MAX_ENTRY = 1300 * 1024 * 1024; // one .boil is at most 1200 MiB (file.ts)

export async function backupAll(onProgress?: (done: number, total: number) => void): Promise<{ blob: Blob; count: number }> {
  const metas = await listProjects();
  const chunks: Uint8Array[] = [];
  let failed: unknown = null;
  const zip = new Zip((err, chunk) => { if (err) failed = err; else chunks.push(chunk); });
  const put = (name: string, bytes: Uint8Array) => { const f = new ZipPassThrough(name); zip.add(f); f.push(bytes, true); };
  let count = 0;
  for (const m of metas) {
    const [p, assets] = await Promise.all([loadProject(m.id), getAssets(m.id)]);
    if (!p) continue;
    put(`drawings/${String(count).padStart(4, '0')}.boil`, await saveBoilBytes(p, assets)); // already zipped: stored as is
    count++;
    onProgress?.(count, metas.length);
    if (failed) throw failed;
  }
  put('backup.json', strToU8(JSON.stringify({ format: FORMAT, version: 1, count, createdAt: Date.now() })));
  zip.end();
  if (failed) throw failed;
  return { blob: new Blob(chunks as BlobPart[], { type: 'application/zip' }), count };
}

/** The drawing entries of a backup (names only; nothing big is unpacked), or null when it isn't one. */
function backupEntries(bytes: Uint8Array): string[] | null {
  try {
    const names: string[] = [];
    const head = unzipSync(bytes, {
      filter: (f) => {
        if (/^drawings\/\d{1,6}\.boil$/.test(f.name)) { if (names.length >= MAX_DRAWINGS) throw new Error('too many'); names.push(f.name); return false; }
        return f.name === 'backup.json' && f.originalSize < 4096;
      },
    })['backup.json'];
    if (!head) return null;
    const doc = JSON.parse(strFromU8(head)) as { format?: unknown; version?: unknown };
    return doc.format === FORMAT && doc.version === 1 ? names : null;
  } catch {
    return null;
  }
}

/** Whether this file is a whole backup (not a single drawing). */
export async function isBackupFile(blob: Blob): Promise<boolean> {
  return backupEntries(new Uint8Array(await blob.arrayBuffer())) !== null;
}

export type RestoreStep = 'add' | 'copy' | 'skip';
/** The id a different version of drawing p gets when it comes in beside the one already here. Pure. */
export const copyId = (p: { id: string; updatedAt: number }): string => `${p.id}-from-${p.updatedAt}`;
/**
 * For each incoming drawing: add it (new here), skip it (this very version, or its copy, is already here), or copy it
 * (a different version is here: it comes in beside it under copyId). Never replace. Pure.
 */
export function restorePlan(have: { id: string; updatedAt: number }[], incoming: { id: string; updatedAt: number }[]): RestoreStep[] {
  const byId = new Map(have.map((h) => [h.id, h.updatedAt]));
  return incoming.map((p) => {
    const t = byId.get(p.id);
    if (t === undefined) return 'add';
    return t === p.updatedAt || byId.has(copyId(p)) ? 'skip' : 'copy';
  });
}

export interface RestoreResult { added: number; copied: number; skipped: number }
/** Thrown when restoring stops partway (storage full, say): `done` says what arrived before it stopped. */
export class RestoreStopped extends Error {
  constructor(public done: RestoreResult, cause: unknown) { super('restore stopped', { cause }); }
}

/** Puts a backup's drawings on this device (see restorePlan). A drawing that doesn't open is counted as skipped. */
export async function restoreBackup(blob: Blob): Promise<RestoreResult> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const names = backupEntries(bytes);
  if (!names) throw new Error('Not a Boilpaint backup');
  const have = await listProjects();
  const r: RestoreResult = { added: 0, copied: 0, skipped: 0 };
  for (const name of names) {
    let d: Awaited<ReturnType<typeof openBoilFile>>;
    try {
      const one = unzipSync(bytes, { filter: (f) => f.name === name && f.originalSize <= MAX_ENTRY })[name];
      if (!one) { r.skipped++; continue; }
      d = await openBoilFile(new Blob([one as BlobPart]), { keepId: true });
    } catch { r.skipped++; continue; }
    const p0: Project = { ...d.project, updatedAt: Math.min(d.project.updatedAt, Date.now()) }; // a clock ahead can't win later
    const [step] = restorePlan(have, [p0]);
    if (step === 'skip') { r.skipped++; continue; }
    const p = step === 'add' ? p0 : { ...p0, id: copyId(p0), name: `${p0.name} (from backup)` };
    try { await restoreDrawing(p, d.assets, await previewOf(p, d.assets)); } catch (e) { throw new RestoreStopped(r, e); }
    have.push({ id: p.id, name: p.name, updatedAt: p.updatedAt });
    if (step === 'copy') have.push({ id: copyId(p0), name: p.name, updatedAt: p0.updatedAt });
    r[step === 'add' ? 'added' : 'copied']++;
  }
  return r;
}

/** The drawing's little picture for the drawings screen (a .boil file doesn't carry one). None where it can't be drawn. */
async function previewOf(p: Project, blobs: Map<string, Blob>): Promise<Blob | undefined> {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return undefined;
  const bitmaps = new Map<string, ImageBitmap>();
  const ensure = async (ids: Iterable<string>) => {
    for (const id of ids) { const b = blobs.get(id); if (b && !bitmaps.has(id)) try { bitmaps.set(id, await createImageBitmap(b)); } catch { /* left out of the picture */ } }
  };
  try {
    await ensure(assetsToDecode(p, blobs.keys())); // of a video, the preview asks for the first frame alone
    return await makeThumb(p, { get: (id) => bitmaps.get(id), ensure });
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
