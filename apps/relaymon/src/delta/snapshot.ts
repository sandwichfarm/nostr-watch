import type { DeltaState } from "../db/db.ts";
import type {
  CheckResult,
  DnsResult,
  GeoResult,
  RelayInfo,
} from "../types/relay.ts";

// DNS-over-HTTPS JSON record types for addresses (A and AAAA).
const ADDRESS_RECORD_TYPES = new Set([1, 28, "A", "AAAA"]);

export interface DeltaComparisonOptions {
  /** Compare resolved IP addresses (dns.ipv4, dns.ipv6, A/AAAA answers). */
  dnsAddresses?: boolean;
}

// Inline media stays in the local NIP-11 cache. Publishing it in reports or
// deltas can make relays reject otherwise valid monitoring events.
export function relayInfoForPublication(info: RelayInfo): RelayInfo {
  const published = { ...info };
  for (const field of ["icon", "banner"]) {
    const value = published[field];
    if (typeof value === "string" && /^\s*data:/i.test(value)) {
      delete published[field];
    }
  }
  return published;
}

function succeeded<T>(check: CheckResult<T> | undefined): check is CheckResult<T> {
  return !!check && !check.error &&
    (!check.status || check.status === "success");
}

function usableDns(check: CheckResult<DnsResult> | undefined): boolean {
  const data = check?.data;
  return succeeded(check) && !!data && typeof data === "object" &&
    !Array.isArray(data) && Object.keys(data).length > 0;
}

// The geo check reports success with an empty list when every lookup failed.
function usableGeo(check: CheckResult<GeoResult> | undefined): boolean {
  const data = check?.data as unknown;
  if (!succeeded(check) || !data || typeof data !== "object") return false;
  return Array.isArray(data)
    ? data.length > 0
    : Object.keys(data as object).length > 0;
}

/**
 * Select this check's DNS and geo observations, or keep the last good ones
 * when a lookup failed. A failed lookup is not evidence that the relay's
 * records went away, just as a failed NIP-11 fetch is not.
 */
export function observeDnsGeo(
  previous: Pick<DeltaState, "dns" | "geo"> | null | undefined,
  dns: CheckResult<DnsResult> | undefined,
  geo: CheckResult<GeoResult> | undefined,
): { dns?: DnsResult; geo?: GeoResult } {
  return {
    dns: usableDns(dns) ? dns!.data : previous?.dns,
    geo: usableGeo(geo) ? geo!.data : previous?.geo,
  };
}

function isAddressRecord(record: unknown): boolean {
  return !!record && typeof record === "object" &&
    ADDRESS_RECORD_TYPES.has((record as Record<string, unknown>).type as never);
}

function dnsForComparison(
  dns: DnsResult,
  options: DeltaComparisonOptions,
): Record<string, unknown> {
  const fields: Record<string, unknown> = { ...dns };
  if (options.dnsAddresses) return fields;
  // Relays behind rotating address pools resolve to a different subset of
  // addresses on most checks. Non-address records (CNAME, ...) still compare.
  delete fields.ipv4;
  delete fields.ipv6;
  if (Array.isArray(fields.Answer)) {
    fields.Answer = fields.Answer.filter((r) => !isAddressRecord(r));
    if ((fields.Answer as unknown[]).length === 0) delete fields.Answer;
  }
  return fields;
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value).sort().map((k) => [
      k,
      sortKeys((value as Record<string, unknown>)[k]),
    ]),
  );
}

// Geo entries are one per resolved address. Collapse identical locations and
// order them canonically, so the same set of places always gets the same keys.
function geoForComparison(geo: GeoResult): Record<string, unknown> {
  if (!Array.isArray(geo)) return { ...geo };
  const unique = new Map<string, unknown>();
  for (const entry of geo as unknown[]) {
    unique.set(JSON.stringify(sortKeys(entry)), entry);
  }
  return Object.fromEntries(
    [...unique.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([, entry], i) => [String(i), entry]),
  );
}

// Builds before the Kind30166 copy-and-slice fix stored padded arrays.
function withoutPadding(info: RelayInfo): RelayInfo {
  for (const key of ["kinds", "attributes"]) {
    const value = info[key];
    if (Array.isArray(value) && value.some((v) => v == null)) {
      info[key] = value.filter((v) => v != null);
    }
  }
  return info;
}

/**
 * Project a delta snapshot onto the flat fields the detector compares. Both
 * snapshots must go through this, including when a failed NIP-11 fetch leaves
 * only the independent DNS and geo observations to compare.
 */
export function forDeltaComparison(
  snapshot: DeltaState,
  compareInfo: boolean,
  options: DeltaComparisonOptions = {},
): RelayInfo {
  const fields: RelayInfo = compareInfo
    ? withoutPadding(relayInfoForPublication(snapshot.state ?? {}))
    : {};
  const sections = {
    dns: snapshot.dns ? dnsForComparison(snapshot.dns, options) : {},
    geo: snapshot.geo ? geoForComparison(snapshot.geo) : {},
  };
  for (const [prefix, section] of Object.entries(sections)) {
    for (const [key, value] of Object.entries(section)) {
      fields[`${prefix}.${key}`] = value;
    }
  }
  return fields;
}
