// Text in the controls meets WCAG AA (4.5:1) on what is painted under it, in the house palettes and in the
// colours nostr.watch gives a napplet in each of its skins.

import { expect, test, type Page } from '@playwright/test';
import { open } from '../napplet.ts';

/** name, background, text, primary (the site sends its text-safe accent) */
const SKINS: [string, string, string, string][] = [
  ['brutal dark', '#000000', '#ffffff', '#b6ff3b'],
  ['brutal light', '#ffffff', '#000000', '#0040e6'],
  ['graphite dark', '#0b0c0e', '#e6e7e9', '#6fdd9c'],
  ['graphite light', '#eef0f2', '#16181b', '#0b6f3c'],
  ['graphite surface dark', '#141518', '#e6e7e9', '#6fdd9c'],
  ['graphite surface light', '#ffffff', '#16181b', '#0b6f3c'],
  ['hud dark', '#050a10', '#d8f1fa', '#5beeff'],
  ['hud light', '#e9f1f5', '#0d2230', '#00658a'],
  ['hud surface dark', '#0b1620', '#d8f1fa', '#5beeff'],
  ['hud surface light', '#f4f9fb', '#0d2230', '#00658a'],
  ['instrument dark', '#0d1115', '#d9e0e6', '#4fea98'],
  ['instrument light', '#eceff2', '#11171c', '#0a6d3a'],
  ['instrument surface dark', '#141a1f', '#d9e0e6', '#4fea98'],
  ['instrument surface light', '#f2f4f6', '#11171c', '#0a6d3a'],
  ['paper dark', '#171511', '#ece6d8', '#f39a72'],
  ['paper light', '#f5f1e8', '#1d1b17', '#a8370a'],
  ['refined-graphite light', '#f7f7f8', '#16181b', '#0b6f3c'],
  ['refined-graphite light', '#eceef1', '#16181b', '#0b6f3c'],
  ['refined dark', '#080a0a', '#e2e8e4', '#66e39d'],
  ['refined light', '#f3f5f4', '#14201a', '#0a703b'],
  ['refined surface dark', '#0f1312', '#e2e8e4', '#66e39d'],
  ['refined surface light', '#ffffff', '#14201a', '#0a703b'],
  ['soft dark', '#0c0f14', '#e8ecf1', '#72eeac'],
  ['soft light', '#eef1f5', '#141a22', '#0a7640'],
  ['soft surface dark', '#151a21', '#e8ecf1', '#72eeac'],
  ['soft surface light', '#ffffff', '#141a22', '#0a7640'],
  ['tui dark', '#0a0b0b', '#d6d9d6', '#8fe6ad'],
  ['tui light', '#f4f4f0', '#1a1c1a', '#0a6c37'],
];
const AA = 4.5;

/** Contrast of every match of each selector: its text colour on the backgrounds under it, as the browser paints them. */
async function ratios(page: Page, selectors: string[]): Promise<{ what: string; ratio: number }[]> {
  return page.frameLocator('iframe[data-testid="napplet"]').locator('body').evaluate((_, selectors) => {
    const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;
    const luminance = (layers: string[]) => {
      for (const layer of layers) {
        context.fillStyle = layer;
        context.fillRect(0, 0, 1, 1);
      }
      const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map((c) => c / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    return selectors.flatMap((what) =>
      [...document.querySelectorAll(what)].map((el) => {
        const under: string[] = [];
        for (let at: Element | null = el; at; at = at.parentElement) under.unshift(getComputedStyle(at).backgroundColor);
        const [light, dark] = [luminance(under), luminance([...under, getComputedStyle(el).color])].sort((a, b) => b - a);
        return { what, ratio: (light! + 0.05) / (dark! + 0.05) };
      }),
    );
  }, selectors);
}

const CONTROLS: Record<string, string[]> = {
  'monitor-globe': [".seg button[aria-pressed='true']", ".seg button[aria-pressed='false']", '.btn.pri'],
  'monitor-list': [".seg button[aria-pressed='true']", ".seg button[aria-pressed='false']", ".dt th[aria-sort='ascending'], .dt th[aria-sort='descending']", '.dt th'],
};

for (const [name, selectors] of Object.entries(CONTROLS)) {
  test(`${name}: the text of its controls has AA contrast in every palette`, async ({ page }) => {
    const low: string[] = [];
    const measure = async (palette: string) => {
      const found = await ratios(page, selectors);
      for (const what of selectors) expect(found.some((f) => f.what === what), `${what} is there`).toBe(true);
      for (const { what, ratio } of found) if (ratio < AA) low.push(`${palette}: ${what} ${ratio.toFixed(2)}`);
    };
    for (const scheme of ['dark', 'light'] as const) {
      const n = await open(page, name, { scheme, size: [900, 600] });
      await n.frame.locator(selectors.at(-1)!).first().waitFor();
      await measure(`house ${scheme}`);
    }
    const root = page.frameLocator('iframe[data-testid="napplet"]').locator('html');
    for (const [skin, background, text, primary] of SKINS) {
      await page.evaluate((colors) => window.harness!.setTheme(colors), { background, text, primary });
      await expect.poll(() => root.evaluate((el) => ['--bg', '--fg', '--primary'].map((token) => el.style.getPropertyValue(token)))).toEqual([background, text, primary]);
      await measure(skin);
    }
    expect(low).toEqual([]);
  });
}
