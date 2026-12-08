import { describe, expect, test } from 'vitest';
import { hueOf, identiconCells, nameColour, shortNpub } from './identity.ts';

const A = '8bdd1aff3a5c90e1b7f4d2c6a9e8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0';
const B = 'b2c949c0f6c2a6f4b4d1b9cd94d3a2b7e93ad0b1c0d1e2f3a4b5c6d7e8f9a0b1';

describe('name colour', () => {
  test('the hue is fixed per pubkey, in range, and differs between pubkeys', () => {
    expect(hueOf(A)).toBe(hueOf(A));
    expect(hueOf(A)).toBeGreaterThanOrEqual(0);
    expect(hueOf(A)).toBeLessThan(360);
    expect(hueOf(A)).not.toBe(hueOf(B));
  });
  test('the lightness follows the scheme', () => {
    const h = hueOf(A);
    expect(nameColour(A, 'dark')).toBe(`hsl(${h} 85% 66%)`);
    expect(nameColour(A, 'light')).toBe(`hsl(${h} 70% 32%)`);
  });
});

describe('identicon', () => {
  test('5×5, mirrored left to right, the same every time', () => {
    const cells = identiconCells(A);
    expect(cells).toEqual(identiconCells(A));
    for (const [col, row] of cells) {
      expect(col).toBeGreaterThanOrEqual(0);
      expect(col).toBeLessThan(5);
      expect(row).toBeLessThan(5);
      expect(cells.some(([c, r]) => c === 4 - col && r === row)).toBe(true);
    }
    expect(identiconCells(A)).not.toEqual(identiconCells(B));
  });
  test('cell bits come from hex digits 8–22 (odd = lit)', () => {
    const all = `${'0'.repeat(8)}${'1'.repeat(15)}`.padEnd(64, '0');
    expect(identiconCells(all)).toHaveLength(25);
    expect(identiconCells('0'.repeat(64))).toHaveLength(0);
  });
});

test('the short npub', () => {
  expect(shortNpub(A)).toMatch(/^npub1[0-9a-z]{6}…[0-9a-z]{4}$/);
});
