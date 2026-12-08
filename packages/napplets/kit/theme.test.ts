import { expect, test } from 'vitest';
import { coloursOf, HOUSE_DARK, HOUSE_LIGHT, luminance } from './theme.ts';

test('a theme is taken only when every colour is hex', () => {
  expect(coloursOf({ colors: { background: '#000', text: '#fff', primary: '#0f0' } })).toEqual({ background: '#000', text: '#fff', primary: '#0f0' });
  expect(coloursOf({ colors: { background: 'red', text: '#fff', primary: '#0f0' } })).toBeNull();
  expect(coloursOf({ colors: { background: '#000', text: 'url(x)', primary: '#0f0' } })).toBeNull();
  expect(coloursOf(null)).toBeNull();
});

test('the house palettes are dark and light', () => {
  expect(luminance(HOUSE_DARK.background)).toBeLessThan(0.1);
  expect(luminance(HOUSE_LIGHT.background)).toBeGreaterThan(0.8);
});
