// The header's credits button. The heart shimmers until the modal has been opened once on this browser; the modal
// itself loads on the first press.
const SEEN = 'nw.credits.seen'

function seen(): boolean {
  try {
    return localStorage.getItem(SEEN) === '1'
  } catch {
    return true // no storage: never animate rather than animate forever
  }
}

export function installCredits(doc: Document = document): void {
  const button = doc.querySelector<HTMLElement>('[data-credits-open]')
  if (!button || button.hasAttribute('data-hydrated')) return
  button.dataset.hydrated = ''
  button.toggleAttribute('data-fresh', !seen())
  let loading: Promise<typeof import('./mount.ts')> | undefined
  button.addEventListener('click', () => {
    button.removeAttribute('data-fresh')
    try {
      localStorage.setItem(SEEN, '1')
    } catch {
      /* private mode */
    }
    void (loading ??= import('./mount.ts'))
      .then((m) => m.openCredits(button))
      .catch(() => (loading = undefined))
  })
}
