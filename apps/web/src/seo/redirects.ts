/** Old-site paths that become static redirect stubs (routes.md · Redirects). */
export const SIMPLE_REDIRECTS: Record<string, string> = {
  reload: '/',
  mobile: '/',
  unsupported: '/',
  'relays/geography': '/relays/',
  'relays/isps': '/relays/?group=isp',
  'relays/software': '/software/',
  'relays/find': '/relays/',
}

/** njump target for an old `/note/<id>` path, or null. Validated: note1/nevent1 bech32 or 64-hex only. */
export function njumpTarget(id: unknown): string | null {
  if (typeof id !== 'string' || id.length > 512) return null
  return /^(?:note1|nevent1)[02-9ac-hj-np-z]+$/.test(id) || /^[0-9a-f]{64}$/.test(id)
    ? `https://njump.me/${id}`
    : null
}
