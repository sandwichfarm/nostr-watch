import { describe, expect, it } from 'vitest';
import { relayColour, relayTint } from './tint.ts';

describe('relay tint', () => {
  it('matches the nostr.watch site for a known relay', () => {
    const { h, j } = relayTint('wss://cfrelay.haorendashutest.workers.dev/');
    expect(h).toBe(55);
    expect(j).toBeCloseTo(0.706, 3);
  });
  it('is light on dark and dark on light', () => {
    expect(relayColour('wss://a.example/', 'dark')).toMatch(/^hsl\(\d+ [\d.]+% (7\d|76)[\d.]*%\)$/);
    expect(relayColour('wss://a.example/', 'light')).toMatch(/^hsl\(\d+ [\d.]+% 2\d[\d.]*%\)$/);
  });
});
