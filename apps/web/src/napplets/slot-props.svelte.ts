// A mounted slot's props as state, so the page can change one while it's mounted (mount.ts › onPlaces).
export function slotProps<T extends Record<string, unknown>>(initial: T): T {
  const props = $state(initial)
  return props
}
