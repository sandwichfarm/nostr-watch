// Where a tooltip (or a group's list) goes beside a marker: above it, else below,
// else beside it on the roomier side, and always inside the frame, however
// small. A tip larger than the frame starts at its top left and is cut there
// (the CSS caps its size to the frame).

export interface Box {
  width: number;
  height: number;
}

export interface Placed {
  left: number;
  top: number;
  place: 'above' | 'below' | 'right' | 'left';
}

/** Space kept between a tip and the frame's edge, and between a tip and its marker. */
export const EDGE = 4;
export const GAP = 12;

const clamp = (value: number, size: number, room: number) => Math.max(EDGE, Math.min(room - size - EDGE, value));

/** The tip's top left (CSS px in the frame) for a marker at `at`. */
export function placeTip(at: { x: number; y: number }, tip: Box, frame: Box): Placed {
  const left = clamp(at.x - tip.width / 2, tip.width, frame.width);
  if (at.y - GAP - tip.height >= EDGE) return { left, top: at.y - GAP - tip.height, place: 'above' };
  if (at.y + GAP + tip.height <= frame.height - EDGE) return { left, top: at.y + GAP, place: 'below' };
  // a short frame: beside the marker, on the side with more room
  const right = at.x <= frame.width / 2;
  const x = right ? at.x + GAP : at.x - GAP - tip.width;
  return { left: clamp(x, tip.width, frame.width), top: clamp(at.y - tip.height / 2, tip.height, frame.height), place: right ? 'right' : 'left' };
}
