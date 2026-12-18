import { describe, expect, it } from 'vitest';
import { arcPoints, toVector } from './model.ts';
import { placeOf, toPlace, turn, unroll } from './unroll.ts';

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
