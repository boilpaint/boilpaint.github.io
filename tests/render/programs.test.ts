import { afterEach, describe, expect, test, vi } from 'vitest';
import type { GL } from '../../src/render/gl';
import { Programs } from '../../src/render/programs';

/** A stand-in for the graphics chip: it writes down what it is asked, in order. `waits` are the calls that block. */
function chip({ broken = [] as string[], parallel = true, done = (): boolean => true, lost = false } = {}) {
  const log: string[] = [];
  const gl = {
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, LINK_STATUS: 3, COMPILE_STATUS: 4,
    createShader: (type: number) => ({ type, src: '' }), shaderSource: (s: { src: string }, src: string) => { s.src = src; }, compileShader: () => {},
    createProgram: () => ({ name: '' }), attachShader: (p: { name: string }, s: { type: number; src: string }) => { if (s.type === 2) p.name = s.src; },
    linkProgram: (p: { name: string }) => { log.push('start ' + p.name); },
    getProgramParameter: (p: { name: string }, what: number) => { if (what === 9) return done(); log.push('wait ' + p.name); return !lost && !broken.includes(p.name); },
    getShaderParameter: () => false, getShaderInfoLog: () => 'bad', getProgramInfoLog: () => 'bad',
    deleteShader: () => {}, deleteProgram: (p: { name: string }) => { log.push('delete ' + p.name); },
    getUniformLocation: (p: { name: string }, u: string) => `${p.name}.${u}`,
    getExtension: () => (parallel ? { COMPLETION_STATUS_KHR: 9 } : null), isContextLost: () => lost,
  } as unknown as GL;
  return { gl, log, of: (k: string) => ({ vs: 'v', fs: k, uniforms: ['uSize'] }) };
}
afterEach(() => { vi.restoreAllMocks(); });

describe('Programs', () => {
  test('starting some waits for none of them, and each is waited for once, when it is used', () => {
    const { gl, log, of } = chip(), p = new Programs(gl, of);
    p.warm('a'); p.warm('b'); p.warm('a');
    expect(log).toEqual(['start a', 'start b']);
    expect(p.get('b')!.u.uSize).toBe('b.uSize');
    expect(p.get('b')).toBe(p.get('b'));
    expect(log).toEqual(['start a', 'start b', 'wait b']);
  });
  test('one that was not started is made when it is used', () => {
    const { gl, log, of } = chip(), p = new Programs(gl, of);
    expect(p.get('a')).not.toBeNull();
    expect(log).toEqual(['start a', 'wait a']);
  });
  test('ready says whether one can be used without waiting, and starts it', () => {
    let done = false;
    const { gl, log, of } = chip({ done: () => done }), p = new Programs(gl, of);
    expect(p.ready('a')).toBe(false);
    done = true;
    expect(p.ready('a')).toBe(true);
    expect(log).toEqual(['start a']);
  });
  test('where the browser cannot tell, one that was started counts as ready', () => {
    const { gl, of } = chip({ parallel: false });
    expect(new Programs(gl, of).ready('a')).toBe(true);
  });
  test('one this device cannot make is said once, and is none from then on', () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { gl, log, of } = chip({ broken: ['a'] }), p = new Programs(gl, of);
    expect(p.get('a')).toBeNull();
    expect(p.get('a')).toBeNull();
    expect(p.ready('a')).toBe(true); // (nothing to wait for)
    expect(said).toHaveBeenCalledTimes(1);
    expect(log).toEqual(['start a', 'wait a', 'delete a']);
  });
  test('one that nothing can be shown without stops the work', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { gl, of } = chip({ broken: ['a'] }), p = new Programs(gl, of);
    expect(() => p.must('a')).toThrow('a program');
    expect(p.must('b')).toBe(p.get('b'));
  });
  test('a lost graphics connection is no fault of the program', () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { gl, of } = chip({ lost: true }), p = new Programs(gl, of);
    expect(p.get('a')).toBeNull();
    expect(said).not.toHaveBeenCalled();
  });
  test('letting go deletes the finished and the started ones', () => {
    const { gl, log, of } = chip(), p = new Programs(gl, of);
    p.get('a'); p.warm('b'); p.dispose();
    expect(log.filter((x) => x.startsWith('delete'))).toEqual(['delete a', 'delete b']);
  });
});
