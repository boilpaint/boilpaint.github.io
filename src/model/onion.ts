import { animOf, frameCount, isAnimated, skinOf } from './anim';
import { onionRuns } from './cels';
import { same } from './links';
import { isLookItem, plainItem } from './looks';
import { mergeLayout } from './merge';
import type { RunOp } from './runs';
import type { Item, Project, StrokeItem } from './types';

// Onion skin: faint copies of the drawings before (red) and after (blue) the one on show, fainter further away. Ink that is
// on the one on show as well (it was copied) is left out: it would only be tinted.

/** The drawings one step away: one list for each layer that has one, bottom first, shown in one color, `alpha` strong. */
export interface OnionStep { lists: Item[][]; color: string; alpha: number }
/** `key` stays the same for as long as the same drawings are shown the same way (drawing on the frame itself changes nothing). */
export interface Onion { key: string; steps: OnionStep[] }

const NEAR = [1, 0.6, 0.38];
const ids = new WeakMap<object, number>();
let last = 0;
const idOf = (o: object): number => { let id = ids.get(o); if (!id) ids.set(o, id = ++last); return id; };

const twins = new WeakMap<Item, Item>(); // ink found to be the same: comparing long lines takes a while
const alike = (a: Item, b: Item): boolean => a === b || twins.get(a) === b || (same(a, b) && !!twins.set(a, b));
/** What a drawing has that the one on show hasn't. Its erasers stay, for they may cut what is left. */
function apart(items: Item[], here: ReadonlyMap<string, Item>): Item[] {
  const left = items.filter((it) => { const mine = it.kind === 'erase' ? undefined : here.get(it.id); return !mine || !alike(it, mine); });
  return left.length === items.length ? items : left.some((it) => it.kind !== 'erase') ? left : [];
}

/** The onion skin around frame f, farthest first; null: none. Each layer counts its own drawings, so a held one is one step. Pure. */
export function onionAt(p: Project, f: number): Onion | null {
  if (frameCount(p) < 2 || !animOf(p).onion) return null;
  const skin = skinOf(p), steps: OnionStep[] = [];
  const around = p.layers.flatMap((l) => (l.visible && isAnimated(l) ? [{ l, here: new Map((l.frames[f] ?? []).map((it) => [it.id, it])), ...onionRuns(l, f, skin.before, skin.after) }] : []));
  let key = '';
  for (const d of [3, 2, 1]) for (const [when, color, most] of [['before', '#ff3d6e', 0.32], ['after', '#2f7bff', 0.22]] as const) {
    const lists: Item[][] = [], names: string[] = [];
    for (const x of around) {
      const at = x[when][d - 1], items = at === undefined ? [] : x.l.frames[at], left = apart(items, x.here);
      if (!left.length) continue;
      lists.push(left);
      names.push(idOf(items) + (left === items ? '' : '-' + left.map(idOf).join('.')));
    }
    if (!lists.length) continue;
    const alpha = Math.min(1, ((most * skin.strength) / 60) * NEAR[d - 1]);
    steps.push({ lists, color, alpha });
    key += `${color},${alpha}:${names.join()};`;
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
