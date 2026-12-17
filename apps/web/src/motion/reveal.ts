// Svelte action for the declarative reveal API: `<div use:reveal={{ role: 'card', order: 5 }}>`.
// Plain attributes work too (`data-reveal="card"`, `data-reveal-order="5"`, `data-persist`) and are what
// .astro components should use, since actions only run in islands.
import type { Role } from './tokens'

export type RevealOpts = { role: Role; order?: number } | Role

export function reveal(node: HTMLElement, opts: RevealOpts) {
  const set = (o: RevealOpts) => {
    const { role, order } = typeof o === 'string' ? { role: o, order: undefined } : o
    node.dataset.reveal = role
    if (order == null) delete node.dataset.revealOrder
    else node.dataset.revealOrder = String(order)
  }
  set(opts)
  return {
    update: set,
    destroy() {
      delete node.dataset.reveal
      delete node.dataset.revealOrder
    },
  }
}
