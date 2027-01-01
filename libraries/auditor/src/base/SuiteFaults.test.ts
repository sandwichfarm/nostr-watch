import { afterEach, describe, expect, it } from 'vitest';
import { UniversalWebSocket } from '@nostrwatch/websocket';
import { Emitter } from './Emitter.js';
import { Suite } from './Suite.js';
import { SuiteTest } from './SuiteTest.js';
import { FilterMulti } from '../nips/Nip01/tests/FilterMulti.js';
import { FilterRange } from '../nips/Nip01/tests/FilterRange.js';
import { InvertedCaseSearch } from '../nips/Nip50/tests/InvertedCaseSearch.js';
import { SameCaseSearch } from '../nips/Nip50/tests/SameCaseSearch.js';
import { createRelayFixture } from '../testing/relayFixture.js';

/** Answers each REQ with `reply(subscription id, filters)`. */
class Relay {
  CONNECTED = false;
  listeners = new Map<string, Set<Function>>();
  sent: any[] = [];
  constructor(private reply: (id: string, filters: any[]) => any[] = id => [['EOSE', id]]) {}
  connect = async () => { this.CONNECTED = true; return true; };
  terminate = () => { this.CONNECTED = false; };
  on(key: string, fn: Function) {
    if (!this.listeners.has(key)) this.listeners.set(key, new Set());
    this.listeners.get(key)!.add(fn);
  }
  off() { this.listeners.clear(); }
  send(data: any) {
    const message = Array.isArray(data) ? data : JSON.parse(String(data));
    this.sent.push(message);
    if (message[0] !== 'REQ') return;
    queueMicrotask(() => {
      for (const frame of this.reply(message[1], message.slice(2)))
        for (const fn of [...(this.listeners.get('message') ?? [])]) fn({ data: JSON.stringify(frame) });
    });
  }
}

class TestSuite extends Suite {
  get slug() { return 'TestSuite'; }
  constructor(relay: Relay | UniversalWebSocket) { super(relay as UniversalWebSocket, import.meta.url); }
  async setup() { await super.setup(); }
  add(test: SuiteTest) { this.testers = { [test.slug]: test }; return test; }
}

async function run(Test: new (suite: any) => SuiteTest, samples: unknown, relay = new Relay()) {
  const suite = new TestSuite(relay);
  await suite.ready();
  const test = suite.add(new Test(suite));
  suite.state.set('samples', { [test.slug]: samples });
  await test.run();
  return { result: test.resulter.result, relay };
}

const note = (content: string) => ({ id: 'a'.repeat(64), pubkey: 'b'.repeat(64), kind: 1, created_at: 1, tags: [], content, sig: 'c' });

afterEach(() => Emitter.removeAllListeners('all:abort'));

describe('unmet conditions', () => {
  it.each([[FilterRange, [5, 6]], [FilterMulti, [5]]])('skips without sending a request (%o)', async (Test, samples) => {
    const { result, relay } = await run(Test as any, samples);
    expect(result.failed).toEqual([]);
    expect(result.skipped).toHaveLength(1);
    expect(result.pass).toBe(false);
    expect(relay.sent).toEqual([]);
  });
});

describe('a test that throws in a message handler', () => {
  it('fails that test instead of escaping into the socket', async () => {
    class Throws extends SuiteTest {
      readonly slug = 'Throws';
      get filters() { return [{ limit: 1 }]; }
      test() { throw new Error('broken assertion'); }
    }
    const { result } = await run(Throws, undefined);
    expect(result.failed.map(r => r.message)).toEqual(['Test failed: broken assertion']);
  });
});

describe('a test that starts while the socket is still connecting', () => {
  it('waits for the connection to open', async () => {
    class Query extends SuiteTest {
      readonly slug = 'Query';
      get filters() { return [{ limit: 1 }]; }
      test({ behavior }: any) { behavior.toBeOk(true, 'relay answered'); }
    }
    const relay = await createRelayFixture();
    try {
      const socket = new UniversalWebSocket(relay.url, [], { autoConnect: false, connectTimeout: 1000 });
      const suite = new TestSuite(socket);
      await suite.ready();
      const test = suite.add(new Query(suite));
      void socket.connect();
      await test.run();
      expect(test.resulter.result.failed).toEqual([]);
      expect(test.resulter.result.pass).toBe(true);
    } finally {
      await relay.close();
    }
  });
});

describe('NIP-50 search', () => {
  const found = (content: string) => new Relay(id => [['EVENT', id, note(content)], ['EOSE', id]]);

  it.each([SameCaseSearch, InvertedCaseSearch])('completes on EOSE and passes a match (%o)', async (Test) => {
    const { result } = await run(Test as any, ['Nostr'], found('hello nostr'));
    expect(result.failed).toEqual([]);
    expect(result.pass).toBe(true);
  });

  it('treats the term as text, not as a pattern', async () => {
    const { result } = await run(SameCaseSearch as any, ['c++('], found('I like C++( a lot'));
    expect(result.failed).toEqual([]);
  });

  it('fails when nothing or something else comes back', async () => {
    expect((await run(SameCaseSearch as any, ['nostr'])).result.pass).toBe(false);
    expect((await run(SameCaseSearch as any, ['nostr'], found('other'))).result.pass).toBe(false);
  });
});
