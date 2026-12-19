// Fallback hue for UI previews only. The canonical per-relay colour (parity with apps/gui pastelPairFromString)
// lives in src/domain/colors.ts; pages pass that hue into Identicon via the `hue` prop.
export function hueFromString(input: string): number {
  let hash = 0
  for (let i = 0; i < input.length; i++) hash = (input.charCodeAt(i) + ((hash << 5) - hash)) | 0
  return Math.abs(hash) % 360
}
