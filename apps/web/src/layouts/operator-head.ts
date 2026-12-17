// Client behaviour of the operator page's server-rendered head (mockups js/pages/operator.js):
// - `button[data-clamp]` toggles its target's 3-line clamp and says "more" / "less";
// - a claimed nip-05 (`[data-nip05][data-pubkey]`, rendered as a neutral "nip-05" claim, as on the list) is checked
//   live through the hardened remote-fetch broker: a match turns it into the mockup's "✓ checked"; anything else
//   into "unverified" (the list's word for an identity nothing verified).
// One delegated click listener for the document, so it survives client-router swaps without re-binding.
import { verifyNip05Isolated } from '../security/nip05-verify.ts'

type Verify = (pubkey: string, identifier: string) => Promise<boolean>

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

export async function checkNip05(
  root: ParentNode = document,
  verify: Verify = verifyNip05Isolated,
): Promise<void> {
  const badges = [...root.querySelectorAll<HTMLElement>('[data-nip05][data-pubkey]:not([data-checked])')]
  await Promise.all(
    badges.map(async (el) => {
      el.dataset.checked = 'pending'
      const pubkey = el.dataset.pubkey ?? ''
      const id = el.dataset.nip05 ?? ''
      const ok = /^[0-9a-f]{64}$/.test(pubkey) && id ? await verify(pubkey, id).catch(() => false) : false
      el.dataset.checked = ok ? 'ok' : 'failed'
      if (!ok) {
        el.textContent = 'unverified'
        el.title = `${id} did not resolve to this operator's pubkey`
        return
      }
      el.classList.add('ok')
      el.textContent = '✓ checked'
      el.title = `${id} resolves to this operator's pubkey`
    }),
  )
}

export function installOperatorHead(): void {
  void checkNip05()
  if (installed) return
  installed = true
  document.addEventListener('click', onClampClick)
  document.addEventListener('astro:page-load', () => void checkNip05())
}
