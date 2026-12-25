import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Hand, type HandPort } from '../../src/render/hand';

/** A stand-in for a worker: it writes down what it is sent, and answers when told to. */
function worker() {
  const sent: { id: number; q: unknown }[] = [];
  const port: HandPort = { postMessage: (m) => { sent.push(m as { id: number; q: unknown }); }, onmessage: null, onerror: null, terminate: () => { state.stopped = true; } };
  const state = { stopped: false };
  return { port, sent, state, answer: (i: number, a: unknown, error?: string) => port.onmessage?.({ data: { id: sent[i].id, a, error } } as MessageEvent), stop: () => port.onerror?.(new Event('error') as ErrorEvent) };
}

describe('Hand', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  test('is made when it is first needed, and each answer goes to what was asked', async () => {
    const w = worker(), make = vi.fn(() => w.port), h = new Hand(make);
    expect(make).not.toHaveBeenCalled();
    const a = h.ask('a'), b = h.ask('b');
    expect(make).toHaveBeenCalledTimes(1);
    expect(w.sent.map((m) => m.q)).toEqual(['a', 'b']);
    w.answer(1, 'B'); w.answer(0, 'A');
    expect(await a).toBe('A');
    expect(await b).toBe('B');
  });

  test('something it could not do is given back as null, and it goes on', async () => {
    const w = worker(), h = new Hand(() => w.port);
    const a = h.ask('a');
    w.answer(0, undefined, 'no such brush');
    expect(await a).toBeNull();
    expect(h.broken).toBe(false);
    const b = h.ask('b');
    w.answer(1, 'B');
    expect(await b).toBe('B');
  });

  test('where none can be made, everything is given back at once, and it is not tried again', async () => {
    const make = vi.fn(() => { throw new Error('no workers here'); }), h = new Hand(make);
    expect(await h.ask('a')).toBeNull();
    expect(h.broken).toBe(true);
    expect(await h.ask('b')).toBeNull();
    expect(make).toHaveBeenCalledTimes(1);
  });

  test('one that stops gives back all it was asked, and is not asked again', async () => {
    const w = worker(), h = new Hand(() => w.port), a = h.ask('a'), b = h.ask('b');
    w.stop();
    expect(await a).toBeNull();
    expect(await b).toBeNull();
    expect(h.broken).toBe(true);
    expect(w.state.stopped).toBe(true);
    expect(await h.ask('c')).toBeNull();
    expect(w.sent.length).toBe(2);
  });

  test('one that says nothing for too long counts as stopped; each answer gives it as long again', async () => {
    const w = worker(), h = new Hand(() => w.port, 1000), a = h.ask('a'), b = h.ask('b');
    vi.advanceTimersByTime(900);
    w.answer(0, 'A');
    vi.advanceTimersByTime(900);
    expect(h.broken).toBe(false);
    vi.advanceTimersByTime(200);
    expect(await a).toBe('A');
    expect(await b).toBeNull();
    expect(h.broken).toBe(true);
  });

  test('with nothing asked it can rest as long as it likes', async () => {
    const w = worker(), h = new Hand(() => w.port, 1000), a = h.ask('a');
    w.answer(0, 'A');
    expect(await a).toBe('A');
    vi.advanceTimersByTime(60_000);
    expect(h.broken).toBe(false);
  });

  test('waking it makes it, without asking anything of it', () => {
    const w = worker(), make = vi.fn(() => w.port), h = new Hand(make);
    h.wake(); h.wake();
    expect(make).toHaveBeenCalledTimes(1);
    expect(w.sent).toEqual([]);
  });

  test('let go: it is stopped, and what was asked is given back', async () => {
    const w = worker(), h = new Hand(() => w.port), a = h.ask('a');
    h.dispose();
    expect(w.state.stopped).toBe(true);
    expect(await a).toBeNull();
  });
});
