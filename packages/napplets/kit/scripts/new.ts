// A new napplet from the template:
//
//   pnpm new <name> --title "Relays" --description "…" [--topic tables …]
//
// The name must be in kit/registry.ts (its archetype and links live there).
// Copies template/ to <name>/ and writes <name>/.napplet/config.yaml.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { parse, stringify } from 'yaml';
import { REGISTRY } from '../registry.ts';
import { root } from './each.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { title: { type: 'string' }, description: { type: 'string' }, topic: { type: 'string', multiple: true } },
});
const [name] = positionals;
const { title, description, topic = [] } = values;
if (!name || !(name in REGISTRY)) throw new Error(`${name} is not in kit/registry.ts: add it there first (archetype, params, links)`);
if (!title || !description) throw new Error('--title and --description are needed: they are the manifest\'s');
const dir = join(root, name);
if (existsSync(dir)) throw new Error(`${name}/ exists`);
const template = join(root, 'template');
mkdirSync(join(dir, '.napplet'), { recursive: true });
mkdirSync(join(dir, 'tests'));
const swap = (text: string) =>
  text.replace('<title>Template</title>', `<title>${title}</title>`).replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${description.replaceAll('"', '&quot;')}" />`).replace("// The template's domains; its name, title and description are in napplet.yaml.", "// The napplet's domains; its name, title and description are in .napplet/config.yaml.");
for (const file of ['index.html', 'main.ts', 'vite.config.ts', 'icon.svg']) writeFileSync(join(dir, file), swap(readFileSync(join(template, file), 'utf8')));
copyFileSync(join(template, 'icon.png'), join(dir, 'icon.png'));
const config = parse(readFileSync(join(template, 'napplet.yaml'), 'utf8'));
config.named = [name];
config.metadata = { ...config.metadata, name, title, description, topics: [...new Set([...config.metadata.topics, ...topic])] };
writeFileSync(join(dir, '.napplet', 'config.yaml'), `# Publishing settings for \`napplet deploy --all\` (README.md, "Publishing").\n${stringify(config)}`);
console.log(`${name}/ made. Next: draw ${name}/icon.svg, \`pnpm icons ${name}\`, write ${name}/main.ts and ${name}/tests/, \`pnpm build ${name}\`.`);
