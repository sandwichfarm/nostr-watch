// The napplets in this folder: every directory with a .napplet/config.yaml,
// the rule `napplet deploy --all` discovers them by.

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const root = join(import.meta.dirname, '..', '..');

/** Absolute paths of the napplets, by name. */
export function napplets(): string[] {
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, '.napplet', 'config.yaml')))
    .map((entry) => join(root, entry.name))
    .sort();
}
