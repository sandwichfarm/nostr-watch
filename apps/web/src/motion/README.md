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
- The exit plays on an inert copy of the old `<main>` (`snapshot()`): it takes the live page's place at once, so the
  live islands can unmount on `before-swap` without tearing content out of the leaving page. The copy survives the
  swap as the ghost, and the native view-transition animation is skipped. The stylesheets only the leaving page
  had (Astro's head swap drops them) are put back first in `<head>` until the ghost is gone (`keepStyles()`), so the
  ghost never re-flows mid-exit. Island mounts and page scripts skip anything inside `.choreo-ghost`.
- From the swap until its enter is built, the new `<main>` is held hidden (`nw-pre-enter`; a lateral move holds only
  the sliding body), so it never paints before its turn. Reduced motion holds it too: its short fade starts from
  hidden, never from a painted page.
- The enter starts at 50% of the exit (in real seconds: a reversed timeline reports a negative time scale), so the
  two overlap.
- A block that contains other blocks (a table frame and its rows) joins the group of its earliest child, so it never
  holds them hidden and reveals them as one.
- Focus moves to the new `<h1>`.
- Reduced motion is a 140 ms fade; off is instant.
- Keep `<ClientRouter />` with `transition:animate="none"` on `<main>`.

## Speed (qol #15)

`speed.ts`: the preference `motion.speed` (fastest 0.5×, faster 0.75×, normal 1×, slower 1.5×, slowest 2×, or
custom: `motion.speedMs`, one block's arrival in ms, 500 = 1×, bounded 1–1500) is one duration multiplier.
`installChoreoRouter({ speed })` reads it at each navigation, so a change applies without a reload.

- Every timeline the router builds (enter, exit, lateral, a late island's sub-timeline through its parent) gets
  the inverse as its GSAP time scale, so durations, staggers and overlaps scale together. A mirrored exit plays
  at `TIME.exitScale × rate`; `exitSeconds` stays in real seconds.
- The ghost's and the hold's hard caps (`TIME.ghostMax`) stretch with a slower setting, never shrink.
- Not scaled: the reduced-motion fade, the interrupt fade and the live row flash (1 s, its own setting).
  Reduced motion and "none" win.
- The 1500 ms cap (not 3000): see the comment on `SPEED_MS`.

## Live flash (#13)

```ts
const flasher = createFlasher({
  mode: () => document.documentElement.dataset.motion as FlashMode,
  enabled: () => prefs().get('motion.flash') !== 'off',
})
flasher.flash(rowEl, changedCellEls) // same frame, rAF-batched
flasher.isFlashing(rowEl) // hold sort position while true
```

`changedKeys(prev, next, keys)` applies the old trigger rule (flash only on a real change).

## Tokens

`EASE`, `TIME` (exitScale 1.8, overlap 0.45, enterAfterExit 0.5) and `PRIM` (role primitives). Only
compositor properties animate (#19).

## Late-mounting islands

Islands that mount after the page's enter timeline was built (they fetch data first)
call `flushSync()` and then `adoptLate(el)` from `motion/router` right after mounting.

- Before the enter has started, it is rebuilt on the live DOM, island included.
- While it plays, the island's own blocks chain in with the page's concept, in the slot of the
  static content they replaced: the island's blocks start at least as far along as the share of the
  replaced content that was already showing, so what had arrived stays shown and the rest arrives on time.
- With no enter running (or motion off) it's a no-op.

`tests/e2e/page-transitions.spec.ts` checks every page type in and out (scrubbed exits and enters,
no survivors, no pop-in, pop-out or flash, no re-flow of the leaving page, nothing un-shown, chained, not
whole-page), plus island data that arrives mid-enter (a delayed `data.json`).
