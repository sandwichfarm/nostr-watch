import { describe, expect, it } from 'vitest';
import type { Relay } from '../../kit/nip66.ts';
import { adoption, nipLabel, normalizeNip, onNetwork } from '../src/adoption.ts';

const relay = (url: string, network: string, nips: string[]) => ({ url, network, latest: { nips } }) as unknown as Relay;

describe('adoption', () => {
  const relays = [relay('a', 'clearnet', ['1', '11', '42']), relay('b', 'clearnet', ['01', '11']), relay('c', 'tor', ['1']), relay('d', 'clearnet', [])];

  it('counts each relay once per NIP and shares over every relay on the network', () => {
    const rows = adoption(onNetwork(relays, 'clearnet'));
    expect(rows).toEqual([
      { nip: '1', count: 2, share: 2 / 3 },
      { nip: '11', count: 2, share: 2 / 3 },
      { nip: '42', count: 1, share: 1 / 3 },
    ]);
  });

  it('takes every network when none is picked', () => {
    expect(adoption(onNetwork(relays, ''))[0]).toEqual({ nip: '1', count: 3, share: 3 / 4 });
  });

  it('is empty without relays', () => {
    expect(adoption([])).toEqual([]);
  });

  it('labels NIPs the way the NIPs repo does', () => {
    expect(nipLabel(normalizeNip('01'))).toBe('NIP-01');
    expect(nipLabel('65')).toBe('NIP-65');
    expect(nipLabel(normalizeNip('7d'))).toBe('NIP-7D');
  });
});
