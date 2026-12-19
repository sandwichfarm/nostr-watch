// The napplet slot shell: a minimal Kehto host, one sandboxed napplet per document.
//   /napplets/shell/?napplet=monitor-globe&projection=flat|globe&scheme=dark|light[&bg=&fg=&primary=][&look=panel|relay|monitors|reach][&relay=wss://…][&monitors=<hex>,…][&places=…][&live=#rrggbb]
// This document is embedded by a same-origin slot iframe. It owns the Kehto bridge, serves only the
// NAP domains the napplet's manifest declares (minus `resource`), and puts the napplet in a
// `sandbox="allow-scripts"` srcdoc frame behind this page's `frame-src 'none'` navigation lock.
// The srcdoc is prepared at build time (src/napplets/srcdoc-build.ts) because the frame inherits this
// page's CSP, which allows the napplet's inline scripts only by hash; it is refused if the live
// environment resolves a different domain set from the one baked into it.
// Data: the static NIP-66 events copied at build time (public/napplets/nip66-events.json).
// Profiles: NAP-COMMON's `common.getProfile` reads kind 0 from the site's profile relays (common.ts).
// Intents: relay/monitor opens navigate the PARENT page to our own validated paths only.
import { createMockNapEnvironment, type MockService } from '@kehto/mocks'
import { createThemeService } from '@kehto/services'
import {
  assertNappletHasNoFrame,
  createShellBridge,
  denyNappletControllerAccess,
  hasNappletFramePolicy,
  originRegistry,
  resolveShellEnvironment,
  type ShellAdapter,
} from '@kehto/shell'
import { verifyEvent, type NostrEvent } from 'applesauce-core/helpers/event'
import { TEST_OVERRIDES, testRelayOverride } from '../islands/relay/test-overrides.ts'
import { createPrefsStore } from '../prefs/index.ts'
import { createProfileLookup, profileRelays } from './common.ts'
import { requestOnce } from './relay-req.ts'
import {
  configFor,
  focusRelay,
  focusMonitors,
  grantedDomains,
  isProjection,
  placesIn,
  isLook,
  intentToPath,
  isNapplet,
  isOwnPath,
  missingDomains,
  sameDomains,
  srcdocDomains,
  themeFor,
  type Manifest,
  type ThemeInput,
} from './policy.ts'

const query = new URLSearchParams(location.search)
const name = query.get('napplet')
// other places only change the fragment, which doesn't reload a document by itself
addEventListener('hashchange', () => location.reload())
let theme: ThemeInput = Object.fromEntries(
  ['scheme', 'bg', 'fg', 'primary', 'skin'].map((k) => [k, query.get(k) ?? undefined]),
)

/** The page's own context for the slot (policy.ts › pageSettings re-validates it); junk is no context. */
function parseSettings(raw: string | null): unknown {
  try {
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

async function fetchText(path: string): Promise<string> {
  const r = await fetch(path, { credentials: 'omit' })
  if (!r.ok) throw new Error(`${path}: ${r.status}`)
  return r.text()
}

function navigateParent(path: string | null): boolean {
  if (!isOwnPath(path)) return false
  try {
    if (window.parent !== window && window.parent.location.origin === location.origin) {
      window.parent.location.assign(new URL(path, location.origin).href)
      return true
    }
  } catch {
    /* cross-origin parent: never navigate it */
  }
  return false
}

/** The relays `common.getProfile` reads: the site's own, rendered into this document; none when NIP-66 is turned off. */
function lookupRelays(): string[] {
  // a store of its own, without this document's URL: the page-wide one would save parameters such as `scheme` as the
  // visitor's preferences
  const prefs = createPrefsStore({ storage: prefsStorage() })
  if (!(prefs.get('sources.enabled') as string[]).includes('nip66')) return []
  // a test build may point the lookup at a loopback mock relay (the page's ?nw-test-relay); production refuses it
  const test = TEST_OVERRIDES && (testRelayOverride(location.search) || testRelayOverride(parentSearch()))
  return test || profileRelays(document.documentElement.dataset.profileRelays)
}

function prefsStorage(): Storage | null {
  try {
    return localStorage
  } catch {
    return null // storage is blocked: the defaults
  }
}

function parentSearch(): string {
  try {
    return window.parent.location.search
  } catch {
    return '' // cross-origin parent
  }
}

async function start(): Promise<void> {
  if (!isNapplet(name)) throw new Error('unknown napplet')
  const [prepared, manifest, events] = await Promise.all([
    fetchText(`/napplets/${name}/srcdoc.txt`),
    fetchText(`/napplets/${name}/manifest.json`).then((t) => JSON.parse(t) as Manifest),
    fetchText('/napplets/nip66-events.json').then((t) => JSON.parse(t) as NostrEvent[]),
  ])
  const given = grantedDomains(manifest)
  const look = query.get('look')
  const asked = query.get('projection')
  // NAP-CONFIG: the slot's settings, the napplet's first push. A later push would count as the visitor's own
  // setting (remembered for every slot: kit/globe/params.ts), so the slot switches projection by reloading.
  const values = configFor(
    isProjection(asked) ? asked : 'flat',
    isLook(look) ? look : 'default',
    focusRelay(query.get('relay')),
    focusMonitors(query.get('monitors')),
    query.get('live'),
    placesIn(location.hash),
    query.get('rc'),
    parseSettings(query.get('cfg')),
  )
  const env = createMockNapEnvironment({
    seed: 7,
    user: '',
    only: given.filter((d) => d !== 'theme' && d !== 'storage'),
    // NAP-CONFIG: the shell is the only writer; a slot's look sets the napplet's settings
    overrides: { config: { values } as never },
  })
  for (const e of events) env.store.add(e)
  const themeService = createThemeService({ initialTheme: themeFor(theme) })

  type Send = Parameters<MockService['handleMessage']>[2]
  type Message = Parameters<MockService['handleMessage']>[1]
  const services: Record<string, MockService> = { ...env.services }
  const mockIntent = env.services.intent
  if (mockIntent) {
    const wrapped = Object.create(mockIntent) as MockService
    wrapped.handleMessage = (windowId: string, message: Message, send: Send) => {
      if (message.type !== 'intent.invoke') return mockIntent.handleMessage(windowId, message, send)
      const req = (message as { request?: Record<string, unknown> }).request ?? {}
      if (!navigateParent(intentToPath(req))) return mockIntent.handleMessage(windowId, message, send)
      send({
        type: 'intent.invoke.result',
        id: (message as { id?: string }).id,
        // NAP-INTENT: an accepted result names what was accepted; the napplet's binding rejects one that doesn't
        result: {
          ok: true,
          archetype: req.archetype,
          action: req.action,
          convention: req.convention,
          handler: 'nostr.watch',
        },
      } as Message)
    }
    services.intent = wrapped
  }
  // NAP-COMMON (draft, napplet/naps PR #67 @ 8cd0eae): profiles come from relays. The rest is already right for a shell
  // without a user: NIP-19 helpers work, and follows, follow, unfollow, react and report answer `not-signed-in`.
  const signedOutCommon = env.services.common
  if (signedOutCommon) {
    const held = (kind: number) => events.filter((e) => e.kind === kind)
    const known = new Map<string, NostrEvent>()
    for (const e of held(0))
      if ((known.get(e.pubkey)?.created_at ?? -1) < e.created_at) known.set(e.pubkey, e)
    const monitors = new Set(held(10166).map((e) => e.pubkey))
    const getProfile = createProfileLookup({
      relays: lookupRelays(),
      req: requestOnce,
      verify: (e) => verifyEvent(e),
      known: (pubkey) => known.get(pubkey),
      alongside: () => [...monitors].filter((p) => !known.has(p)),
    })
    const wrapped = Object.create(signedOutCommon) as MockService
    wrapped.handleMessage = (windowId: string, message: Message, send: Send) => {
      if (message.type !== 'common.getProfile') return signedOutCommon.handleMessage(windowId, message, send)
      const { id, target } = message as { id?: string; target?: unknown }
      void getProfile(target).then((r) => send({ type: 'common.getProfile.result', id, ...r } as Message))
    }
    services.common = wrapped
  }

  const nothing = () => {}
  const none = () => null
  const empty = () => []
  const adapter = {
    relayPool: {
      getRelayPool: none,
      trackSubscription: nothing,
      untrackSubscription: nothing,
      openScopedRelay: nothing,
      closeScopedRelay: nothing,
      publishToScopedRelay: () => false,
      selectRelayTier: empty,
    },
    relayConfig: {
      addRelay: nothing,
      removeRelay: nothing,
      getRelayConfig: () => ({ discovery: [], super: [], outbox: [] }),
      getNip66Suggestions: empty,
    },
    windowManager: { createWindow: none },
    auth: { getUserPubkey: none, getSigner: none }, // read-only: no user, no signer
    config: { getNappUpdateBehavior: () => 'banner' },
    hotkeys: { executeHotkeyFromForward: nothing },
    workerRelay: { getWorkerRelay: none },
    crypto: { verifyEvent: async (event: unknown) => verifyEvent(event as NostrEvent) },
    services,
    common: { isAvailable: () => given.includes('common') },
    intent: { isAvailable: () => given.includes('intent') },
    capabilities: {
      resolveEnvironment: (_identity: unknown, available: { domains: string[]; services: unknown }) => ({
        domains: available.domains.filter((d) => d === 'shell' || given.includes(d)),
        services: available.services,
      }),
    },
  } as unknown as ShellAdapter
  const bridge = createShellBridge(adapter)
  if (given.includes('theme')) bridge.runtime.registerService('theme', themeService.handler)
  window.addEventListener('message', bridge.handleMessage)

  if (!hasNappletFramePolicy(document)) throw new Error('napplet frames are not navigation-locked')
  assertNappletHasNoFrame(prepared)
  const identity = { dTag: name, aggregateHash: manifest.tags.find((t) => t[0] === 'x')?.[1] ?? '' }
  const environment = resolveShellEnvironment(adapter, identity)
  const domains = environment.capabilities.domains
  const lacking = missingDomains(manifest, domains)
  if (lacking.length) throw new Error(`this shell does not give: ${lacking.join(', ')}`)
  if (!sameDomains(domains, srcdocDomains(manifest)))
    throw new Error('the prepared napplet document does not match this shell environment')

  const frame = document.createElement('iframe')
  frame.sandbox.value = 'allow-scripts'
  frame.setAttribute('referrerpolicy', 'no-referrer')
  frame.title = manifest.tags.find((t) => t[0] === 'title')?.[1] ?? name
  document.getElementById('frame')!.append(frame)
  const target = frame.contentWindow!
  originRegistry.register(target, crypto.randomUUID(), identity)
  originRegistry.setEnvironment(target, environment)
  denyNappletControllerAccess(frame)
  frame.srcdoc = prepared

  // The slot (same-origin parent) re-themes the napplet when the skin or scheme changes.
  const nwShell = {
    napplet: name,
    granted: domains.filter((d) => d !== 'shell'),
    setTheme(next: ThemeInput) {
      if (JSON.stringify(next) === JSON.stringify(theme)) return
      theme = next
      document.documentElement.dataset.scheme = themeFor(next).scheme
      themeService.publishTheme(themeFor(next))
    },
  }
  ;(window as unknown as { nwShell: unknown }).nwShell = nwShell
  document.documentElement.dataset.projection = String(values.projection)
  document.documentElement.dataset.ready = 'true'
}

document.documentElement.dataset.scheme = themeFor(theme).scheme
start().catch((error: unknown) => {
  const el = document.getElementById('refused')
  if (el) {
    el.textContent = `napplet refused: ${error instanceof Error ? error.message : String(error)}`
    el.hidden = false
  }
  document.documentElement.dataset.ready = 'refused'
})
