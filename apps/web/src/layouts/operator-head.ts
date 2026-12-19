// Client behaviour of the operator page's server-rendered head (mockups js/pages/operator.js):
// - `button[data-clamp]` toggles its target's 3-line clamp and says "more" / "less";
// - a claimed nip-05 (ui/Nip05Check.astro, `[data-nip05][data-pubkey]`) is checked live through the hardened
//   remote-fetch broker (security/nip05-verify.ts). The markup holds every state; this only sets `data-checked`
//   (pending → ok | failed), so no node is built from strings. A failed one offers a recheck, and each recheck
//   waits longer for the domain (domain/nip05.ts › nip05Timeout).
// One delegated click listener for the document, so it survives client-router swaps without re-binding.
import { nip05Timeout } from '../domain/nip05.ts'
import { verifyNip05Isolated } from '../security/nip05-verify.ts'

type Verify = (pubkey: string, identifier: string, options?: { timeoutMs?: number }) => Promise<boolean>

let installed = false

export function onClampClick(e: Event): void {
  const btn = (e.target as Element | null)?.closest?.<HTMLButtonElement>('button[data-clamp]')
  if (!btn) return
  const target = document.getElementById(btn.dataset.clamp ?? '')
  if (!target) return
  const open = target.classList.toggle('clamp') === false
  btn.textContent = open ? 'less' : 'more'
  btn.setAttribute('aria-expanded', String(open))
}

const HEX64 = /^[0-9a-f]{64}$/

/** Check one claim: attempt n waits nip05Timeout(n). A check already in flight is left alone. */
export async function checkOne(el: HTMLElement, verify: Verify = verifyNip05Isolated): Promise<boolean> {
  if (el.dataset.checked === 'pending') return false
  const attempt = Number(el.dataset.attempt ?? '0') || 0
  el.dataset.attempt = String(attempt + 1)
  el.dataset.checked = 'pending'
  el.setAttribute('aria-busy', 'true')
  const pubkey = el.dataset.pubkey ?? ''
  const id = el.dataset.nip05 ?? ''
  const ok =
    HEX64.test(pubkey) && id
      ? await verify(pubkey, id, { timeoutMs: nip05Timeout(attempt) }).catch(() => false)
      : false
  el.dataset.checked = ok ? 'ok' : 'failed'
  el.removeAttribute('aria-busy')
  return ok
}

export async function checkNip05(
  root: ParentNode = document,
  verify: Verify = verifyNip05Isolated,
): Promise<void> {
  const claims = [
    ...root.querySelectorAll<HTMLElement>('[data-nip05][data-pubkey]:not([data-checked])'),
  ].filter(
    (el) => !el.closest('.choreo-ghost'), // not a leaving page's inert copy
  )
  await Promise.all(claims.map((el) => checkOne(el, verify)))
}

/** The recheck button of a failed claim: check it again, waiting longer than last time. */
export function onRecheckClick(e: Event, verify: Verify = verifyNip05Isolated): void {
  const btn = (e.target as Element | null)?.closest?.<HTMLButtonElement>('button[data-nip05-recheck]')
  const el = btn?.closest<HTMLElement>('[data-nip05][data-pubkey]')
  if (!btn || !el || el.dataset.checked !== 'failed' || el.closest('.choreo-ghost')) return
  // the button hides while the check runs: if it had focus and the check fails again, give it back
  const refocus = document.activeElement === btn
  void checkOne(el, verify).then((ok) => {
    if (!ok && refocus && (document.activeElement === document.body || !document.activeElement)) btn.focus()
  })
}

export function installOperatorHead(): void {
  void checkNip05()
  if (installed) return
  installed = true
  document.addEventListener('click', (e) => {
    onClampClick(e)
    onRecheckClick(e)
  })
  document.addEventListener('astro:page-load', () => void checkNip05())
}
