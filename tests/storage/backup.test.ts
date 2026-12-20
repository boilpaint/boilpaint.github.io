import 'fake-indexeddb/auto';
import { describe, expect, test } from 'vitest';
import { createProject } from '../../src/model/project';
import type { DrawingLayer, Project } from '../../src/model/types';
import { backupAll, backupDue, isBackupFile, restoreBackup, restorePlan } from '../../src/storage/backup';
import { deleteProject, getAssets, listProjects, loadProject, putAsset, saveProject } from '../../src/storage/db';

const fill = (mask: string) => ({ kind: 'fill' as const, id: 'f' + mask, transform: [1, 0, 0, 1, 0, 0] as [number, number, number, number, number, number], color: '#000', opacity: 1, mask, x: 0, y: 0, w: 4, h: 4, boil: { type: 'none' as const, strength: 0 } });
const drawing = (name: string, mask?: string): Project => {
  const p = createProject({ name, width: 100, height: 100, background: '#fff' });
  return mask ? { ...p, layers: [{ ...(p.layers[0] as DrawingLayer), items: [fill(mask)] }] } : p;
};

describe('backup of every drawing', () => {
  test('backs up all drawings with their pictures, and restores them with the same ids', async () => {
    for (const m of await listProjects()) await deleteProject(m.id);
    const a = drawing('Lyon', 'm1'), b = drawing('Paris');
    await saveProject(a); await saveProject(b);
    await putAsset(a.id, 'm1', new Blob([new Uint8Array([1, 2, 3])]));
    const { blob, count } = await backupAll();
    expect(count).toBe(2);
    expect(await isBackupFile(blob)).toBe(true);

    // a fresh device (every drawing gone), then restore
    for (const m of await listProjects()) await deleteProject(m.id);
    expect(await listProjects()).toEqual([]);
    expect(await listProjects()).toEqual([]);
    const r = await restoreBackup(blob);
    expect(r).toEqual({ added: 2, copied: 0, skipped: 0 });
    expect((await listProjects()).map((m) => m.name).sort()).toEqual(['Lyon', 'Paris']);
    expect((await loadProject(a.id))!.name).toBe('Lyon');
    expect([...(await getAssets(a.id)).keys()]).toEqual(['m1']);
    // restoring the same backup again adds nothing
    expect(await restoreBackup(blob)).toEqual({ added: 0, copied: 0, skipped: 2 });
  });

  test('a single drawing file is not a backup', async () => {
    const { saveBoilFile } = await import('../../src/storage/file');
    expect(await isBackupFile(await saveBoilFile(drawing('x'), new Map()))).toBe(false);
    expect(await isBackupFile(new Blob(['hello']))).toBe(false);
  });
});

test('restore never replaces a drawing: a different version comes in as a copy, once', () => {
  const have = [{ id: 'a', updatedAt: 10 }, { id: 'b', updatedAt: 10 }, { id: 'b-from-20', updatedAt: 20 }];
  expect(restorePlan(have, [{ id: 'a', updatedAt: 10 }, { id: 'a', updatedAt: 99 }, { id: 'b', updatedAt: 20 }, { id: 'c', updatedAt: 1 }]))
    .toEqual(['skip', 'copy', 'skip', 'add']);
});

test('a drawing edited after the backup keeps its edits; the backup version arrives as a copy', async () => {
  for (const m of await listProjects()) await deleteProject(m.id);
  const x = drawing('Paris');
  await saveProject(x);
  const { blob } = await backupAll();
  await saveProject({ ...x, name: 'Paris (edited)', updatedAt: x.updatedAt + 5000 });
  expect(await restoreBackup(blob)).toMatchObject({ added: 0, copied: 1 });
  const names = (await listProjects()).map((m) => m.name);
  expect(names).toContain('Paris (edited)');
  expect(names).toContain('Paris (from backup)');
  expect(await restoreBackup(blob)).toMatchObject({ added: 0, copied: 0, skipped: 1 }); // not a second copy
});

describe('backup reminder', () => {
  const day = 86_400_000;
  test('not until there is something new to back up, and a few days have passed', () => {
    expect(backupDue({ drawings: 0, lastChange: 10 * day, lastBackup: 0, firstSeen: 0, now: 10 * day })).toBe(false);
    expect(backupDue({ drawings: 3, lastChange: 1 * day, lastBackup: 2 * day, firstSeen: 0, now: 30 * day })).toBe(false); // nothing new
    expect(backupDue({ drawings: 3, lastChange: 5 * day, lastBackup: 4 * day, firstSeen: 0, now: 5 * day })).toBe(false); // backed up yesterday
    expect(backupDue({ drawings: 3, lastChange: 8 * day, lastBackup: 4 * day, firstSeen: 0, now: 8 * day })).toBe(true);
  });
  test('never backed up: counts from the first time Boilpaint saw drawings', () => {
    expect(backupDue({ drawings: 1, lastChange: day, lastBackup: 0, firstSeen: day, now: 2 * day })).toBe(false);
    expect(backupDue({ drawings: 1, lastChange: 4 * day, lastBackup: 0, firstSeen: day, now: 4 * day })).toBe(true);
  });
});
