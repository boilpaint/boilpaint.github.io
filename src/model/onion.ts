import { animOf, frameCount, isAnimated, skinOf } from './anim';
import { onionRuns } from './cels';
import { isLookItem, plainItem } from './looks';
import { mergeLayout } from './merge';
import type { RunOp } from './runs';
import type { Item, Project, StrokeItem } from './types';

// Onion skin: faint copies of the drawings before (red) and after (blue) the one on show, fainter further away.

/** The drawings one step away: one list for each layer that has one, bottom first, shown in one color, `alpha` strong. */
export interface OnionStep { lists: Item[][]; color: string; alpha: number }
/** `key` stays the same for as long as the same drawings are shown the same way (drawing on the frame itself changes nothing). */
export interface Onion { key: string; steps: OnionStep[] }

const NEAR = [1, 0.6, 0.38];
const ids = new WeakMap<object, number>();
let last = 0;
const idOf = (o: object): number => { let id = ids.get(o); if (!id) ids.set(o, id = ++last); return id; };

/** The onion skin around frame f, farthest first; null: none. Each layer counts its own drawings, so a held one is one step. Pure. */
export function onionAt(p: Project, f: number): Onion | null {
  if (frameCount(p) < 2 || !animOf(p).onion) return null;
  const skin = skinOf(p), steps: OnionStep[] = [];
  const around = p.layers.flatMap((l) => (l.visible && isAnimated(l) ? [{ l, ...onionRuns(l, f, skin.before, skin.after) }] : []));
  let key = '';
  for (const d of [3, 2, 1]) for (const [when, color, most] of [['before', '#ff3d6e', 0.32], ['after', '#2f7bff', 0.22]] as const) {
    const lists = around.flatMap((x) => { const at = x[when][d - 1], items = at === undefined ? undefined : x.l.frames[at]; return items?.length ? [items] : []; });
    if (!lists.length) continue;
    const alpha = Math.min(1, ((most * skin.strength) / 60) * NEAR[d - 1]);
    steps.push({ lists, color, alpha });
    key += `${color},${alpha}:${lists.map(idOf).join()};`;
  }
  return steps.length ? { key, steps } : null;
}

const plain = new WeakMap<StrokeItem, StrokeItem>();
/** A modifier as an outline or a band: there is no picture under it to change. The same one each time. */
function outlined(it: StrokeItem): StrokeItem {
  let o = plain.get(it);
  if (!o) plain.set(it, o = plainItem(it));
  return o;
}

/**
 * What to paint for a step: groups of ops, each painted on a sheet of its own (an eraser must only cut its own layer), all
 * of them together one silhouette. The ops are the same objects each time, so finished pieces can be used again. Pure.
 */
export function onionOps(lists: readonly (readonly Item[])[]): RunOp[][] {
  const out: RunOp[][] = [];
  for (const items of lists) {
    const ops: RunOp[] = mergeLayout(items).map((op) => (op.kind === 'stroke' && isLookItem(op) ? outlined(op) : op));
    if (out.length && !items.some((it) => it.kind === 'erase')) out[out.length - 1].push(...ops); else out.push([...ops]);
  }
  return out;
}
