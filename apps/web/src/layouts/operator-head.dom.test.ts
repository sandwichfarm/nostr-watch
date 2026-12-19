import { describe, expect, it, vi } from 'vitest'
import { checkNip05, checkOne, installOperatorHead, onClampClick, onRecheckClick } from './operator-head.ts'

const PK = 'f'.repeat(64)
const head = (nip05 = 'alice@example.com', pubkey = PK) =>
  `<p id="op-about" class="prose clamp">long about text</p>
   <button type="button" data-clamp="op-about" aria-expanded="false">more</button>
   <span class="nip05" data-nip05="${nip05}" data-pubkey="${pubkey}" role="status">
     <span class="nip05-ok">✓ example.com</span>
     <span class="nip05-bad">✗ example.com<button type="button" data-nip05-recheck>recheck</button></span>
   </span>`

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

  it('marks a nip-05 ok only when it resolves to the operator, without touching the markup', async () => {
    document.body.innerHTML = head()
    const before = document.querySelector('.nip05')!.innerHTML
    const verify = vi.fn(async () => true)
    await checkNip05(document, verify)
    expect(verify).toHaveBeenCalledWith(PK, 'alice@example.com', { timeoutMs: 8_000 })
    const el = document.querySelector<HTMLElement>('.nip05')!
    expect(el.dataset.checked).toBe('ok')
    expect(el.hasAttribute('aria-busy')).toBe(false)
    // state only: the server-rendered states are untouched
    expect(el.innerHTML).toBe(before)
    // checked once per page
    await checkNip05(document, verify)
    expect(verify).toHaveBeenCalledTimes(1)
  })

  it('is pending while the check runs', async () => {
    document.body.innerHTML = head()
    let finish: (ok: boolean) => void = () => {}
    const verify = vi.fn(() => new Promise<boolean>((r) => (finish = r)))
    const done = checkNip05(document, verify)
    const el = document.querySelector<HTMLElement>('.nip05')!
    expect(el.dataset.checked).toBe('pending')
    expect(el.getAttribute('aria-busy')).toBe('true')
    // a second check while one is in flight is ignored
    expect(await checkOne(el, verify)).toBe(false)
    expect(verify).toHaveBeenCalledTimes(1)
    finish(true)
    await done
    expect(el.dataset.checked).toBe('ok')
  })

  it('fails when the check fails, throws or the pubkey is malformed', async () => {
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
      expect(document.querySelector<HTMLElement>('.nip05')!.dataset.checked).toBe('failed')
    }
  })

  it('skips the leaving page’s inert copy', async () => {
    document.body.innerHTML = `<div class="choreo-ghost">${head()}</div>`
    const verify = vi.fn(async () => true)
    await checkNip05(document, verify)
    expect(verify).not.toHaveBeenCalled()
  })

  it('rechecks a failed claim with a longer timeout on each click', async () => {
    document.body.innerHTML = head()
    const results = [false, false, false, true]
    const verify = vi.fn(async () => results.shift()!)
    await checkNip05(document, verify)
    const el = document.querySelector<HTMLElement>('.nip05')!
    const btn = el.querySelector<HTMLButtonElement>('button')!
    expect(el.dataset.checked).toBe('failed')
    for (let i = 0; i < 3; i++) {
      btn.focus()
      onRecheckClick({ target: btn } as unknown as Event, verify)
      expect(el.dataset.checked).toBe('pending')
      // a second click while it runs does nothing
      onRecheckClick({ target: btn } as unknown as Event, verify)
      await vi.waitFor(() => expect(el.dataset.checked).not.toBe('pending'))
    }
    expect(el.dataset.checked).toBe('ok')
    expect(verify.mock.calls.map((c) => (c as unknown[])[2])).toEqual([
      { timeoutMs: 8_000 },
      { timeoutMs: 15_000 },
      { timeoutMs: 22_000 },
      { timeoutMs: 30_000 },
    ])
  })

  it('ignores recheck clicks elsewhere or on a claim that is not failed', async () => {
    document.body.innerHTML = head()
    const verify = vi.fn(async () => true)
    onRecheckClick({ target: document.body } as unknown as Event, verify)
    const btn = document.querySelector<HTMLButtonElement>('button[data-nip05-recheck]')!
    onRecheckClick({ target: btn } as unknown as Event, verify) // not checked yet
    await checkNip05(document, verify)
    onRecheckClick({ target: btn } as unknown as Event, verify) // ok already
    expect(verify).toHaveBeenCalledTimes(1)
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
