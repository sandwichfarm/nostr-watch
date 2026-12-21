import { listAddress } from '../../personal/lists.ts'

export type ListAction = {
  urls: string[]
  skipped: number
  bulk: boolean
  favorites: boolean
  write: boolean
  /** Review the lists one relay is on (the lists marker, or the star of a saved favorite). */
  manage: boolean
}

export const listTriggers = '[data-add-relay], [data-add-selection], [data-add-favorites], [data-relay-lists]'

// The account island can load after the press. Keep a selection on its triggering
// buttons without serialising every selected URL into the DOM on each change.
const selections = new WeakMap<Element, readonly string[]>()
export function bindSelection(button: HTMLButtonElement, urls: readonly string[]) {
  selections.set(button, urls)
  return {
    update: (next: readonly string[]) => {
      selections.set(button, next)
    },
  }
}

export function listAction(button?: HTMLElement | null): ListAction | undefined {
  if (!button?.matches(listTriggers)) return
  const selected = selections.get(button)
  const inputs = selected ?? [
    button.dataset.addRelay ?? button.dataset.addFavorites ?? button.dataset.relayLists,
  ]
  const urls = new Set<string>()
  let skipped = 0
  for (const input of inputs) {
    const url = listAddress(input)
    if (url) urls.add(url)
    else skipped++
  }
  return {
    urls: [...urls],
    skipped,
    bulk: !!selected,
    favorites: button.hasAttribute('data-add-favorites'),
    write: button.hasAttribute('data-add-write'),
    manage:
      !selected &&
      (button.hasAttribute('data-relay-lists') ||
        (button.hasAttribute('data-add-favorites') && button.hasAttribute('data-on'))),
  }
}
