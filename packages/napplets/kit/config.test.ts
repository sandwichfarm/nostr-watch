import { expect, test } from 'vitest';
import { defaultsOf, pick } from './config.ts';

const schema = {
  type: 'object' as const,
  additionalProperties: false as const,
  properties: {
    layer: { type: 'string', enum: ['monitor', 'relays'], default: 'monitor' },
    toolbar: { type: 'boolean', default: true },
  },
};

test('defaults come from the schema', () => {
  expect(defaultsOf(schema)).toEqual({ layer: 'monitor', toolbar: true });
});

test('only declared values of the declared type pass', () => {
  expect(pick(schema, { layer: 'relays', toolbar: false, extra: 1 })).toEqual({ layer: 'relays', toolbar: false });
  expect(pick(schema, { layer: 'planets', toolbar: 'no' })).toEqual({ layer: 'monitor', toolbar: true });
  expect(pick(schema, null)).toEqual({ layer: 'monitor', toolbar: true });
});
