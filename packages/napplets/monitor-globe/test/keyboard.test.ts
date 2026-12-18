import { describe, expect, it, vi } from 'vitest';
import { nearestInDirection, onMapKey, type KeyMarker, type MapKeys } from '../src/keyboard.ts';

const m = (id: string, x: number, y: number, members = [id], splittable = false): KeyMarker => ({ id, x, y, members, splittable });
const MARKERS = [m('c', 200, 100), m('e', 300, 100), m('w', 100, 100), m('n', 200, 20), m('s', 200, 180), m('ne', 290, 40)];

function fake(markers = MARKERS, focused: string | null = null): MapKeys & { at: string | null } {
  const map = {
    at: focused,
    markers: () => markers,
    frame: () => ({ width: 400, height: 200 }),
    focused: () => map.at,
    focus: vi.fn((id: string | null) => void (map.at = id)),
    open: vi.fn(),
    zoomInto: vi.fn(),
    list: vi.fn(),
    zoom: vi.fn(),
    reset: vi.fn(),
    pan: vi.fn(),
    close: vi.fn(() => false),
  };
  return map;
}
const press = (map: MapKeys, key: string, shiftKey = false) => onMapKey({ key, shiftKey }, map);

describe('keyboard navigation', () => {
  it('goes to the nearest marker in the arrow\'s direction', () => {
    expect(nearestInDirection(MARKERS[0], 'right', MARKERS, 'c')?.id).toBe('e');
    expect(nearestInDirection(MARKERS[0], 'left', MARKERS, 'c')?.id).toBe('w');
    expect(nearestInDirection(MARKERS[0], 'up', MARKERS, 'c')?.id).toBe('n');
    expect(nearestInDirection(MARKERS[0], 'down', MARKERS, 'c')?.id).toBe('s');
    expect(nearestInDirection(MARKERS[1], 'right', MARKERS, 'e')).toBeNull();
  });
  it('starts at the marker nearest the centre, then follows the arrows', () => {
    const map = fake();
    press(map, 'ArrowRight');
    expect(map.at).toBe('c');
    press(map, 'ArrowRight');
    expect(map.at).toBe('e');
    press(map, 'ArrowUp');
    expect(map.at).toBe('ne');
  });
  it('pans with Shift, or where no marker is that way', () => {
    const map = fake(MARKERS, 'e');
    press(map, 'ArrowLeft', true);
    expect(map.pan).toHaveBeenCalledWith('left');
    expect(map.at).toBe('e');
    press(map, 'ArrowRight');
    expect(map.pan).toHaveBeenLastCalledWith('right');
  });
  it('zooms about the focused marker, and resets', () => {
    const map = fake(MARKERS, 'w');
    press(map, '+');
    expect(map.zoom).toHaveBeenCalledWith(1, MARKERS[2]);
    press(map, '-');
    expect(map.zoom).toHaveBeenLastCalledWith(-1, MARKERS[2]);
    press(map, '0');
    expect(map.reset).toHaveBeenCalled();
  });
  it('opens a marker with Enter through the open function (the intent)', () => {
    const map = fake([m('wss://relay.example', 10, 10)], 'wss://relay.example');
    expect(press(map, 'Enter')).toBe(true);
    expect(map.open).toHaveBeenCalledWith('wss://relay.example');
  });
  it('zooms into a group that splits, and lists one that does not', () => {
    const split = m('g1', 10, 10, ['a', 'b'], true);
    const here = m('g2', 50, 10, ['c', 'd'], false);
    const map = fake([split, here], 'g1');
    press(map, 'Enter');
    expect(map.zoomInto).toHaveBeenCalledWith(split);
    map.at = 'g2';
    press(map, ' ');
    expect(map.list).toHaveBeenCalledWith(here);
    expect(map.open).not.toHaveBeenCalled();
  });
  it('lets go with Escape, and leaves keys it does not use alone', () => {
    const map = fake(MARKERS, 'c');
    expect(press(map, 'Escape')).toBe(true);
    expect(map.at).toBeNull();
    expect(press(map, 'Escape')).toBe(false);
    expect(press(map, 'Enter')).toBe(false);
    expect(press(map, 'a')).toBe(false);
    expect(onMapKey({ key: '+', ctrlKey: true }, map)).toBe(false);
  });
});
