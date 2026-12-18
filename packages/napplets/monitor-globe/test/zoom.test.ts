import { describe, expect, it } from 'vitest';
import { anchoredCentre, clampZoom, ZOOM_MAX, ZOOM_MIN } from '../../kit/globe/unroll.ts';
import { panStep, resetView, zoomStep } from '../src/zoom.ts';

const RAD = Math.PI / 180;

describe('zoom', () => {
  it('clamps to the globe\'s range', () => {
    expect(clampZoom(99)).toBe(ZOOM_MAX);
    expect(clampZoom(0)).toBe(ZOOM_MIN);
    expect(zoomStep(ZOOM_MAX, 1)).toBe(ZOOM_MAX);
    expect(zoomStep(ZOOM_MIN, -1)).toBe(ZOOM_MIN);
    expect(zoomStep(1, 1)).toBe(1.5);
    expect(zoomStep(1.5, -1)).toBe(1);
  });
  it('keeps the place under the cursor where it is on the flat map', () => {
    // flat map: x = W/2 + (lon - centre) / perPixel, y = H/2 - (lat - centre) / perPixel (radians per px)
    const centre = { lon: 10, lat: 5 };
    const offset = { x: 120, y: -80 };
    const [before, after] = [0.004, 0.002];
    const place = { lon: centre.lon + (offset.x * before) / RAD, lat: centre.lat - (offset.y * before) / RAD };
    const next = anchoredCentre(centre, offset, before, after, 1);
    expect(next.lon + (offset.x * after) / RAD).toBeCloseTo(place.lon, 9);
    expect(next.lat - (offset.y * after) / RAD).toBeCloseTo(place.lat, 9);
  });
  it('zooms the globe, and at the centre, about the centre', () => {
    expect(anchoredCentre({ lon: 10, lat: 5 }, { x: 120, y: -80 }, 0.004, 0.002, 0)).toEqual({ lon: 10, lat: 5 });
    expect(anchoredCentre({ lon: 10, lat: 5 }, { x: 0, y: 0 }, 0.004, 0.002, 1)).toEqual({ lon: 10, lat: 5 });
  });
  it('wraps the longitude round the antimeridian', () => {
    const next = anchoredCentre({ lon: 179, lat: 0 }, { x: 500, y: 0 }, 0.004, 0.001, 1);
    expect(next.lon).toBeGreaterThanOrEqual(-180);
    expect(next.lon).toBeLessThan(180);
  });
  it('resets to the fitted view, else the whole world', () => {
    const fit = { lon: 4, lat: 50, zoom: 3 };
    expect(resetView('flat', fit, 30)).toBe(fit);
    expect(resetView('flat', null, 30)).toEqual({ lon: 0, lat: 0, zoom: 1 });
    expect(resetView('globe', null, 30)).toEqual({ lon: 30, lat: 22, zoom: 1 });
  });
  it('pans a quarter of the frame per press', () => {
    expect(panStep('left', 800, 400)).toEqual([-200, 0]);
    expect(panStep('down', 800, 400)).toEqual([0, 100]);
  });
});
