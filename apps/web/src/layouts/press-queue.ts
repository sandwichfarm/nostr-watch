// A button pressed in an island's static markup before the island has mounted is never a dead click: the host is
// marked (data-queued-click), the island module loads at once (deferIslands' `go`), and the island acts on the mark
// when it mounts (islands/relay/mount.ts starts the audit). Mounted hosts carry data-hydrated and handle their own
// clicks. Kept out of layouts/idle.ts so pages without such buttons don't ship it.
export function queuePresses(selector: string, go: () => void, doc: Document = document): void {
  doc.addEventListener(
    'click',
    (e) => {
      const button = (e.target as Element | null)?.closest?.('button')
      const host = button?.closest<HTMLElement>(selector)
      if (!host || host.hasAttribute('data-hydrated') || host.closest('.choreo-ghost')) return
      host.dataset.queuedClick = button!.dataset.press ?? '1' // which button, where a host has several
      go()
    },
    true,
  )
}
