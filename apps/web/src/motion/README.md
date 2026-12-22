# motion/

## Markup (the reveal API)

- `data-reveal="crumb|title|rule|toolbar|head|row|card|board|chart|number"` sets a block's role.
  `data-reveal-order="n"` overrides its group. In islands, use `use:reveal={{ role, order }}`.
- `data-persist` marks shell chrome (header, nav, status bar). It's never animated; pair it with `transition:persist`.
- Untagged visible blocks are auto-tagged, so nothing pops in (#20).
- `<a data-nav-dir="lateral">` marks a sideways move, for tab sub-navs.
- Import `motion/motion.css` once, globally. It holds the pre-enter rule.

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
  swap as the ghost, and the native view-transition animation is skipped. The stylesheets only the leaving page had
  stay until the ghost is gone, so the ghost never re-flows mid-exit: its `<link>`s are never taken out of `<head>`
  (`pinLinks()` gives the incoming document a twin with the same href, which Astro's head swap takes for "already on
  the page"; a link taken out and put back is fetched and parsed again, a frame or more unstyled), and its
  `<style>`s, which Astro does drop, are put back first in `<head>` (`keepStyles()`; parsed at once). Island mounts and page scripts skip anything inside
  `.choreo-ghost`.
- From the swap until its enter is built, the new `<main>` is held hidden (`nw-pre-enter`; a lateral move holds only
  the sliding body), so it never paints before its turn, also when the exit has already ended (a next page slower
  than the exit). The hold is marked `nw-held`, so the hard load's 800 ms safety timer (prefs/head-script) never
  lifts it when the first soft navigation comes that soon. Reduced motion holds it too: its short fade starts from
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

## Loading graphic (qol #16)

`loader/`: a full-screen, heavily muted backdrop for a navigation whose next page is late. It is the napplets'
loader's sibling (packages/napplets/kit/loader.ts): a scene drawn from the theme and skin tokens, a still frame
under reduced motion, deaf to the pointer, faded out and torn down when done.

- Styles: `hairlines` (fibre routed through relay nodes drawn as the 3×3 mark, with pings riding it), `fluid` (a
  domain-warped flow seen through the pixel grid, one canvas pixel per cell) and `minimal` (the mark alone, its
  cells sweeping). The first two are three.js; `minimal` is plain DOM and the Web Animations API.
- Preferences: `motion.loader` (on), `motion.loaderStyle`, `motion.loaderIntensity` (low/medium/high, all muted)
  and `motion.loaderDelay` (0–1000 ms, default 200).
- **The loader and a shown page never share the screen.** The router arms `createLoaderGate` at the click, but the
  delay alone never opens it: the router must also have called `clear()`, once the leaving page's copy has gone and
  the next page (if it is here) is held. Until the animation library has arrived the old page is in full view, so
  the loader stays shut. Lifting the hold and ending the loader are one step. A navigation's timers, and a page-load
  that comes late, never touch the navigation after it. `tests/e2e/loader-invariant.spec.ts` delays every piece a
  navigation needs and checks this on each frame: add a case there for any new thing a navigation waits on.
- The exit never holds the next page up: if the page arrives before the animation library, it is swapped in
  without an exit.
- After the delay, on a clear screen, a small CSS board mark appears while the chosen scene downloads. WebGL starts
  only if the page is still waiting when the mark has faded in. The swap replaces `<body>`, so the
  router reattaches the same loader and starts its fade when the incoming view can enter. A fast view
  cancels a pending scene. Another navigation drops the previous loader immediately. Teardown stops the
  animation loop, releases the WebGL context and removes the host. Turning motion or transitions off
  skips the loader.
- Lazy: `index.ts` and `config.ts` are tiny and three-free. The scene chunks (`loader-*.js`) and three.js
  (`loader-gl.js`) are fetched only when a loader is actually shown; `scripts/budget.mjs` asserts they are on no
  page's initial graph. A failed WebGL context falls back to `minimal`.

## Live flash (#13)

```ts
const flasher = createFlasher({
  mode: () => document.documentElement.dataset.motion as FlashMode,
  enabled: () => prefs().get('motion.flash') !== 'off',
})
flasher.flash(rowEl, changedCellEls) // same frame, rAF-batched
flasher.isFlashing(rowEl) // hold sort position while true
```

The row gets `animate-flash` and the changed cells `changed` for 1 s (`styles/components.css`). Every `.dt` cell,
`.card`, `.ev` and `.flashable` paints the animated `--flash-bg` above its own background. Reduced motion holds the
same colours still for the same second.

The relay directory applies the initial catch-up in the current sort order without a flash.
Subsequent reports flash changed rows in place. If a changed row was outside the viewport,
it can flash once when the next automatic sort brings it into view. Manual filtering, sorting
and scrolling never trigger a flash.

## Tokens

`EASE`, `TIME` (exitScale 1.8, overlap 0.45, enterAfterExit 0.5) and `PRIM` (role primitives). Only
compositor properties animate (#19).

## Late-mounting islands

Islands that mount after the page's enter timeline was built (they fetch data first)
call `flushSync()` and then `adoptLate(el)` from `motion/router` right after mounting.

- Before the enter has started, it is rebuilt on the live DOM, island included.
- On Relays and Monitors, `awaitIslands` waits up to `TIME.islandWait` (1.5 s) for the table to replace
  the static markup. During a soft navigation the router skips layout of the hidden fallback and builds
  one enter timeline on the interactive view. If the wait expires, the static version appears.
- While it plays, the island's own blocks chain in with the page's concept, in the slot of the
  static content they replaced: the island's blocks start at least as far along as the share of the
  replaced content that was already showing, so what had arrived stays shown and the rest arrives on time.
- With no enter running (or motion off) it's a no-op.

`tests/e2e/page-transitions.spec.ts` checks every page type in and out (scrubbed exits and enters,
no survivors, no pop-in, pop-out or flash, no re-flow of the leaving page, nothing un-shown, chained, not
whole-page), plus island data that arrives mid-enter (a delayed `data.json`).
