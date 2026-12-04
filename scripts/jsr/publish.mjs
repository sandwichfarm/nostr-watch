#!/usr/bin/env node
// Publish the packages listed in scripts/jsr/packages.json to JSR.
//
//   node scripts/jsr/publish.mjs --sync      sync jsr.json versions from package.json, then exit
//   node scripts/jsr/publish.mjs --dry-run   sync, then `deno publish --dry-run`
//   node scripts/jsr/publish.mjs             sync, then `deno publish` (CI, via GitHub OIDC)
//
// The Deno workspace config (root deno.json) is generated only for the duration of
// the publish and removed afterwards: a committed root deno.json would turn the repo
// into a Deno workspace and break the standalone Deno apps (apps/relaymon, apps/trawler).
// Versions already on JSR are skipped by `deno publish`, so this is safe to run on every push.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { packages, scopedImports = {} } = JSON.parse(fs.readFileSync(path.join(root, 'scripts/jsr/packages.json'), 'utf8'));
const args = process.argv.slice(2);
const syncOnly = args.includes('--sync');
const passthrough = args.filter((a) => a !== '--sync');

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const writeJson = (p, o) => fs.writeFileSync(p, JSON.stringify(o, null, 2) + '\n');

function jsrConfigPath(dir) {
  const deno = path.join(root, dir, 'deno.json');
  if (fs.existsSync(deno) && readJson(deno).name) return deno;
  const jsr = path.join(root, dir, 'jsr.json');
  if (fs.existsSync(jsr)) return jsr;
  throw new Error(`${dir}: no jsr.json (or deno.json with a name)`);
}

// 1. Sync versions from package.json (changesets only bumps package.json).
const members = [];
for (const dir of packages) {
  const pkg = readJson(path.join(root, dir, 'package.json'));
  const cfgPath = jsrConfigPath(dir);
  const cfg = readJson(cfgPath);
  if (cfg.name !== pkg.name) throw new Error(`${dir}: JSR name ${cfg.name} != npm name ${pkg.name}`);
  if (cfg.version !== pkg.version) {
    console.log(`sync ${cfg.name}: ${cfg.version} -> ${pkg.version}`);
    cfg.version = pkg.version;
    writeJson(cfgPath, cfg);
  }
  members.push({ dir, name: cfg.name, version: cfg.version });
}
if (syncOnly) process.exit(0);

// 2. Generate the temporary workspace config.
//    - Internal deps are mapped to jsr: so they are not resolved through pnpm's
//      node_modules symlinks (which would publish them as npm: dependencies).
//    - Ancestor directories that hold a package.json must be members too, or Deno
//      refuses the nested package (e.g. internal/publisher for its NostrTools adapter).
const workspace = new Set(members.map((m) => `./${m.dir}`));
for (const { dir } of members) {
  let d = path.dirname(dir);
  while (d !== '.' && d !== '') {
    if (fs.existsSync(path.join(root, d, 'package.json'))) workspace.add(`./${d}`);
    d = path.dirname(d);
  }
}
const imports = Object.fromEntries(members.map((m) => [m.name, `jsr:${m.name}@^${m.version}`]));
const scopes = {};
for (const { dir } of members) {
  const scope = {};
  // Deno maps `dependencies`/`devDependencies` to npm: specifiers, but not a peer that is
  // listed in neither; on JSR that falls through to a sloppy relative import ('ajv' -> './ajv').
  const { peerDependencies = {}, dependencies = {}, devDependencies = {} } = readJson(path.join(root, dir, 'package.json'));
  for (const [name, range] of Object.entries(peerDependencies)) {
    if (String(range).startsWith('workspace:') || name in dependencies || name in devDependencies) continue;
    scope[name] = `npm:${name}@${range}`;
  }
  for (const [k, v] of Object.entries(scopedImports[dir] ?? {})) scope[k] = `./${dir}/${v}`;
  if (Object.keys(scope).length) scopes[`./${dir}/`] = scope;
}
const denoJson = path.join(root, 'deno.json');
if (fs.existsSync(denoJson)) throw new Error('refusing to overwrite an existing root deno.json');
writeJson(denoJson, { workspace: [...workspace].sort(), imports, scopes });

// 3. Publish. Packages are published from TypeScript source.
//    --sloppy-imports: sources use extensionless / .js-for-.ts specifiers; Deno rewrites them on publish.
//    --allow-slow-types: public APIs lack explicit types in places (see scripts/jsr/README.md).
//    --no-check: type checking is done by each package's tsc build, not Deno.
const rootPkg = path.join(root, 'package.json');
const rootPkgBefore = fs.readFileSync(rootPkg, 'utf8');
let status = 1;
try {
  const r = spawnSync(
    'deno',
    ['publish', '--allow-dirty', '--no-check', '--sloppy-imports', '--allow-slow-types', ...passthrough],
    { cwd: root, stdio: 'inherit' },
  );
  status = r.status ?? 1;
} finally {
  fs.rmSync(denoJson, { force: true });
  // Deno may migrate pnpm-workspace.yaml into the root package.json; undo only that.
  if (fs.readFileSync(rootPkg, 'utf8') !== rootPkgBefore) fs.writeFileSync(rootPkg, rootPkgBefore);
}
process.exit(status);
