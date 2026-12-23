import { isLocalNetworkUrl } from '@nostrwatch/utils'

/** A public Lightning address from a kind 0 profile, never a URL or a path. */
export function lightningAddress(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 320) return null
  const parts = value.trim().split('@')
  if (parts.length !== 2) return null
  const [name, host] = parts
  if (!name || !/^[a-z0-9._+-]{1,64}$/i.test(name) || name === '.' || name === '..') return null
  if (!host || host.length > 253 || !/\.[a-z]{2,63}$/i.test(host)) return null
  if (!host.split('.').every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part))) return null
  if (isLocalNetworkUrl('https://' + host)) return null
  return name + '@' + host.toLowerCase()
}
