// Point a rendered set of relay actions (ui/RelayActions.svelte) at another relay, for markup that a script reuses
// in place (the home page's live feed). relay-marks.ts sees the changed address and marks the new relay's state.
export function retargetActions(actions: HTMLElement, url: string) {
  actions.dataset.relayActions = url
  const add = actions.querySelector<HTMLElement>('[data-add-relay]')
  const favorite = actions.querySelector<HTMLElement>('[data-add-favorites]')
  const lists = actions.querySelector<HTMLElement>('[data-relay-lists]')
  const labeled = actions.classList.contains('labeled')
  if (add) {
    add.dataset.addRelay = url
    add.setAttribute('aria-label', labeled ? `add to list, ${url}` : `add ${url} to a list`)
  }
  // relay-marks.ts relabels these for a signed-in visitor; signed out, they must not name the last relay.
  if (favorite) {
    favorite.dataset.addFavorites = url
    favorite.removeAttribute('data-on')
    favorite.title = 'add to favorites'
    favorite.setAttribute('aria-label', labeled ? `favorite, ${url}` : `add ${url} to favorites`)
  }
  if (lists) {
    lists.dataset.relayLists = url
    lists.hidden = true
    lists.removeAttribute('data-on')
  }
  actions.removeAttribute('data-on')
}
