import type { Box } from './raster';

/** Where a piece is: `box` of the page, from x, y on on one of the sheets. */
export interface Place<S> { on: S; x: number; y: number; box: Box }

interface Row { x: number; y: number; h: number }
interface Sheet<K, S> { on: S; rows: Row[]; used: number; keys: K[] }

/** A row takes a piece that is at least this much of its height, so that low pieces don't waste high rows. */
const SNUG = 0.7;

/**
 * Keeps pieces of pictures on big sheets that are made once: making a picture of its own for each piece takes the
 * graphics chip far longer than painting it. Pieces lie in rows. When `most` sheets are full, the one whose pieces have
 * gone unused the longest is used again, and all that was on it is gone. What was used since the last `settle` never
 * goes, so nothing in use is dropped halfway.
 */
export class Shelves<K, S> {
  private at = new Map<K, { sheet: Sheet<K, S>; place: Place<S> }>();
  private sheets: Sheet<K, S>[] = [];
  private turn = 0;

  constructor(readonly w: number, readonly h: number, private most: number, private make: () => S, private drop: (s: S) => void) {}

  /** Asking for a piece counts as using it. */
  get(k: K): Place<S> | undefined {
    const e = this.at.get(k);
    if (e) e.sheet.used = this.turn;
    return e?.place;
  }

  /** A place for a piece that has none yet: what is in `box` of the page, at most as big as a sheet. */
  put(k: K, box: Box): Place<S> {
    const w = box[2] - box[0], h = box[3] - box[1];
    let sheet: Sheet<K, S> | undefined, row: Row | null = null;
    for (const s of this.sheets) if ((row = this.room(s, w, h))) { sheet = s; break; }
    if (!sheet || !row) {
      const old = this.sheets.length < this.most ? null : this.longestUnused();
      if (old && old.used < this.turn) { sheet = old; this.wipe(old); } else this.sheets.push(sheet = { on: this.make(), rows: [], used: 0, keys: [] });
      row = this.room(sheet, w, h)!;
    }
    const place = { on: sheet.on, x: row.x, y: row.y, box };
    row.x += w;
    sheet.used = this.turn;
    sheet.keys.push(k);
    this.at.set(k, { sheet, place });
    return place;
  }

  /** Ends a turn, and gives back the sheets there are too many of. */
  settle(): void {
    this.turn++;
    while (this.sheets.length > this.most) {
      const old = this.longestUnused();
      this.wipe(old);
      this.sheets.splice(this.sheets.indexOf(old), 1);
      this.drop(old.on);
    }
  }

  clear(): void {
    for (const s of this.sheets) this.drop(s.on);
    this.sheets = [];
    this.at.clear();
  }

  private longestUnused(): Sheet<K, S> { return this.sheets.reduce((a, b) => (b.used < a.used ? b : a)); }

  private wipe(s: Sheet<K, S>): void {
    for (const k of s.keys) this.at.delete(k);
    s.keys = [];
    s.rows = [];
  }

  /** A row of a sheet with room for a piece: one about as high, else a new one, else any that is high enough. */
  private room(s: Sheet<K, S>, w: number, h: number): Row | null {
    const fits = s.rows.filter((r) => r.h >= h && r.x + w <= this.w), snug = fits.find((r) => h >= r.h * SNUG);
    if (snug) return snug;
    const last = s.rows[s.rows.length - 1], y = last ? last.y + last.h : 0;
    if (y + h <= this.h) { const r = { x: 0, y, h }; s.rows.push(r); return r; }
    return fits[0] ?? null;
  }
}
