import { Easel } from './easel';
import type { FinishAsk, Finished } from './finisher';
import type { Answer } from './hand';
import { dropPieces } from './torn';

// Paints beside the app, in a thread of its own (see hand.ts), with the code the app paints with: what comes back is
// what the app would have made.

const easel = new Easel();
const none = { get: () => undefined }; // fills and pictures stay in the app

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

self.onmessage = async ({ data }: MessageEvent<{ id: number; q: FinishAsk }>) => {
  const answer = (a: Answer, pics: ImageBitmap[] = []) => self.postMessage(a, { transfer: pics });
  try {
    const a = await finish(data.q);
    answer({ id: data.id, a }, a.flatMap((x) => (x ? [x.pic] : [])));
  } catch (err) {
    answer({ id: data.id, error: String(err) });
  }
};
