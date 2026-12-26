import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

// The header search over relays, operators and software: typed rows, related relays after the thing itself,
// modifiers with their shorthands, and the keyboard. On a narrow screen the same list opens in the search dialog.

type Data = {
  relays: [string, string | null, number, number, string | null, number, number[]][]
  operators: [string, string, string | null, string | null][]
  software: [string, string][]
}
/** What the build put in /search.json, to expect against: the busiest software family and operator. */
async function facts(request: APIRequestContext) {
  const data = (await (await request.get('/search.json')).json()) as Data
  const count = (col: 2 | 3) => {
    const n = new Map<number, number>()
    for (const r of data.relays) if (r[col] >= 0) n.set(r[col], (n.get(r[col]) ?? 0) + 1)
    const [top] = [...n].sort((a, b) => b[1] - a[1])
    return { index: top![0], relays: top![1] }
  }
  const sw = count(2)
  const op = count(3)
  return {
    data,
    software: { name: data.software[sw.index]![0], slug: data.software[sw.index]![1], ...sw },
    operator: { npub: data.operators[op.index]![1], hex: data.operators[op.index]![0], ...op },
    /** operators with a relay on that software */
    running: new Set(data.relays.filter((r) => r[2] === sw.index && r[3] >= 0).map((r) => r[3])).size,
  }
}

const list = (page: Page) => page.getByRole('listbox', { name: 'search results' })
const rows = (page: Page) => list(page).getByRole('option')
const kinds = (page: Page) =>
  rows(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.kind ?? 'more'))
// the search wires itself at idle with the status bar: retry the key until the list is there
async function open(page: Page) {
  await expect(async () => {
    await page.locator('body').press('ControlOrMeta+k')
    await expect(list(page)).toBeVisible({ timeout: 500 })
  }).toPass({ timeout: 10_000 })
}

test.describe('header search', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('a software name lists the software, then the relays that run it', async ({ page, request }) => {
    const f = await facts(request)
    await page.goto('/about/?motion=off')
    await open(page)
    const input = page.locator('.shell-header .search input')
    await expect(input).toBeFocused()
    await expect(input).toHaveAttribute('role', 'combobox')
    await input.fill(f.software.name)

    const first = rows(page).first()
    await expect(first).toHaveAttribute('data-kind', 'software')
    await expect(first).toContainText(f.software.name)
    await expect(first).toContainText(`${f.software.relays} relays`)
    await expect(first).toHaveAttribute('aria-selected', 'true')
    await expect(list(page).getByRole('group').nth(1)).toHaveAccessibleName(
      new RegExp(`relays running ${f.software.name}`),
    )
    const k = await kinds(page)
    expect(k.slice(0, 3)).toEqual(['software', 'relay', 'relay'])
    // every row says what it is: its section's glyph in front, its kind at the end
    await expect(first.locator('svg.glyph.sec-software')).toBeVisible()
    await expect(first.locator('.sr-kind')).toHaveText('software')
    await expect(rows(page).nth(1).locator('svg.glyph.sec-relays')).toBeVisible()
    await expect(rows(page).nth(1).locator('.sr-kind')).toHaveText('relay')
    await expect(
      list(page).getByRole('option', { name: `all ${f.software.relays} relays running ${f.software.name}` }),
    ).toHaveAttribute('href', `/software/${f.software.slug}/`)
  })

  test('an npub lists the operator, then every relay they operate', async ({ page, request }) => {
    const f = await facts(request)
    await page.goto('/about/?motion=off')
    await open(page)
    for (const key of [f.operator.npub, f.operator.hex]) {
      await page.locator('.shell-header .search input').fill(key)
      await expect(rows(page).first()).toHaveAttribute('href', `/operators/${f.operator.npub}/`)
      expect(await kinds(page)).toEqual(['operator', ...Array(f.operator.relays).fill('relay')])
    }
    await expect(rows(page).first().locator('svg.glyph.sec-operators')).toBeVisible()
  })

  test('operators: and its shorthands list the operators that run a software', async ({ page, request }) => {
    const f = await facts(request)
    await page.goto('/about/?motion=off')
    await open(page)
    const input = page.locator('.shell-header .search input')
    for (const mod of ['operators: ', 'ops:', 'o: ']) {
      await input.fill(`${mod}${f.software.name}`)
      await expect(list(page).getByRole('group').first()).toHaveAccessibleName(
        new RegExp(`operators running ${f.software.name}`),
      )
      const k = await kinds(page)
      expect(new Set(k)).toEqual(new Set(['operator']))
      expect(k.length).toBe(Math.min(f.running, 50))
      await expect(rows(page).first()).toContainText(`on ${f.software.name}`)
    }
  })

  test('arrows move, Enter opens the row, Escape closes', async ({ page, request }) => {
    const f = await facts(request)
    await page.goto('/about/?motion=off')
    await open(page)
    const input = page.locator('.shell-header .search input')
    await input.fill(f.software.name)
    await expect(rows(page).first()).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('ArrowDown')
    await expect(rows(page).nth(1)).toHaveAttribute('aria-selected', 'true')
    await expect(input).toHaveAttribute(
      'aria-activedescendant',
      (await rows(page).nth(1).getAttribute('id'))!,
    )
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowUp') // wraps to the last row
    await expect(rows(page).last()).toHaveAttribute('aria-selected', 'true')
    await expect(rows(page).last()).toBeInViewport()
    await page.keyboard.press('ArrowDown')
    await expect(input).toBeFocused()

    await page.keyboard.press('Escape')
    await expect(list(page)).toBeHidden()
    await expect(input).toHaveValue(f.software.name)
    await page.keyboard.press('ArrowDown')
    await expect(rows(page).first()).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(new RegExp(`/software/${f.software.slug}/$`))
    await expect(list(page)).toBeHidden()
    await expect(input).toHaveValue('')
  })

  test('an empty search offers the modifiers, and writes the one that is picked', async ({ page }) => {
    await page.goto('/about/?motion=off')
    await open(page)
    await expect(rows(page)).toHaveCount(5)
    await expect(rows(page).nth(1)).toContainText('operators:')
    await expect(rows(page).nth(1)).toContainText('o:')
    await rows(page).nth(2).click()
    const input = page.locator('.shell-header .search input')
    await expect(input).toHaveValue('software: ')
    await expect(input).toBeFocused()
    expect(new Set(await kinds(page))).toEqual(new Set(['software']))
  })

  test('a relay is found by its host and opens its page with a click', async ({ page, request }) => {
    const f = await facts(request)
    const url = f.data.relays[0]![0]
    const host = url.replace(/^wss?:\/\//, '').replace(/\/$/, '')
    await page.goto('/about/?motion=off')
    await open(page)
    await page.locator('.shell-header .search input').fill(host)
    const row = rows(page).first()
    await expect(row).toHaveAttribute('data-kind', 'relay')
    await expect(row.locator('.sr-title')).toHaveText(host)
    await row.click()
    await expect(page).toHaveURL((u) => [`/relays/wss/${host}/`, `/relays/ws/${host}/`].includes(u.pathname))
  })

  test('no script: the field still searches the relays table', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    await page.goto('/about/')
    await page.locator('.shell-header .search input').fill('strfry')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/relays\/\?q=strfry$/)
    await ctx.close()
  })
})

test.describe('search dialog (narrow header)', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the search icon and ⌘K open the dialog with the same list', async ({ page, request }) => {
    const f = await facts(request)
    await page.goto('/about/?motion=off')
    const dialog = page.getByRole('dialog', { name: 'search' })
    await expect(async () => {
      await page.locator('.shell-header form.search').click()
      await expect(dialog).toBeVisible({ timeout: 500 })
    }).toPass({ timeout: 10_000 })
    const input = dialog.getByRole('combobox')
    await expect(input).toBeFocused()
    await expect(rows(page)).toHaveCount(5)
    await input.fill(f.operator.npub)
    expect((await kinds(page))[0]).toBe('operator')
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    await page.locator('body').press('ControlOrMeta+k')
    await expect(dialog).toBeVisible()
    await expect(input).toHaveValue('')
    await input.fill(`s: ${f.operator.npub}`)
    await expect(rows(page).first()).toHaveAttribute('data-kind', 'software')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowUp')
    const href = await rows(page).first().getAttribute('href')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(new RegExp(`${href}$`))
    await expect(dialog).toBeHidden()
  })
})
