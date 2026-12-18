import { describe, expect, it } from 'vitest'
import { fireEvent, render } from '@testing-library/svelte'
import { tick } from 'svelte'
import RichSelect, { type RichOption } from './RichSelect.svelte'

const nips: RichOption[] = Array.from({ length: 60 }, (_, i) => ({ value: String(i + 1), count: 100 - i }))
const nipTyped = (t: string) => (/^\d{1,3}$/.test(t.trim()) ? String(Number(t.trim())) : null)

/** a controlled RichSelect: every change is fed back as the new value */
function mount(props: Record<string, unknown>) {
  const changes: unknown[] = []
  const ui = render(RichSelect, {
    ...props,
    onchange: (v: string | string[]) => {
      changes.push(v)
      void ui.rerender({ ...props, value: v })
    },
  } as never)
  return { ui, changes, last: () => changes.at(-1) }
}
const values = (lb: HTMLElement, sel?: boolean) =>
  [...lb.querySelectorAll<HTMLElement>('[role="option"]')]
    .filter((o) => sel === undefined || o.getAttribute('aria-selected') === String(sel))
    .map((o) => o.dataset.value)

describe('RichSelect inline (filter values, qol item 19)', () => {
  it('offers every value: the first ones by default, "show all" for the rest, with counts', async () => {
    const { ui } = mount({ mode: 'inline', label: 'nips values', options: nips, value: [], limit: 24 })
    const lb = ui.getByRole('listbox', { name: 'nips values' })
    expect(lb.getAttribute('aria-multiselectable')).toBe('true')
    expect(values(lb)).toHaveLength(24)
    expect(lb.querySelector('[data-value="1"]')!.textContent).toContain('100')
    await fireEvent.click(ui.getByRole('button', { name: 'show all (60)' }))
    expect(values(lb)).toHaveLength(60)
    expect(values(lb)).toContain('50')
  })

  it('narrows the list as you type: exact, then prefix, then anywhere', async () => {
    const { ui } = mount({ mode: 'inline', label: 'nips values', options: nips, value: [] })
    await fireEvent.input(ui.getByRole('combobox', { name: 'filter nips values' }), {
      target: { value: '5' },
    })
    const lb = ui.getByRole('listbox')
    // exact first, then prefix matches, then the rest, shorter first
    expect(values(lb)).toEqual([
      '5',
      '50',
      '51',
      '52',
      '53',
      '54',
      '55',
      '56',
      '57',
      '58',
      '59',
      '15',
      '25',
      '35',
      '45',
    ])
  })

  it('regression: typed values (50, 59) stay visible as selected, removable chips', async () => {
    const few = nips.slice(0, 24) // 50 and 59 are not among the offered chips
    const { ui, last } = mount({
      mode: 'inline',
      label: 'nips values',
      options: few,
      value: [],
      custom: nipTyped,
    })
    const q = ui.getByRole('combobox', { name: 'filter nips values' }) as HTMLInputElement
    await fireEvent.input(q, { target: { value: '50' } })
    await fireEvent.keyDown(q, { key: 'Enter' })
    await fireEvent.input(q, { target: { value: '59' } })
    await fireEvent.keyDown(q, { key: 'Enter' })
    await tick()
    expect(last()).toEqual(['50', '59'])
    expect(q.value).toBe('')
    const lb = ui.getByRole('listbox')
    // pinned first, selected
    expect(values(lb).slice(0, 2)).toEqual(['50', '59'])
    expect(values(lb, true)).toEqual(['50', '59'])
    // remove one by clicking its chip, the other with Backspace on the empty input
    await fireEvent.click(lb.querySelector('[data-value="50"]')!)
    await tick()
    expect(last()).toEqual(['59'])
    expect(values(lb, true)).toEqual(['59'])
    await fireEvent.keyDown(q, { key: 'Backspace' })
    await tick()
    expect(last()).toEqual([])
  })

  it('takes several typed values at once and refuses junk', async () => {
    const { ui, last } = mount({
      mode: 'inline',
      label: 'v',
      options: nips.slice(0, 5),
      value: [],
      custom: nipTyped,
    })
    const q = ui.getByRole('combobox')
    await fireEvent.input(q, { target: { value: '7, 96 x' } })
    await fireEvent.keyDown(q, { key: 'Enter' })
    expect(last()).toEqual(['7', '96'])
  })

  it('keyboard: arrows move the highlight (aria-activedescendant), Enter toggles', async () => {
    const { ui, last } = mount({ mode: 'inline', label: 'v', options: nips.slice(0, 5), value: [] })
    const q = ui.getByRole('combobox')
    await fireEvent.keyDown(q, { key: 'ArrowDown' })
    await fireEvent.keyDown(q, { key: 'ArrowDown' })
    const id = q.getAttribute('aria-activedescendant')!
    expect(document.getElementById(id)!.dataset.value).toBe('2')
    await fireEvent.keyDown(q, { key: 'Enter' })
    expect(last()).toEqual(['2'])
    await fireEvent.keyDown(q, { key: 'End' })
    expect(document.getElementById(q.getAttribute('aria-activedescendant')!)!.dataset.value).toBe('5')
  })
})

describe('RichSelect popup (sets, fields; qol item 13)', () => {
  const opts: RichOption[] = [
    { value: 'default', group: 'built-in', desc: 'relay, state, open ms' },
    { value: 'latency', group: 'built-in', desc: 'open, read' },
    { value: 'mine', group: 'yours', desc: 'relay, cc' },
  ]
  it('opens, filters, picks with the keyboard, and runs actions', async () => {
    let ran = 0
    const { ui, last } = mount({
      label: 'column set',
      options: opts,
      value: '',
      placeholder: 'choose a set…',
      actions: [{ id: 'new', label: 'create preset → from current view', run: () => ran++ }],
    })
    const trigger = ui.getByRole('combobox', { name: 'column set' })
    expect(trigger.textContent).toContain('choose a set…')
    await fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    await tick()
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const lb = ui.getByRole('listbox', { name: 'column set' })
    expect(ui.getByRole('group', { name: 'yours' })).toBeTruthy()
    expect(lb.textContent).toContain('relay, state, open ms')
    const q = ui.getByRole('combobox', { name: 'filter column set' })
    await fireEvent.input(q, { target: { value: 'lat' } })
    expect(values(lb)).toEqual(['latency'])
    await fireEvent.keyDown(q, { key: 'Enter' })
    expect(last()).toBe('latency')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    // reopen; Esc closes without a change
    await fireEvent.click(trigger)
    await tick()
    await fireEvent.keyDown(ui.getByRole('combobox', { name: 'filter column set' }), { key: 'Escape' })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    // actions sit after the options: End reaches them, Enter runs
    await fireEvent.click(trigger)
    await tick()
    const q2 = ui.getByRole('combobox', { name: 'filter column set' })
    await fireEvent.keyDown(q2, { key: 'End' })
    await fireEvent.keyDown(q2, { key: 'Enter' })
    expect(ran).toBe(1)
  })
})
