# motion/

## Markup (the reveal API)
- `data-reveal="crumb|title|rule|toolbar|head|row|card|board|chart|number"` sets a block's role.
  `data-reveal-order="n"` overrides its group. In islands, use `use:reveal={{ role, order }}`.
- `data-persist` marks shell chrome (header, nav, status bar). It's never animated; pair it with `transition:persist`.
- Untagged visible blocks are auto-tagged, so nothing pops in (#20).
- `<a data-nav-dir="lateral">` marks a sideways move, for tab sub-navs.
- Import `motion/motion.css` once, globally. It holds the flash keyframes and the pre-enter rule.

## Page transitions (ClientRouter)
In the persistent shell island (once):
```ts
const r = installChoreoRouter({
  mode: () => document.documentElement.dataset.motion as Mode,
  concept: () => prefs().get('motion.transitions') as Concept,
  loadG: () => loadGsap(),
})
if (import.meta.env.DEV || new URLSearchParams(location.search).has('e2e'))
  (window as any).__nwChoreo = { current: r.current, audit: (root: Element) => audit(root, r.current()!) }
```
How it works:
- The exit starts while the next page is fetched (`before-preparation` loader).
- The old `<main>` survives the swap as an inert ghost (`before-swap`), and the native view-transition animation is skipped.
- The enter starts at 50% of the exit, so the two overlap.
- Focus moves to the new `<h1>`.
- Reduced motion is a 140 ms fade; off is instant.
- Keep `<ClientRouter />` with `transition:animate="none"` on `<main>`.

## Live flash (#13)
```ts
const flasher = createFlasher({ mode: () => document.documentElement.dataset.motion as FlashMode, enabled: () => prefs().get('motion.flash') !== 'off' })
flasher.flash(rowEl, changedCellEls) // same frame, rAF-batched
flasher.isFlashing(rowEl)            // hold sort position while true
```
`changedKeys(prev, next, keys)` applies the old trigger rule (flash only on a real change).

## Tokens
`EASE`, `TIME` (exitScale 1.8, overlap 0.45, enterAfterExit 0.5) and `PRIM` (role primitives). Only
compositor properties animate (#19).

## Late-mounting islands

Islands that mount after the page's enter timeline was built (they fetch data first)
call `adoptLate(el)` from `motion/router` right after mounting. If an enter is still
running, the island root joins it with a short fade-up at the current playhead, so it
never pops in outside the choreography. With no enter running (or motion off) it's a no-op.
