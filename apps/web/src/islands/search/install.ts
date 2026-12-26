// The site search, wired to the two inputs the shell already has: the header's and the search dialog's. Loaded the
// first time one of them is used (shell/statusbar.ts), so no page pays for it up front.
import { mount } from 'svelte'
import { toSearchData } from '../../search/data.ts'
import { createSearch, type Search } from '../../search/engine.ts'
import SearchResults from './SearchResults.svelte'

let engine: Promise<Search> | undefined

/** The search over /search.json, fetched and indexed once. A failed fetch is tried again on the next use. */
export function loadSearch(load: typeof fetch = fetch): Promise<Search> {
  return (engine ??= load('/search.json')
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`search ${res.status}`))))
    .then((body: unknown) => {
      const data = toSearchData(body)
      if (!data) throw new Error('search: unusable data')
      return createSearch(data)
    })
    .catch((e: unknown) => {
      engine = undefined
      throw e
    }))
}

/** Test hook. */
export function resetSearch(): void {
  engine = undefined
}

/** Mounts the results under every search input that has a `[data-search-results]` host in its form, once. */
export function installSearch(doc: Document = document, load: typeof fetch = fetch): number {
  let n = 0
  for (const host of doc.querySelectorAll<HTMLElement>('[data-search-results]')) {
    const input = host.closest('form')?.querySelector<HTMLInputElement>('input[type="search"]')
    if (!input || host.dataset.wired) continue
    host.dataset.wired = 'true'
    const dialog = host.closest('dialog')
    mount(SearchResults, {
      target: host,
      props: {
        input,
        load: () => loadSearch(load),
        modal: !!dialog,
        onclose: () => dialog?.open && dialog.close(),
      },
    })
    // the dialog's backdrop closes it, and it opens empty each time
    dialog?.addEventListener('click', (e) => e.target === dialog && dialog.close())
    dialog?.addEventListener('close', () => {
      input.value = ''
      input.dispatchEvent(new Event('input'))
    })
    n++
  }
  return n
}
