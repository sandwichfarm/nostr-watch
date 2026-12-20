---
title: Test a relay against the NIPs it claims (auditor)
description: Run behaviour tests against a relay for each NIP it supports with @nostrwatch/auditor, and which build works where today.
---

# Test a relay against the NIPs it claims

A relay's info document lists the NIPs it says it supports. `auditor` tests whether it behaves that way. Give it a relay URL and a set of test suites, and it returns a pass or fail for each suite, with the individual tests inside.

```ts
import { Auditor } from '@nostrwatch/auditor'

const auditor = new Auditor({ nips: new Set(['Nip01', 'Nip11']) })
const result = await auditor.test('wss://nos.lol')

console.log(result.relay, result.pass, result.passrate)
for (const [name, suite] of Object.entries(result.suites)) {
  console.log(name, suite.pass, suite.reason)
}
```

```text
wss://nos.lol true 1
Nip01 true
Nip11 false Skipped: schema is invalid: data/properties/retention/items must be object,boolean, …
```

`Nip01` passed every test, including that a filter by author returns only that author's events. `Nip11` was skipped, because the schema it validates against failed to compile, and skipped suites don't count towards `pass` or `passrate`.

## Which build works

| Where | Use | Result |
| --- | --- | --- |
| Browser or bundler | npm `@nostrwatch/auditor@0.0.1` | Works. Bundlers pick the browser build. |
| Node | npm 0.0.1 | Crashes on import with `Dynamic require of "tty" is not supported`. |
| Deno | JSR `@nostrwatch/auditor@0.1.0` | Loads, but every suite is skipped with `Module not found …/src/nips/src/nips/Nip01/index.ts`. |
| Anywhere | The repository, `libraries/auditor` | Version 0.1.0. It has a `pnpm build` script. That build wasn't tested for this page. |

The example above was bundled with esbuild for the browser and run in headless Chromium, with the result shown. It also runs in Node if you import the browser build by its file path, `node_modules/@nostrwatch/auditor/dist/web/index.js`. The package doesn't export that path, so use it only for testing.

```bash
npm install @nostrwatch/auditor@0.0.1
```

## Suites

Suite names are `Nip` plus a two-digit number. npm 0.0.1 ships suites for NIP-01, 02, 11, 22, 42, 50, 65 and 77. The repository has suites for NIP-01, 02, 09, 11, 13, 22, 40, 42, 45, 50, 70 and 77, and no NIP-65 suite.

| Method | Does |
| --- | --- |
| `new Auditor({ nips, options })` | `nips` is a `Set` of suite names. `options` holds per-suite options keyed by suite name. |
| `detectSupportedNips(url)` | Fetches the relay's info document and adds a suite for each NIP it claims. Call it before `test`. |
| `test(url)`, `run(url)` | Runs the suites. Resolves to the result. |
| `addSuite(name)`, `removeSuite(name)` | Changes the set. Unknown names are ignored. |
| `abort()` | Stops a run in progress. |

## The result

| Field | Meaning |
| --- | --- |
| `relay` | The URL tested |
| `pass` | `true` if every suite that ran passed |
| `passrate` | Share of suites that ran and passed, from 0 to 1 |
| `suites` | One entry per suite: `pass`, `reason`, `skipped`, and `tests`, each with its `passed` and failed expectations |

To see audit results for a relay without running anything, open its **audit** tab on nostr.watch, for example [nos.lol](https://nostr.watch/relays/wss/nos.lol/audit/).
