import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { EXTRAS, MOVES } from '../../src/model/boils';
import { BOIL_ROWS, BOIL_STEPS } from '../../src/ui/boil-panel';

test('the tiles take their pictures from the sheet that was drawn for them', () => {
  const css = readFileSync('src/ui/style.css', 'utf8'), rule = css.match(/\.bp-boilpic \{[^}]*\}/)![0];
  expect(existsSync('src/ui/boils.webp')).toBe(true);
  expect(BOIL_ROWS).toEqual([...MOVES, ...EXTRAS]);
  expect(rule).toContain(`calc(var(--row) * 100% / ${BOIL_ROWS.length - 1}) / ${BOIL_STEPS * 100}% ${BOIL_ROWS.length * 100}%`);
  expect(rule).toContain(`steps(${BOIL_STEPS}, jump-none)`);
});
