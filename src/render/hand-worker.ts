import { Easel } from './easel';
import type { FinishAsk, Finished } from './finisher';
import type { FollowAsk, Followed } from './follower';
import type { Answer } from './hand';
import { LiveMaterial } from './live-material';
import type { StrokeItem } from '../model/types';
import { dropPieces } from './torn';

// Paints beside the app, in a thread of its own (see hand.ts), with the code the app paints with: what comes back is
// what the app would have made.

const easel = new Easel();
const none = { get: () => undefined }; // fills and pictures stay in the app

/** Pieces of the drawing, at its size. */
async function finish({ ops, w, h }: FinishAsk): Promise<(Finished | null)[]> {
  // (Each picture is taken as it is now, before the next op is painted over it.)
  const made = ops.map((op) => {
    const done = easel.paint(op, op.kind === 'erase', w, h, none);
    if (!done) return null;
    const { canvas, box } = done;
    return { box, pic: createImageBitmap(canvas, box[0], box[1], box[2] - box[0], box[3] - box[1]) };
  });
  dropPieces(); // the same op never comes back as the same object
  return Promise.all(made.map(async (m) => m && { box: m.box, pic: await m.pic }));
}

/** Strokes under the pen (the last ones: one that was lifted may still want its end). */
const strokes = new Map<number, { look: StrokeItem; live: LiveMaterial }>();
const MOST_STROKES = 8;
let screen: OffscreenCanvas | null = null;

/** The part of the screen where a stroke under the pen changed. */
async function follow({ stroke, look, add, ahead, view, w, h }: FollowAsk): Promise<Followed> {
  if (look) {
    strokes.set(stroke, { look, live: new LiveMaterial(look, none) });
    if (strokes.size > MOST_STROKES) strokes.delete(strokes.keys().next().value!);
  }
  const s = strokes.get(stroke);
  if (!s) throw new Error('that stroke is gone');
  if (add) {
    s.look.points.push(...add.points);
    s.look.w?.push(...(add.w ?? []));
    s.look.a?.push(...(add.a ?? []));
  }
  if (screen?.width !== w || screen.height !== h) screen = new OffscreenCanvas(w, h);
  const box = s.live.paint(screen.getContext('2d')!, view, ahead);
  return box ? { box, pic: await createImageBitmap(screen, box[0], box[1], box[2] - box[0], box[3] - box[1]) } : {};
}

self.onmessage = async ({ data: { id, q } }: MessageEvent<{ id: number; q: FinishAsk | FollowAsk }>) => {
  const answer = (a: Answer, pics: ImageBitmap[] = []) => self.postMessage(a, { transfer: pics });
  try {
    if (q.kind === 'follow') {
      const a = await follow(q);
      answer({ id, a }, a.pic ? [a.pic] : []);
      return;
    }
    const a = await finish(q);
    answer({ id, a }, a.flatMap((x) => (x ? [x.pic] : [])));
  } catch (err) {
    answer({ id, error: String(err) });
  }
};
