# prefs/

One registry (`registry.ts`) drives the store, validation, URL overrides, the head script and the generated
preferences UI.

- `prefs()` returns the page-wide store, shared by the status-bar popovers and `/preferences/`. It has
  `get`, `set`, `all`, `subscribe`, `reset`, `overridden`, `exportJson` and `importJson`. Every value is
  coerced through the registry, so bad storage, URL or import values are ignored.
- URL overrides: `?skin=` and `?font=` persist; `?scheme=`, `?density=`, `?motion=` and `?vt=` last for the
  visit only, and a later explicit `set` ends them.
- `applyPrefsToRoot(prefs())` (call once from the shell island) keeps `<html data-skin|font|scheme|density|motion>`
  and the lazy skin/font CSS in step with changes.
- `HEAD_SCRIPT` is the inline `<head>` script. It's a build-time constant with no user data. It sets the same
  attributes before first paint and preloads a stored non-default skin or font. With full motion it adds
  `html.nw-pre-enter` (removed by the choreography, or after 800 ms unless a soft navigation's hold, marked
  `nw-held`, has taken it over).
  - Layout: inline it as the first script in `<head>`. The structural HTML-sink audit forbids `set:html`, so
    either allow-list exactly this one constant in `Base.astro`, or emit it from a tiny build-time file route.
  - `security/csp.ts` must hash this exact string for `script-src`.
- Source prefs: `sources.enabled`, `sources.order` (always lists every source) and `sources.failover` are the
  shared state for the source popover and the router.
