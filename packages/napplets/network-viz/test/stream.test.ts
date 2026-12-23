import { afterEach, expect, test, vi } from 'vitest';
import type { NostrEvent } from 'nostr-tools/pure';
import { listen, type Network } from '../src/network.ts';
import { defaults } from '../src/settings.ts';

const subscribe = vi.hoisted(() => vi.fn());
vi.mock('@napplet/sdk', () => ({ relay: { subscribe } }));

function stream() {
  vi.useFakeTimers();
  const channels = new Map<number, { receive(event: { event: NostrEvent }): void; end(): void }>();
  const close = vi.fn();
  subscribe.mockImplementation(([filter], receive, end) => {
    channels.set(filter.kinds[0], { receive, end });
    return { close };
  });
  const start = vi.fn<(network: Network) => void>();
  const live = vi.fn();
  const failed = vi.fn();
  const author = 'b'.repeat(64);
  const stop = listen({ ...defaults, monitors: [author] }, start, live, failed);
  const event: NostrEvent = {
    pubkey: author, kind: 30166, id: 'a'.repeat(64), sig: '', created_at: Math.floor(Date.now() / 1000),
    tags: [['d', 'wss://example.test']], content: '',
  };
  return { start, failed, live, stop, close, event, channels, checks: channels.get(30166)! };
}

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

test('a late first check recovers after a timeout even when the index omits EOSE', () => {
  const { start, failed, stop, live, event, checks, close } = stream();
  vi.advanceTimersByTime(defaults.responseSeconds * 1000);
  expect(failed).toHaveBeenCalledOnce();
  checks.receive({ event });
  expect(start.mock.calls[0][0].overview().checks).toBe(1);
  checks.receive({ event: { ...event, pubkey: 'c'.repeat(64) } });
  checks.receive({ event: { ...event, tags: [['g', 'x'.repeat(5000)]] } });
  expect(live).not.toHaveBeenCalled();
  checks.receive({ event });
  expect(live).toHaveBeenCalledOnce();
  stop();
  checks.receive({ event });
  expect(live).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledTimes(3);
});

test('a full catch-up stream still admits live reports while awaiting the other streams', () => {
  const { start, stop, checks, channels, event } = stream();
  const limit = subscribe.mock.calls.find(([[filter]]) => filter.kinds[0] === 30166)![0][0].limit;
  const invalid = { ...event, tags: [] };
  for (let i = 0; i < limit; i++) checks.receive({ event: invalid });
  checks.end();
  checks.end();
  checks.receive({ event });
  channels.get(1066)!.end();
  expect(start).not.toHaveBeenCalled();
  channels.get(10166)!.end();
  expect(start.mock.calls[0][0].overview().checks).toBe(1);
  stop();
});
