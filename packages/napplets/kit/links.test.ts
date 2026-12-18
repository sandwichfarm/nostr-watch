import type { IntentResult } from '@napplet/sdk';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { badgeText, Feedback, FAILED_HOLD_MS, SENT_HOLD_MS, uriOf, type Request } from './links.ts';

const OK: IntentResult = { ok: true, archetype: 'relay', action: 'open', convention: 'napplet:relay/open', handler: 'h' };
const NO: IntentResult = { ok: false, error: 'no handler' };

function deferred() {
  let resolve!: (r: IntentResult) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<IntentResult>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

let changes: { uri: string; phase: string | undefined; repeat: boolean }[];
let feedback: Feedback;
beforeEach(() => {
  vi.useFakeTimers();
  changes = [];
  feedback = new Feedback((uri, request, repeat) => changes.push({ uri, phase: request?.phase, repeat }));
});
afterEach(() => vi.useRealTimers());

test('sending until the shell answers, then sent, held 20s, then cleared', async () => {
  const answer = deferred();
  const send = vi.fn(() => answer.promise);
  const { promise, repeat } = feedback.request('u', send);
  expect(repeat).toBe(false);
  expect(feedback.get('u')?.phase).toBe('sending');
  expect(feedback.inFlight()).toBe(1);
  answer.resolve(OK);
  await expect(promise).resolves.toEqual(OK);
  expect(feedback.get('u')?.phase).toBe('sent');
  expect(feedback.inFlight()).toBe(0);
  vi.advanceTimersByTime(SENT_HOLD_MS - 1);
  expect(feedback.get('u')?.phase).toBe('sent');
  vi.advanceTimersByTime(1);
  expect(feedback.get('u')).toBeUndefined();
  expect(changes.map((c) => c.phase)).toEqual(['sending', 'sent', undefined]);
});

test('a repeat while sending or sent sends nothing and gets the same answer', async () => {
  const answer = deferred();
  const send = vi.fn(() => answer.promise);
  const first = feedback.request('u', send);
  const second = feedback.request('u', send);
  expect(second.repeat).toBe(true);
  expect(second.promise).toBe(first.promise);
  answer.resolve(OK);
  await first.promise;
  const third = feedback.request('u', send);
  expect(third.repeat).toBe(true);
  await expect(third.promise).resolves.toEqual(OK);
  expect(send).toHaveBeenCalledTimes(1);
  expect(changes.filter((c) => c.repeat)).toHaveLength(2);
});

test('different URIs are separate requests', () => {
  const send = vi.fn(() => new Promise<IntentResult>(() => {}));
  feedback.request('a', send);
  feedback.request('b', send);
  expect(send).toHaveBeenCalledTimes(2);
  expect(feedback.inFlight()).toBe(2);
});

test('failed shows 4s, and a click while failed sends again', async () => {
  const send = vi.fn(async () => NO);
  await feedback.request('u', send).promise;
  expect(feedback.get('u')?.phase).toBe('failed');
  const again = feedback.request('u', send);
  expect(again.repeat).toBe(false);
  expect(send).toHaveBeenCalledTimes(2);
  await again.promise;
  vi.advanceTimersByTime(FAILED_HOLD_MS);
  expect(feedback.get('u')).toBeUndefined();
});

test('a rejected or throwing send is a failure, never an unhandled rejection', async () => {
  await expect(feedback.request('a', () => Promise.reject(new Error('timed out'))).promise).resolves.toEqual({ ok: false, error: 'timed out' });
  await expect(feedback.request('b', () => { throw new Error('boom'); }).promise).resolves.toEqual({ ok: false, error: 'boom' });
  expect(feedback.get('a')?.phase).toBe('failed');
});

test('hiding the document clears sent, not sending or failed', async () => {
  await feedback.request('ok', async () => OK).promise;
  await feedback.request('no', async () => NO).promise;
  feedback.request('wait', () => new Promise<IntentResult>(() => {}));
  feedback.hidden();
  expect(feedback.get('ok')).toBeUndefined();
  expect(feedback.get('no')?.phase).toBe('failed');
  expect(feedback.get('wait')?.phase).toBe('sending');
});

test('the badge says where a request stands, the error cut short', () => {
  const p = Promise.resolve(OK);
  expect(badgeText({ phase: 'sending', promise: p })).toBe('opening…');
  expect(badgeText({ phase: 'sent', promise: p, result: OK })).toBe('sent ✓');
  expect(badgeText({ phase: 'failed', promise: p, result: NO })).toBe('no handler');
  const long: Request = { phase: 'failed', promise: p, result: { ok: false, error: 'the shell has no handler for this archetype at all' } };
  expect(badgeText(long)).toHaveLength(24);
  expect(badgeText(long).endsWith('…')).toBe(true);
});

test('feedback is keyed by the intent URI', () => {
  expect(uriOf('relay', { url: 'wss://a/' })).toBe('napplet:relay/open?url=wss%3A%2F%2Fa%2F');
});

test('a payload value is read as its text; what has none is null', async () => {
  const { textOf } = await import('./links.ts');
  expect([textOf('a'), textOf(1.5), textOf(true), textOf(['a', 2])]).toEqual(['a', '1.5', 'true', 'a,2']);
  expect([textOf(null), textOf({}), textOf(NaN), textOf(['a', {}]), textOf([['a']])]).toEqual([null, null, null, null, null]);
});
