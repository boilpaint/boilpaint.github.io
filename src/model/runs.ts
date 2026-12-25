import { boilKey, planOf } from './boils';
import { layCount, relay } from './lays';
import { isLookBrush, lookKey, strokeLook } from './looks';
import { insideOf, mergeLayout, type MergeOp, type RenderOp } from './merge';
import type { BoilSetting, EraseItem, InsideBlend, Look, LookEdge, Mat2D, StrokeItem } from './types';

/** Half of a torn two-tone piece, drawn in its own run: its middle (with a blend) or its torn edge. */
export interface PartOp { kind: 'part'; part: 'inside' | 'edge'; id: string; boil: BoilSetting; transform: Mat2D; of: StrokeItem | MergeOp }
/**
 * Modifier strokes that make one piece. 'mask': where the picture under it changes; 'rim': what is drawn around that (a
 * white or torn edge, a shadow). `cuts[i]`: the erases made after member i (the last ones too, so a rim follows them).
 */
export interface LookOp { kind: 'look'; part: 'mask' | 'rim'; id: string; boil: BoilSetting; transform: Mat2D; members: StrokeItem[]; cuts: EraseItem[][]; look: Look; edge: LookEdge }
export type RunOp = RenderOp | PartOp | LookOp;
/**
 * `blend`: the run is a torn two-tone middle drawn with this blend over what is under it (absent = normal).
 * `look`: the run changes the picture under it (its one op is the mask). `lay`: it shows only when a Reshuffle of `n`
 * layings is on its `i`th.
 */
export interface Run { key: string; boil: BoilSetting; ops: RunOp[]; blend?: InsideBlend; look?: Look; opacity?: number; lay?: { i: number; n: number } }

export { boilKey };

const IDENT: Mat2D = [1, 0, 0, 1, 0, 0];
const STILL: BoilSetting = { type: 'none', strength: 0 };
/** A setting without its movement. */
const stilled = (b: BoilSetting): BoilSetting => (b.fx && planOf(b).extras.length ? { ...STILL, fx: b.fx } : STILL);

/** The blend of a torn two-tone stroke or merged shape whose middle needs a run of its own, else null. */
export function splitBlend(op: RenderOp): InsideBlend | null {
  const s = op.kind === 'merge' ? op.members[op.members.length - 1] : op.kind === 'stroke' ? op : null;
  if (!s || s.brush !== 'torn2') return null;
  const b = insideOf(s).blend;
  return b === 'normal' ? null : b;
}

const parts = new WeakMap<object, [PartOp, PartOp]>();
function partsOf(of: StrokeItem | MergeOp): [PartOp, PartOp] {
  let p = parts.get(of);
  if (!p) {
    const base = { id: of.id, boil: of.boil, transform: IDENT, of };
    p = [{ kind: 'part', part: 'inside', ...base }, { kind: 'part', part: 'edge', ...base }];
    parts.set(of, p);
  }
  return p;
}

/** Looks that depend on the one stroke they are made with (where it was cut from, what it zooms in on): never joined. */
const ALONE = new Set(['lift', 'zoom']);

/** Whether anything is drawn around a modifier's area: a white or torn edge, or the shadow of a cut-out or a window. Pure. */
export const hasRim = (look: Look, edge: LookEdge): boolean =>
  edge === 'white' || edge === 'torn' || (edge === 'clean' && (look.kind === 'lift' || look.kind === 'reveal') && look.size > 0);

const lookOps = new WeakMap<StrokeItem, [LookOp, LookOp]>(); // by the newest member
function lookOpsOf(members: StrokeItem[], cuts: EraseItem[][], look: Look, edge: LookEdge, boil: BoilSetting): [LookOp, LookOp] {
  const newest = members[members.length - 1], prev = lookOps.get(newest);
  if (prev && prev[0].members.length === members.length && prev[0].members.every((m, k) => m === members[k])
    && prev[0].cuts.every((c, k) => c.length === cuts[k].length && c.every((x, j) => x === cuts[k][j]))) return prev;
  const base = { kind: 'look' as const, id: members[0].id, boil, transform: IDENT, members, cuts, look, edge };
  const made: [LookOp, LookOp] = [{ ...base, part: 'mask' }, { ...base, part: 'rim' }];
  lookOps.set(newest, made);
  return made;
}

/**
 * Split a layer's items into runs of consecutive draw items sharing a boil setting, after Merge groups are joined
 * (model/merge.ts). Erase items never split a run; each run's ops include every erase after its first draw item.
 * A torn two-tone middle with a blend gets a run of its own under its edge (same boil and id, so it boils the same).
 * Neighbouring modifier strokes with the same settings make one run that changes the picture under it, with a second one
 * for its rim. A Reshuffle gives a run for each laying (`frames`: the boil's steps).
 */
export function splitRuns(items: Parameters<typeof mergeLayout>[0], frames = 1): Run[] {
  const runs: Run[] = [];
  const pieces: { members: StrokeItem[]; cuts: EraseItem[][]; look: Look; edge: LookEdge; boil: BoilSetting; mask: Run; rim: Run | null }[] = [];
  const lays = layCount(frames);
  let last: string | null = null; // key of the run the previous draw item belongs to
  for (const it of mergeLayout(items)) {
    if (it.kind === 'erase') {
      for (const r of runs) if (r.ops.length) r.ops.push(it); // a modifier's runs are empty until the end
      for (const p of pieces) p.cuts[p.cuts.length - 1].push(it);
      continue;
    }
    if (it.kind === 'stroke' && isLookBrush(it.brush)) {
      const sl = strokeLook(it);
      if (!sl) continue; // a look this version doesn't know
      const boil = it.boil.type === 'reshuffle' ? STILL : it.boil;
      const key = `look|${lookKey(sl.look)}|${sl.edge}|${it.opacity}|${boilKey(boil)}`;
      const top = pieces[pieces.length - 1];
      if (key === last && !ALONE.has(sl.look.kind)) { top.members.push(it); top.cuts.push([]); continue; }
      const mask: Run = { key, boil, ops: [], look: sl.look, opacity: it.opacity };
      const rim: Run | null = hasRim(sl.look, sl.edge) ? { key: `rim|${key}`, boil, ops: [] } : null;
      runs.push(mask);
      if (rim) runs.push(rim);
      pieces.push({ members: [it], cuts: [[]], ...sl, boil, mask, rim });
      last = key;
      continue;
    }
    const boil = it.boil;
    const key = boilKey(boil);
    if (boil.type === 'reshuffle' && boil.strength > 0 && lays > 1) {
      if (key === last) for (let i = 0; i < lays; i++) runs[runs.length - lays + i].ops.push(relay(it, i, boil.strength));
      else for (let i = 0; i < lays; i++) runs.push({ key: `${key}#${i}/${lays}`, boil: stilled(boil), ops: [relay(it, i, boil.strength)], lay: { i, n: lays } });
      last = key;
      continue;
    }
    const blend = splitBlend(it);
    if (blend) {
      const [inside, edge] = partsOf(it as StrokeItem | MergeOp);
      runs.push({ key: `${key}|${blend}`, boil, ops: [inside], blend });
      runs.push({ key, boil, ops: [edge] });
      last = key;
      continue;
    }
    if (key === last) {
      runs[runs.length - 1].ops.push(it);
    } else {
      runs.push({ key, boil, ops: [it] });
      last = key;
    }
  }
  for (const p of pieces) {
    const [mask, rim] = lookOpsOf(p.members, p.cuts, p.look, p.edge, p.boil);
    p.mask.ops = [mask];
    if (p.rim) p.rim.ops = [rim];
  }
  return runs;
}
