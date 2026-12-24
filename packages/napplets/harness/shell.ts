// The test shell: one built napplet in Kehto, a sandboxed srcdoc frame with
// the navigation lock, any NAP domain a test asks for served by @kehto/mocks,
// and a signer that records every signature. The mock event store is seeded
// with real NIP-66 events (fixtures/nip66.json, from relay.nostr.watch),
// their times moved so the newest is "now".
//
//   /shell.html?napplet=<name>[&domains=outbox,theme][&scheme=light][&fixtures=none][&intent=accept|hold]
//
// Without `domains` the napplet gets every domain its manifest declares (R
// and O). A napplet whose R domains aren't all given is refused, as NIP-5D
// asks of a shell.
//
// `intent` changes how `intent.invoke` is answered (kit/links.ts feedback):
// by default the Kehto mock answers (it knows no nostr.watch archetype, so
// "no handler"); `accept` answers `ok: true` at once; `hold` keeps every answer
// until the scenario calls `harness.intent.release()`.
//
// The page puts what scenarios need on `window.harness`.

import { createMockNapEnvironment, type MockNapEnvironment, type MockService } from '@kehto/mocks';
import { createThemeService } from '@kehto/services';
import {
  assertNappletHasNoFrame,
  createShellBridge,
  denyNappletControllerAccess,
  hasNappletFramePolicy,
  originRegistry,
  prepareNappletSrcdoc,
  resolveShellEnvironment,
  type ShellAdapter,
} from '@kehto/shell';
import { finalizeEvent, getPublicKey, verifyEvent, type EventTemplate, type NostrEvent } from 'nostr-tools/pure';
import FIXTURES from './fixtures/nip66.json';
import PROFILES from './fixtures/profiles.json';

/** The reader's key in every scenario: a test key, never a real one. */
export const SECRET = Uint8Array.from({ length: 32 }, (_, i) => (i === 31 ? 7 : 0));
export const READER = getPublicKey(SECRET);

export interface Manifest {
  kind: number;
  tags: string[][];
  content: string;
}

export interface Harness {
  napplet: string;
  manifest: Manifest;
  /** The domains the napplet was given (besides `shell`). */
  granted: string[];
  /** Every event the signer signed, in order: each one a prompt or a lent permission. */
  signed: NostrEvent[];
  /** Every NAP envelope the napplet sent, in order. */
  sent: { type: string; [key: string]: unknown }[];
  env: MockNapEnvironment;
  /** Change the shell's theme (pushed as `theme.changed`). */
  setTheme(colors: { background: string; text: string; primary: string }): void;
  /** Post an envelope to the napplet over its shell port, as the runtime does (e.g. `intent.deliver`). */
  post(message: Record<string, unknown>): boolean;
  /** Held `intent.invoke` answers (`?intent=hold`). */
  intent: {
    /** How many answers are held. */
    held(): number;
    /** Answer every held invoke: `accept` (ok: true) or `mock` (the Kehto mock's answer). Later invokes are answered at once. */
    release(answer?: 'accept' | 'mock'): void;
  };
}

declare global {
  interface Window {
    harness?: Harness;
    harnessError?: string;
    /** Events on the mock relays before the napplet starts (World.seed). */
    harnessSeed?: NostrEvent[];
  }
}

const query = new URLSearchParams(location.search);
const name = query.get('napplet') ?? '';
const signedOut = query.get('user') === 'signed-out';
const user = signedOut ? '' : (query.get('user') ?? READER);

async function text(path: string): Promise<string> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path} answered ${response.status}: is the napplet built?`);
  return response.text();
}

function domainsOf(manifest: Manifest, tag: 'R' | 'O'): string[] {
  return manifest.tags.filter(([key]) => key === tag).map(([, domain]) => domain);
}

async function start(): Promise<void> {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error('No napplet named');
  const html = await text(`/napplets/${name}/index.html`);
  const manifest = JSON.parse(await text(`/napplets/${name}/manifest.json`)) as Manifest;
  const required = domainsOf(manifest, 'R');
  const declared = [...required, ...domainsOf(manifest, 'O')];
  const asked = query.get('domains');
  const given = asked === null ? declared : asked.split(',').map((domain) => domain.trim()).filter(Boolean);

  const signed: NostrEvent[] = [];
  const sent: Harness['sent'] = [];
  const signer = {
    getPublicKey: async () => READER,
    signEvent: async (template: EventTemplate) => {
      const event = finalizeEvent(template, SECRET);
      signed.push(event);
      return event;
    },
  };

  // theme is the real theme service; the rest are mocks
  const mocked = given.filter((domain) => domain !== 'theme' && domain !== 'storage');
  // monitor profiles (kind 0, their 10002) and the bytes of their pictures (fixtures/profiles.json)
  const resources = Object.fromEntries(Object.entries(PROFILES.resources).map(([url, base64]) => [url, { bytes: Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)), mime: 'image/png' }]));
  // ?config=<json>: the values the shell's settings hold for this napplet (NAP-CONFIG)
  const values = query.get('config') ? (JSON.parse(query.get('config')!) as Record<string, unknown>) : {};
  const env = createMockNapEnvironment({ seed: 7, user, only: mocked, overrides: { resource: { resources } as never, config: { values } as never } });
  // The mock scopes named subscriptions by observation hints. Monitor write
  // lists alone omit the NIP-66 index that actually supplied these fixtures.
  const hints = env.store.hintsFor.bind(env.store);
  env.store.hintsFor = event => [10166, 30166, 1066].includes(event.kind)
    ? [...new Set([...hints(event), 'wss://relay.nostr.watch'])]
    : hints(event);
  // the monitors' events, rebased so the newest one happened just now (?snapshot: left as they are, hours old)
  const fixtures = query.get('fixtures') === 'none' ? [] : (FIXTURES as NostrEvent[]);
  const newest = Math.max(0, ...fixtures.map((event) => event.created_at));
  const shift = query.has('snapshot') ? 0 : Math.floor(Date.now() / 1000) - 60 - newest;
  for (const event of fixtures) env.store.add({ ...event, created_at: event.created_at + shift });
  // not rebased: their times stay out of the NIP-66 shift above
  if (query.get('fixtures') !== 'none') for (const event of PROFILES.events as NostrEvent[]) env.store.add(event);
  for (const event of window.harnessSeed ?? []) env.store.add(event);
  const theme = createThemeService({
    initialTheme: query.get('scheme') === 'light'
      ? { title: 'light', colors: { background: '#f3f6f2', text: '#10241a', primary: '#0a8a45' } }
      : { title: 'dark', colors: { background: '#05090b', text: '#c9f5d9', primary: '#39ff88' } },
  });

  // intent.invoke answered by the mock, accepted at once, or held for the scenario
  const intentMode = query.get('intent');
  type Send = Parameters<MockService['handleMessage']>[2];
  type Message = Parameters<MockService['handleMessage']>[1];
  let holding = intentMode === 'hold';
  let accepting = intentMode === 'accept';
  const held: ((accept: boolean) => void)[] = [];
  const services: Record<string, MockService> = { ...env.services };
  const mockIntent = env.services.intent;
  if (mockIntent && intentMode) {
    const wrapped = Object.create(mockIntent) as MockService;
    wrapped.handleMessage = (windowId: string, message: Message, send: Send) => {
      if (message.type !== 'intent.invoke') return mockIntent.handleMessage(windowId, message, send);
      const answer = (accept: boolean) => {
        if (!accept) return mockIntent.handleMessage(windowId, message, send);
        const request = (message as { request?: { archetype?: string; action?: string; convention?: string } }).request ?? {};
        send({ type: 'intent.invoke.result', id: (message as { id?: string }).id, result: { ok: true, archetype: request.archetype, action: request.action, convention: request.convention, handler: 'harness' } } as Message);
      };
      if (holding) held.push(answer);
      else answer(accepting);
    };
    services.intent = wrapped;
  }

  const nothing = () => {};
  const none = () => null;
  const empty = () => [];
  const adapter: ShellAdapter = {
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
    auth: { getUserPubkey: () => (signedOut ? null : READER), getSigner: () => (signedOut ? null : signer) },
    config: { getNappUpdateBehavior: () => 'banner' },
    hotkeys: { executeHotkeyFromForward: nothing },
    workerRelay: { getWorkerRelay: none },
    crypto: { verifyEvent: async (event) => verifyEvent(event as NostrEvent) },
    services,
    // service-only domain: the shell advertises intent only when this says the resolver is wired
    // service-only like intent: the shell advertises common (NAP-COMMON) only when this says so
    common: { isAvailable: () => given.includes('common') },
    intent: { isAvailable: () => given.includes('intent') },
    onNappletMessage: (_windowId, message) => {
      sent.push(JSON.parse(JSON.stringify(message)) as Harness['sent'][number]);
    },
    capabilities: {
      // exactly what the scenario gives, of what the runtime can provide
      resolveEnvironment: (_identity, available) => ({
        domains: available.domains.filter((domain) => domain === 'shell' || given.includes(domain)),
        services: available.services,
      }),
    },
  };
  const bridge = createShellBridge(adapter);
  if (given.includes('theme')) bridge.runtime.registerService('theme', theme.handler);
  window.addEventListener('message', bridge.handleMessage);

  if (!hasNappletFramePolicy(document)) throw new Error('Napplet frames are not navigation-locked');
  assertNappletHasNoFrame(html);
  const identity = { dTag: name, aggregateHash: manifest.tags.find(([key]) => key === 'x')?.[1] ?? '' };
  const environment = resolveShellEnvironment(adapter, identity);
  const domains = environment.capabilities.domains;
  const lacking = required.filter((domain) => !domains.includes(domain));
  if (lacking.length > 0) throw new Error(`The napplet needs what this shell does not give: ${lacking.join(', ')}`);

  const frame = document.createElement('iframe');
  frame.sandbox.value = 'allow-scripts';
  frame.title = name;
  frame.dataset.testid = 'napplet';
  document.getElementById('frame')!.append(frame);
  const target = frame.contentWindow!;
  const windowId = crypto.randomUUID();
  originRegistry.register(target, windowId, identity);
  originRegistry.setEnvironment(target, environment);
  denyNappletControllerAccess(frame);
  frame.srcdoc = prepareNappletSrcdoc(html, { domains, experimental: { nestedContextLock: true } });

  window.harness = {
    napplet: name,
    manifest,
    granted: domains.filter((domain) => domain !== 'shell'),
    signed,
    sent,
    env,
    // no onBroadcast: the runtime fans `theme.changed` out to the napplets it exposes `theme` to
    setTheme: (colors) => theme.publishTheme({ title: 'changed', colors }),
    post: (message) => originRegistry.postToNapplet(windowId, message),
    intent: {
      held: () => held.length,
      release: (answer = 'accept') => {
        holding = false;
        accepting = answer === 'accept';
        for (const reply of held.splice(0)) reply(accepting);
      },
    },
  };
}

start().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  window.harnessError = message;
  const refused = document.getElementById('refused')!;
  refused.textContent = message;
  refused.hidden = false;
});
