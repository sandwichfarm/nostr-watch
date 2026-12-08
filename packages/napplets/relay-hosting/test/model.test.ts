import { describe, expect, it } from 'vitest';
import type { Relay } from '../../kit/nip66.ts';
import { concentration, hosting, labelOf, linkParams, treemap } from '../src/model.ts';

const relay = (isp: string | null, as: string | null, countryCode: string | null, country: string | null = null): Relay =>
  ({ url: `wss://${Math.random()}`, network: 'clearnet', latest: { isp, as, countryCode, country } } as unknown as Relay);

describe('hosting', () => {
  const relays = [
    relay('Cloudflare', 'AS13335 Cloudflare', 'US', 'United States'),
    relay('Cloudflare', 'AS13335 Cloudflare', 'US', 'United States'),
    relay('Hetzner', 'AS24940 Hetzner', 'DE'),
    relay('OVH', 'AS16276 OVH', 'FR'),
    relay(null, null, null),
  ];

  it('measures concentration over placed relays only', () => {
    const r = hosting(relays, 'isp');
    expect(r.known).toBe(4);
    expect(r.unknown).toBe(1);
    expect(r.groups.map((g) => g.key)).toEqual(['Cloudflare', 'Hetzner', 'OVH']);
    expect(r.hhi).toBe(50 ** 2 + 25 ** 2 + 25 ** 2);
    expect(r.top1).toBe(0.5);
    expect(r.top3).toBe(1);
    expect(r.half).toBe(1);
  });

  it('bands the index', () => {
    expect(concentration(999).level).toBe('low');
    expect(concentration(1000).level).toBe('moderate');
    expect(concentration(1801).level).toBe('high');
  });

  it('links an ASN only when it has a single ISP', () => {
    const asn = hosting(relays, 'asn').groups[0];
    expect(linkParams('asn', asn)).toEqual({ isp: 'Cloudflare' });
    const mixed = hosting([relay('A', 'AS1 X', 'US'), relay('B', 'AS1 X', 'US')], 'asn').groups[0];
    expect(linkParams('asn', mixed)).toBeNull();
    expect(linkParams('country', hosting(relays, 'country').groups[0])).toEqual({ country: 'US' });
    expect(labelOf('country', hosting(relays, 'country').groups[0])).toBe('United States (US)');
  });
});

describe('treemap', () => {
  it('fills the box exactly, without overlap', () => {
    for (const aspect of [0.4, 1, 2.5]) {
      const values = [50, 20, 12, 8, 5, 3, 1, 1];
      const cells = treemap(values, aspect);
      expect(cells).toHaveLength(values.length);
      const area = cells.reduce((sum, c) => sum + c.w * c.h, 0);
      expect(area).toBeCloseTo(10000, 3);
      cells.forEach((c) => {
        expect(c.x).toBeGreaterThanOrEqual(-1e-9);
        expect(c.y).toBeGreaterThanOrEqual(-1e-9);
        expect(c.x + c.w).toBeLessThanOrEqual(100 + 1e-6);
        expect(c.y + c.h).toBeLessThanOrEqual(100 + 1e-6);
        // area proportional to value (aspect-corrected: % of width × % of height)
        expect((c.w * c.h) / 10000).toBeCloseTo(values[c.index] / 100, 6);
      });
    }
    expect(treemap([], 1)).toEqual([]);
  });
});
