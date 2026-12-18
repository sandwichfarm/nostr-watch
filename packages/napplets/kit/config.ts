// Per-napplet settings (NAP-CONFIG, draft, napplet/naps PR #14 @ bed9cb5).
//
// The napplet registers a schema; the shell is the only writer and delivers
// validated, defaulted values. A shell may give no `config` domain at all, or
// answer slowly: then the schema's own defaults apply, so the napplet looks
// and behaves exactly as it did before it had settings.

import { config } from '@napplet/sdk';
import { has } from './domains.ts';

type Schema = { type: 'object'; additionalProperties: false; properties: Record<string, { default: unknown } & Record<string, unknown>> };

/** The schema's defaults. */
export function defaultsOf<T extends Record<string, unknown>>(schema: Schema): T {
  return Object.fromEntries(Object.entries(schema.properties).map(([key, p]) => [key, p.default])) as T;
}

/** Values of the declared type only; anything else falls back to the default. */
export function pick<T extends Record<string, unknown>>(schema: Schema, values: unknown): T {
  const out = defaultsOf<T>(schema) as Record<string, unknown>;
  if (!values || typeof values !== 'object') return out as T;
  for (const [key, p] of Object.entries(schema.properties)) {
    const v = (values as Record<string, unknown>)[key];
    const allowed = Array.isArray(p.enum) ? p.enum.includes(v) : typeof v === typeof p.default;
    if (v !== undefined && allowed) out[key] = v;
  }
  return out as T;
}

/** Register the schema and read the values once; defaults when there is no config domain or no answer in time. */
export async function readConfig<T extends Record<string, unknown>>(schema: Schema, timeoutMs = 1500): Promise<T> {
  if (!has('config')) return defaultsOf<T>(schema);
  const late = new Promise<undefined>((resolve) => setTimeout(resolve, timeoutMs, undefined));
  try {
    await Promise.race([config.registerSchema({ $schema: 'http://json-schema.org/draft-07/schema#', ...schema }), late]);
    return pick<T>(schema, await Promise.race([config.get(), late]));
  } catch {
    return defaultsOf<T>(schema);
  }
}
