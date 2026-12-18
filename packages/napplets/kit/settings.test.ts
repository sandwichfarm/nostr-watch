import { expect, test } from 'vitest';
import { GLOBE_PARAMS } from './globe/defs.ts';
import { resolve } from './globe/params.ts';
import { pushReader } from './settings.ts';

test('the first push is the start; later ones carry only what changed', () => {
  const read = pushReader();
  expect(read({ a: 1, list: ['x'] })).toEqual({ initial: true, values: { a: 1, list: ['x'] } });
  expect(read({ a: 1, list: ['x'] })).toEqual({ initial: false, values: {} });
  expect(read({ a: 2, list: ['x'] })).toEqual({ initial: false, values: { a: 2 } });
  expect(read({ a: 2, list: ['x', 'y'] })).toEqual({ initial: false, values: { list: ['x', 'y'] } });
});

test('what the user set is over what the shell starts with, over the default', () => {
  const values = resolve(GLOBE_PARAMS, { rotation: 5, glow: 0.1 }, { rotation: 8 });
  expect([values.rotation, values.glow, values.cooldown]).toEqual([8, 0.1, 20]);
});
