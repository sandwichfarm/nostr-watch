import { describe, expect, it } from 'vitest';
import { GLOBE_PARAMS } from './defs.ts';
import { defaultsOf, sanitize, schemaOf } from './params.ts';

describe('globe params', () => {
  it('defaults the animation to projectile', () => {
    expect(defaultsOf(GLOBE_PARAMS).animation).toBe('projectile');
  });
  it('offers the animation as a string enum in the NAP-CONFIG schema', () => {
    const animation = (schemaOf(GLOBE_PARAMS).properties as Record<string, { type: string; enum: string[]; default: string }>).animation;
    expect(animation).toMatchObject({ type: 'string', enum: ['projectile', 'fibre'], default: 'projectile' });
  });
  it('keeps a known animation and drops anything else', () => {
    expect(sanitize(GLOBE_PARAMS, { animation: 'fibre' }).animation).toBe('fibre');
    expect(sanitize(GLOBE_PARAMS, { animation: 'teleport' }).animation).toBeUndefined();
    expect(sanitize(GLOBE_PARAMS, { animation: 1 }).animation).toBeUndefined();
  });
});
