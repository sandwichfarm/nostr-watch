// Renders each napplet's icon.svg (512 × 512) to the icon.png its manifest
// carries (NIP-5D icons are PNG, JPEG or WebP), in headless Chromium.
//
//   pnpm icons            every napplet (and the template)
//   pnpm icons relay      one

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { napplets, root } from './each.ts';

const wanted = process.argv.slice(2);
const dirs = [...napplets(), join(root, 'template')].filter((dir) => wanted.length === 0 || wanted.some((w) => dir.endsWith(`/${w}`)));
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
for (const dir of dirs) {
  const svg = join(dir, 'icon.svg');
  if (!existsSync(svg)) throw new Error(`${dir} has no icon.svg`);
  await page.setContent(`<html><body style="margin:0;background:transparent">${readFileSync(svg, 'utf8')}</body></html>`);
  writeFileSync(join(dir, 'icon.png'), await page.locator('svg').screenshot({ omitBackground: true }));
  console.log(`${dir.slice(root.length + 1)}/icon.png`);
}
await browser.close();
