import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Settings } from '../src/settings.ts';

const sdk = vi.hoisted(() => ({
  storageGetItem: vi.fn(),
  storageSetItem: vi.fn(),
  config: { registerSchema: vi.fn(), subscribe: vi.fn() },
}));
vi.mock('@napplet/sdk', () => sdk);

function storageRead() {
  let resolve!: (value: string) => void;
  const promise = new Promise<string>(done => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.useFakeTimers();
  sdk.storageSetItem.mockResolvedValue(undefined);
  sdk.config.registerSchema.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('persists early edits alongside stored preferences and follows later shell edits', async () => {
  vi.stubGlobal('napplet', { storage: {}, config: {} });
  const load = storageRead();
  sdk.storageGetItem.mockReturnValue(load.promise);
  let push!: (values: Record<string, unknown>) => void;
  const close = vi.fn();
  sdk.config.subscribe.mockImplementation(callback => {
    push = callback;
    push({ projection: 'globe', volume: 70, rotationSpeed: 2 });
    return { close };
  });
  const { preferences } = await import('../src/settings.ts');
  let current!: Settings;
  const prefs = preferences(value => { current = value; });
  prefs.change({ projection: 'map' });

  await vi.advanceTimersByTimeAsync(500);
  expect(current).toMatchObject({ projection: 'map', volume: 70, rotationSpeed: 2 });
  expect(sdk.storageSetItem).not.toHaveBeenCalled();

  push({ projection: 'globe', volume: 20, rotationSpeed: 2 });
  load.resolve(JSON.stringify({ projection: 'auto', volume: 50, traces: 'fibre' }));
  await vi.advanceTimersByTimeAsync(300);
  expect(current).toMatchObject({ projection: 'map', volume: 20, traces: 'fibre', rotationSpeed: 2 });
  expect(sdk.storageSetItem).toHaveBeenLastCalledWith('network-viz.preferences', expect.any(String));
  expect(JSON.parse(sdk.storageSetItem.mock.lastCall![1])).toEqual({ projection: 'map', volume: 20, traces: 'fibre' });

  push({ projection: 'globe', volume: 20, rotationSpeed: 2 });
  await vi.advanceTimersByTimeAsync(300);
  expect(sdk.storageSetItem).toHaveBeenCalledTimes(1);
  prefs.close();
  expect(close).toHaveBeenCalledOnce();
});

test('stored values outrank the first shell snapshot and subsequent pushes outrank stored values', async () => {
  vi.stubGlobal('napplet', { storage: {}, config: {} });
  sdk.storageGetItem.mockResolvedValue(JSON.stringify({ projection: 'map', volume: 35 }));
  let push!: (values: Record<string, unknown>) => void;
  sdk.config.subscribe.mockImplementation(callback => {
    push = callback;
    push({ projection: 'auto', volume: 55, rotationSpeed: 2 });
    return { close: vi.fn() };
  });
  const { preferences } = await import('../src/settings.ts');
  let current!: Settings;
  const prefs = preferences(value => { current = value; });
  await vi.advanceTimersByTimeAsync(500);
  expect(current).toMatchObject({ projection: 'map', volume: 35, rotationSpeed: 2 });
  expect(sdk.storageSetItem).not.toHaveBeenCalled();
  push({ projection: 'globe', volume: 55, rotationSpeed: 2 });
  await vi.advanceTimersByTimeAsync(300);
  expect(current).toMatchObject({ projection: 'globe', volume: 35, rotationSpeed: 2 });
  expect(JSON.parse(sdk.storageSetItem.mock.lastCall![1])).toEqual({ projection: 'globe', volume: 35 });
  prefs.close();
});

test('preferences and zoom stay available without storage or config', async () => {
  vi.stubGlobal('napplet', {});
  const { preferences } = await import('../src/settings.ts');
  const { zoom, restoreZoom } = await import('../src/zoom.ts');
  const changed = vi.fn();
  const prefs = preferences(changed);
  prefs.change({ traces: 'fibre' });
  expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ traces: 'fibre' }));
  const name = 'nostr.watch.watch.zoom.map';
  zoom.setItem(name, '1.2');
  expect(zoom.getItem(name)).toBe('1.2');
  await restoreZoom();
  await vi.advanceTimersByTimeAsync(300);
  expect(sdk.config.registerSchema).not.toHaveBeenCalled();
  expect(sdk.storageGetItem).not.toHaveBeenCalled();
  expect(sdk.storageSetItem).not.toHaveBeenCalled();
  prefs.close();
});

test('an early zoom preserves the untouched projection in storage', async () => {
  vi.stubGlobal('napplet', { storage: {} });
  const load = storageRead();
  sdk.storageGetItem.mockReturnValue(load.promise);
  const { zoom, restoreZoom } = await import('../src/zoom.ts');
  const globe = 'nostr.watch.watch.zoom.globe';
  const map = 'nostr.watch.watch.zoom.map';
  const restored = restoreZoom();
  zoom.setItem(globe, '1.4');
  expect(zoom.getItem(globe)).toBe('1.4');
  await vi.advanceTimersByTimeAsync(500);
  expect(sdk.storageSetItem).not.toHaveBeenCalled();

  load.resolve(JSON.stringify({ [globe]: '1.2', [map]: '0.9', unexpected: '1' }));
  expect(await restored).toBe(true);
  expect(zoom.getItem(globe)).toBe('1.4');
  expect(zoom.getItem(map)).toBe('0.9');
  await vi.advanceTimersByTimeAsync(300);
  expect(sdk.storageSetItem).toHaveBeenLastCalledWith('network-viz.zoom', expect.any(String));
  expect(JSON.parse(sdk.storageSetItem.mock.lastCall![1])).toEqual({ [globe]: '1.4', [map]: '0.9' });
});
