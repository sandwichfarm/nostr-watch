// Builds the napplets in link order (kit/registry.ts): a napplet after every
// napplet it links to, layer by layer. A cycle in the registry stops the
// build: navigation is unidirectional.
//
//   pnpm build                 every napplet present, in order
//   pnpm build relay monitor   just these (still in order)
//   pnpm order                 print the order and layers, build nothing

import { execFileSync } from 'node:child_process';
import { basename, join } from 'node:path';
import { buildOrder, REGISTRY } from '../registry.ts';
import { napplets, root } from './each.ts';

const args = process.argv.slice(2);
const order = buildOrder();
const present = new Set(napplets().map((dir) => basename(dir)));
for (const name of present) if (!(name in REGISTRY)) throw new Error(`${name}/ is a napplet but not in kit/registry.ts`);

if (args.includes('--order')) {
  for (const { name, layer } of order) console.log(`${layer}  ${name}${present.has(name) ? '' : '  (not here yet)'}  → ${REGISTRY[name as keyof typeof REGISTRY].links.join(', ') || '—'}`);
  process.exit(0);
}

const wanted = args.filter((a) => !a.startsWith('-'));
const list = order.filter(({ name }) => present.has(name) && (wanted.length === 0 || wanted.includes(name)));
for (const { name, layer } of list) {
  console.log(`\n[layer ${layer}] building ${name}`);
  execFileSync('pnpm', ['exec', 'vite', 'build', '--config', join(root, name, 'vite.config.ts')], { cwd: root, stdio: 'inherit' });
}
if (wanted.length === 0 || wanted.includes('template')) {
  console.log('\nbuilding template');
  execFileSync('pnpm', ['exec', 'vite', 'build', '--config', join(root, 'template', 'vite.config.ts')], { cwd: root, stdio: 'inherit' });
}
