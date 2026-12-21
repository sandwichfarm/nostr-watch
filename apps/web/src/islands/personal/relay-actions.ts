// Point a rendered set of relay actions (ui/RelayActions.svelte) at another relay, for markup that a script reuses
// in place (the home page's live feed). relay-marks.ts sees the changed address and marks the new relay's state.
export function retargetActions(actions: HTMLElement, url: string) {
  actions.dataset.relayActions = url
  const add = actions.querySelector<HTMLElement>('[data-add-relay]')
  const favorite = actions.querySelector<HTMLElement>('[data-add-favorites]')
  const lists = actions.querySelector<HTMLElement>('[data-relay-lists]')
  if (add) {
    add.dataset.addRelay = url
    if (!actions.classList.contains('labeled')) add.setAttribute('aria-label', `add ${url} to a list`)
  }
  if (favorite) favorite.dataset.addFavorites = url
  if (lists) lists.dataset.relayLists = url
}
