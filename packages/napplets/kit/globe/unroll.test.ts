import { describe, expect, it } from 'vitest';
import { arcPoints, toVector } from './model.ts';
import { contain, cover, panLimit, placeOf, reach, repeats, toPlace, turn, unroll } from './unroll.ts';

const near = (a: readonly number[], b: readonly number[], digits = 5) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], digits));

describe('unrolling the globe', () => {
  it('is the sphere when not unrolled', () => {
    for (const at of [[0, 0], [52, 21], [-170, -80], [179, 60]] as [number, number][]) {
      const [lon, lat] = placeOf(at);
      near(unroll(lon, lat, 1, 0).at, toVector(at));
      near(unroll(lon, lat, 1.2, 0).at, toVector(at).map((x) => x * 1.2));
    }
  });
  it('is the equirectangular sheet, facing the viewer, when unrolled', () => {
    for (const at of [[0, 0], [120, 45], [-179, -89]] as [number, number][]) {
      const [lon, lat] = placeOf(at);
      const { at: p, normal } = unroll(lon, lat, 1, 1);
      near(p, [lon, lat, 1], 1);
      near(normal, [0, 0, 1], 1);
    }
  });
  it('keeps the centre of the view where it is all the way', () => {
    for (const f of [0, 0.25, 0.5, 0.75, 1]) near(unroll(0, 0, 1, f).at, [0, 0, 1]);
  });
  it('keeps the equator\'s length all the way: it bends, it does not stretch', () => {
    for (const f of [0, 0.3, 0.6, 1]) {
      let length = 0;
      for (let i = 0; i < 720; i++) {
        const a = unroll((i / 720) * Math.PI, 0, 1, f).at;
        const b = unroll(((i + 1) / 720) * Math.PI, 0, 1, f).at;
        length += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      }
      expect(length).toBeCloseTo(Math.PI, 3);
    }
  });
  it('reads a point in space back as a place, lift and all', () => {
    near(toPlace(toVector([100, -30])), placeOf([100, -30]));
    const arc = arcPoints([0, 0], [90, 0], 2).map(toPlace);
    near(arc[1], [Math.PI / 4, 0, 1.28]);
  });
  it('turns the short way round', () => {
    expect(turn(Math.PI * 1.5)).toBeCloseTo(-Math.PI / 2);
    expect(turn(-Math.PI * 1.5)).toBeCloseTo(Math.PI / 2);
  });
});

describe('the flat map', () => {
  const SIZES = [[200, 160], [320, 560], [900, 600], [1600, 1000], [1200, 300]] as const;
  it('covers every frame, and exactly fits it one way', () => {
    for (const [w, h] of SIZES) {
      const scale = cover(w, h);
      const [over, under] = [2 * Math.PI * scale - w, Math.PI * scale - h];
      expect(Math.min(over, under)).toBeCloseTo(0);
      expect(Math.max(over, under)).toBeGreaterThanOrEqual(0);
    }
  });
  it('stops with a pole at the frame\'s edge, at any zoom', () => {
    for (const [w, h] of SIZES) {
      for (const zoom of [1, 1.7, 6]) {
        const half = (h / 2 / (cover(w, h) * zoom)) * (180 / Math.PI);
        expect(panLimit(w, h, zoom) + half).toBeCloseTo(90);
      }
    }
    // as tall as the world: it does not move up or down
    expect(panLimit(900, 600, 1)).toBeCloseTo(0);
  });
  it('shows a box whole at any aspect', () => {
    for (const [w, h] of SIZES) {
      // a 60° × 30° box: its zoom is 6
      const scale = cover(w, h) * 6 * contain(w, h);
      expect((Math.PI / 3) * scale).toBeLessThanOrEqual(w + 1e-6);
      expect((Math.PI / 6) * scale).toBeLessThanOrEqual(h + 1e-6);
    }
  });
  it('repeats a place in every world in sight, and once on the globe', () => {
    expect(repeats(0.5, reach(0))).toEqual([0.5]);
    const flat = repeats(0.5, reach(1));
    expect(flat).toHaveLength(3);
    near(flat, [0.5 - 2 * Math.PI, 0.5, 0.5 + 2 * Math.PI]);
    // just past one side is just inside the other
    near(repeats(Math.PI + 0.1, Math.PI), [0.1 - Math.PI]);
  });
  it('lays an arc on the places it passes, so it leaves one side where it enters the other', () => {
    expect(unroll(3, 1, 1.28, 1).at.slice(0, 2)).toEqual([3, 1]);
    expect(unroll(3, 1, 1.28, 1).at[2]).toBeLessThan(1.01);
  });
  it('closes behind the globe all the way, so no edge opens', () => {
    for (const f of [0, 0.2, 0.5, 0.65]) {
      const [x, , z] = unroll(reach(f), 0, 1, f).at;
      expect(x).toBeCloseTo(0);
      expect(z).toBeCloseTo(1 - 2 / (1 - f));
    }
  });
});
