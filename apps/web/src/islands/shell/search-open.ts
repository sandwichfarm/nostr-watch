// Opening the search (⌘K, `/`, the header's search icon): the header's field where it is shown; where the header
// folds it to an icon, the search dialog.
export function openSearch(doc: Document = document): void {
  const input = doc.querySelector<HTMLInputElement>('.shell-header .search input')
  if (input && input.getClientRects().length) return input.focus()
  const dialog = doc.querySelector<HTMLDialogElement>('dialog[data-palette]')
  if (dialog && typeof dialog.showModal === 'function') {
    if (!dialog.open) dialog.showModal()
    dialog.querySelector<HTMLInputElement>('input')?.focus()
  } else doc.location.assign('/relays/')
}
