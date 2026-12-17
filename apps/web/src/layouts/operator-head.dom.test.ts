import { describe, expect, it, vi } from 'vitest'
import { checkNip05, installOperatorHead, onClampClick } from './operator-head.ts'

const PK = 'f'.repeat(64)
const head = (nip05 = 'alice@example.com', pubkey = PK) =>
  `<p id="op-about" class="prose clamp">long about text</p>
   <button type="button" data-clamp="op-about" aria-expanded="false">more</button>
   <span class="badge" data-nip05="${nip05}" data-pubkey="${pubkey}">unverified</span>`

describe('operator head', () => {
  it('toggles the about clamp and says more / less', () => {
    document.body.innerHTML = head()
    const btn = document.querySelector('button')!
    const p = document.getElementById('op-about')!
    onClampClick({ target: btn } as unknown as Event)
    expect(p.classList.contains('clamp')).toBe(false)
    expect(btn.textContent).toBe('less')
    expect(btn.getAttribute('aria-expanded')).toBe('true')
    onClampClick({ target: btn } as unknown as Event)
    expect(p.classList.contains('clamp')).toBe(true)
    expect(btn.textContent).toBe('more')
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    // other clicks and missing targets are ignored
    onClampClick({ target: p } as unknown as Event)
    btn.dataset.clamp = 'nope'
    onClampClick({ target: btn } as unknown as Event)
    expect(btn.textContent).toBe('more')
  })

  it('marks a nip-05 checked only when it resolves to the operator', async () => {
    document.body.innerHTML = head()
    const verify = vi.fn(async () => true)
    await checkNip05(document, verify)
    expect(verify).toHaveBeenCalledWith(PK, 'alice@example.com')
    const badge = document.querySelector<HTMLElement>('.badge')!
    expect(badge.textContent).toBe('✓ checked')
    expect(badge.classList.contains('ok')).toBe(true)
    expect(badge.dataset.checked).toBe('ok')
    // checked once per page
    await checkNip05(document, verify)
    expect(verify).toHaveBeenCalledTimes(1)
  })

  it('leaves it unverified when the check fails, throws or the pubkey is malformed', async () => {
    for (const [html, verify] of [
      [head(), async () => false],
      [
        head(),
        async () => {
          throw new Error('offline')
        },
      ],
      [head('alice@example.com', 'nothex'), async () => true],
    ] as const) {
      document.body.innerHTML = html
      await checkNip05(document, verify)
      const badge = document.querySelector<HTMLElement>('.badge')!
      expect(badge.textContent).toBe('unverified')
      expect(badge.classList.contains('ok')).toBe(false)
      expect(badge.dataset.checked).toBe('failed')
    }
  })

  it('installs one delegated click listener', () => {
    document.body.innerHTML =
      '<p id="op-about" class="clamp">x</p><button data-clamp="op-about">more</button>'
    const add = vi.spyOn(document, 'addEventListener')
    installOperatorHead()
    installOperatorHead()
    expect(add.mock.calls.filter(([t]) => t === 'click')).toHaveLength(1)
    document.querySelector('button')!.click()
    expect(document.querySelector('button')!.textContent).toBe('less')
    add.mockRestore()
  })
})
