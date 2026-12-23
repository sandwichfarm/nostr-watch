/** A hue (0–359) from the first 8 bytes of a hex pubkey. */
export function hueOf(hex: string): number {
  let hue = 0;
  for (let i = 0; i < 8; i++) hue = (hue * 31 + (parseInt(hex.slice(i * 2, i * 2 + 2), 16) || 0)) % 360;
  return hue;
}
