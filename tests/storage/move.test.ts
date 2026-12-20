import { expect, test } from 'vitest';
import { isOldHome, newOrigin, parseMoveMessage } from '../../src/storage/move';

test('only the old address offers the move', () => {
  expect(newOrigin()).toBe('https://boilpaint.github.io');
  expect(isOldHome('https://johnnyhjhj.github.io')).toBe(true);
  expect(isOldHome('https://boilpaint.github.io')).toBe(false);
  expect(isOldHome('https://evil.example')).toBe(false);
});

test('move messages are checked before use', () => {
  expect(parseMoveMessage({ type: 'boilpaint-move-ready' })).toEqual({ type: 'boilpaint-move-ready' });
  const b = new Blob(['x']);
  expect(parseMoveMessage({ type: 'boilpaint-move', backup: b })).toEqual({ type: 'boilpaint-move', backup: b });
  expect(parseMoveMessage({ type: 'boilpaint-move', backup: 'not a file' })).toBeNull();
  expect(parseMoveMessage({ type: 'boilpaint-move-done', added: 2, updated: 0, skipped: 1 })).toEqual({ type: 'boilpaint-move-done', added: 2, updated: 0, skipped: 1 });
  expect(parseMoveMessage({ type: 'boilpaint-move-done', added: -1, updated: 0, skipped: 0 })).toBeNull();
  expect(parseMoveMessage({ type: 'other' })).toBeNull();
  expect(parseMoveMessage(null)).toBeNull();
});
