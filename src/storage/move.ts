/**
 * Boilpaint's new home. The old address (johnnyhjhj.github.io/boilpaint) shared its storage with other apps on that
 * site, so clearing or uninstalling one of them wiped the drawings. The old site offers "Move my drawings": it opens
 * the new site, which says it's ready; the old site sends a backup of every drawing (see backup.ts); the new site
 * restores it and says how many arrived. Each side only talks to the other's exact address.
 * Build-time overrides (VITE_MOVE_NEW_HOME, VITE_MOVE_OLD_HOMES, comma-separated) are for testing on localhost.
 */
const env = import.meta.env ?? {};
export const NEW_HOME: string = env.VITE_MOVE_NEW_HOME || 'https://boilpaint.github.io/';
export const OLD_HOMES: string[] = (env.VITE_MOVE_OLD_HOMES || 'https://johnnyhjhj.github.io').split(',').map((s: string) => s.trim()).filter(Boolean);
export const newOrigin = (): string => new URL(NEW_HOME).origin;

/** Whether this page is the old address (so it should offer the move). */
export const isOldHome = (origin: string): boolean => OLD_HOMES.includes(origin) && origin !== newOrigin();

export type MoveMessage =
  | { type: 'boilpaint-move-ready' }
  | { type: 'boilpaint-move'; backup: Blob }
  | { type: 'boilpaint-move-done'; added: number; copied: number; skipped: number }
  | { type: 'boilpaint-move-failed' };

/** The message, if it is one of ours with the right shape; otherwise null. Pure. */
export function parseMoveMessage(data: unknown): MoveMessage | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const n = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0;
  switch (d.type) {
    case 'boilpaint-move-ready': case 'boilpaint-move-failed': return { type: d.type };
    case 'boilpaint-move': return typeof Blob !== 'undefined' && d.backup instanceof Blob ? { type: d.type, backup: d.backup } : null;
    case 'boilpaint-move-done': return n(d.added) && n(d.copied) && n(d.skipped) ? { type: d.type, added: d.added as number, copied: d.copied as number, skipped: d.skipped as number } : null;
    default: return null;
  }
}

/** The new site, opened by the old one to receive: its address ends in #move. */
export const MOVE_HASH = '#move';
/** How long the old page waits for the new one to answer before offering the backup file instead. */
export const MOVE_WAIT_MS = 20_000;

/** Whether the new home is up (its manifest loads; GitHub Pages allows reading it from another site). Offline: no. */
export async function newHomeIsUp(fetcher: typeof fetch = fetch): Promise<boolean> {
  try { return (await fetcher(new URL('manifest.webmanifest', NEW_HOME).href, { cache: 'no-store' })).ok; } catch { return false; }
}
