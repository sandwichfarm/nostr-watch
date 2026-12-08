// NIP-5D / NAP conformance of every built napplet (and the template), by the
// maintained runner (@napplet/conformance-cli) in headless Chromium.
//
// The runner checks the manifest only when it is given a signed one, so each
// napplet's manifest template (dist/.nip5a-manifest.json, written by the
// build) is signed here with a throwaway key: the runner then verifies the
// signature, the artifact's hash, and the R/O domains, besides boot, wire,
// degradation and lifecycle. Any check that fails fails the run.
//
//   pnpm build && pnpm conformance

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure';
import { napplets, root } from '../kit/scripts/each.ts';

const key = generateSecretKey();
const scratch = mkdtempSync(join(tmpdir(), 'napplet-conformance-'));
const failed: string[] = [];

try {
  for (const dir of [...napplets(), join(root, 'template')].filter((d) => existsSync(join(d, 'dist', '.nip5a-manifest.json')))) {
    const name = dir.slice(root.length + 1);
    const template = JSON.parse(readFileSync(join(dir, 'dist', '.nip5a-manifest.json'), 'utf8'));
    const event = finalizeEvent({ kind: template.kind, created_at: template.created_at, tags: template.tags, content: template.content }, key);
    const manifest = join(scratch, `${name}.json`);
    writeFileSync(manifest, JSON.stringify(event));
    const report = join(scratch, `${name}.report.json`);
    try {
      execFileSync('pnpm', ['exec', 'napplet-conformance', join(dir, 'dist'), '--manifest', manifest, '--reporter', 'json', '--out', report], { cwd: root, stdio: 'ignore' });
    } catch {
      // the report says why
    }
    const result = JSON.parse(readFileSync(report, 'utf8'));
    const checks: { id: string; status: string; detail?: string }[] = result.checks;
    for (const check of checks) console.log(`${name}  [${check.status.toUpperCase()}] ${check.id}${check.detail ? ` — ${check.detail}` : ''}`);
    // advisory warnings count too: "fully conformant" means every check that ran passed
    if (!result.ok || checks.some((check) => check.status !== 'pass' && check.status !== 'skip')) failed.push(name);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

if (failed.length > 0) {
  console.error(`not conformant: ${failed.join(', ')}`);
  process.exit(1);
}
console.log('every napplet is conformant');
