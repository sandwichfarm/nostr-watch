// WCAG AA contrast per skin × scheme (r3). Fails (exit 1) on any violation.
//   node scripts/contrast.mjs [skin…]   (no server: renders the shipped CSS in headless Chromium)
// Checks, on the three surfaces a token can sit on (page bg, a surface block, a block nested in a section):
//   text tokens (fg, muted, primary-text, live-text, warn-text, bad-text) ≥ 4.5:1; the flash text is reported only
//   (it is on screen for 1 s over a row that already carries the value); state colours (online/stale/offline)
//   ≥ 3:1 as non-text graphics; deterministic relay colours: the worst of every hue at both ends of the per-theme
//   range ≥ 4.5:1 (they are relay names, i.e. text).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
// runs in the page: resolve each token to sRGB (canvas), composite translucent surfaces over the page bg
export function measure() {
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const rgba = (c) => {
    cv.clearRect(0, 0, 1, 1)
    cv.fillStyle = '#000'
    cv.fillStyle = c
    cv.fillRect(0, 0, 1, 1)
    const d = cv.getImageData(0, 0, 1, 1).data
    return [d[0], d[1], d[2], d[3] / 255]
  }
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1)
  const lum = ([r, g, b]) =>
    [r, g, b]
      .map((v) => {
        v /= 255
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
      })
      .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0)
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
    return +((x + 0.05) / (y + 0.05)).toFixed(2)
  }
  const cs = getComputedStyle(document.documentElement),
    tok = (k) => cs.getPropertyValue(k).trim()
  const bg = over(rgba(tok('--bg')), [255, 255, 255, 1])
  const probe = document.createElement('div')
  probe.className = 'panel'
  probe.style.cssText = 'position:absolute;visibility:hidden'
  const nest = document.createElement('div')
  nest.className = 'table-wrap'
  probe.append(nest)
  document.body.append(probe)
  const blk = over(rgba(getComputedStyle(probe).backgroundColor), bg),
    nst = over(rgba(getComputedStyle(nest).backgroundColor), blk)
  probe.remove()
  const surfaces = { bg, block: blk, nested: nst }
  const text = [
    '--fg',
    '--muted',
    '--primary-text',
    '--live-text',
    '--warn-text',
    '--bad-text',
    '--flash-text',
  ]
  const graphics = ['--state-online', '--state-stale', '--state-offline', '--primary', '--live', '--border']
  const out = { text: {}, graphics: {}, faint: {}, relay: {} }
  for (const [sn, sv] of Object.entries(surfaces)) {
    for (const t of text) (out.text[t] ||= {})[sn] = ratio(over(rgba(tok(t)), sv), sv)
    for (const t of graphics) (out.graphics[t] ||= {})[sn] = ratio(over(rgba(tok(t)), sv), sv)
    out.faint[sn] = ratio(over(rgba(tok('--faint')), sv), sv)
    // relay colours: every hue at the darkest/lightest end of the per-theme range (core.js relayColor)
    const light = document.documentElement.dataset.scheme === 'light'
    let worst = 99
    for (let hue = 0; hue < 360; hue += 3)
      for (const j of [0, 1]) {
        const c = light
          ? `hsl(${hue} ${48 + j * 6}% ${26 + j * 2}%)`
          : `hsl(${hue} ${55 + j * 15}% ${70 + j * 6}%)`
        worst = Math.min(worst, ratio(over(rgba(c), sv), sv))
      }
    out.relay[sn] = worst
  }
  return out
}

export function verdicts(contrast) {
  const fails = []
  for (const [k, c] of Object.entries(contrast)) {
    for (const [t, by] of Object.entries(c.text))
      if (t !== '--flash-text')
        for (const [s, v] of Object.entries(by)) if (v < 4.5) fails.push(`${k} text ${t} on ${s}: ${v}`)
    for (const t of ['--state-online', '--state-stale', '--state-offline'])
      for (const [s, v] of Object.entries(c.graphics[t]))
        if (v < 3) fails.push(`${k} graphic ${t} on ${s}: ${v}`)
    for (const [s, v] of Object.entries(c.relay))
      if (v < 4.5) fails.push(`${k} relay colour (worst hue) on ${s}: ${v}`)
  }
  return fails
}

const here = dirname(fileURLToPath(import.meta.url))
const web = join(here, '..')
export const ALL = [
  'refined-graphite',
  'graphite',
  'refined',
  'phosphor',
  'instrument',
  'soft',
  'tui',
  'paper',
  'hud',
  'brutal',
]
const css = (p) => readFileSync(join(web, p), 'utf8')

export async function run(list = ALL) {
  const { chromium } = await import('@playwright/test')
  const browser = await chromium.launch()
  const page = await browser.newPage()
  const results = {}
  try {
    for (const skin of list) {
      for (const scheme of ['dark', 'light']) {
        const extra = skin === 'refined-graphite' ? '' : css(`public/skins/${skin}.css`)
        const html = `<!doctype html><html data-skin="${skin}" data-scheme="${scheme}"><head><style>${css('src/styles/tokens.css')}${css('src/styles/base.css')}${css('src/styles/skin.css')}${extra}</style></head><body></body></html>`
        await page.setContent(html)
        results[`${skin}/${scheme}`] = await page.evaluate(measure)
      }
    }
  } finally {
    await browser.close()
  }
  return results
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const asked = process.argv.slice(2).filter((a) => ALL.includes(a))
  const results = await run(asked.length ? asked : ALL)
  const fails = verdicts(results)
  for (const [k, c] of Object.entries(results)) {
    const minText = Math.min(
      ...Object.entries(c.text)
        .filter(([t]) => t !== '--flash-text')
        .flatMap(([, by]) => Object.values(by)),
    )
    const minState = Math.min(
      ...['--state-online', '--state-stale', '--state-offline'].flatMap((t) => Object.values(c.graphics[t])),
    )
    const minRelay = Math.min(...Object.values(c.relay))
    console.log(`${k.padEnd(28)} text ≥ ${minText}  state ≥ ${minState}  relay ≥ ${minRelay}`)
  }
  if (fails.length) console.error(`\n${fails.length} contrast violation(s):\n  ${fails.join('\n  ')}`)
  else console.log(`\nok: ${Object.keys(results).length} skin × scheme combinations pass WCAG AA`)
  process.exit(fails.length ? 1 : 0)
}
