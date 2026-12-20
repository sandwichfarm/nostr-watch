import type { CheckResult, RelayInfo } from "../types/relay.ts";

// Only tag[1] is indexed by NIP-01 relays. Keep these names stable for #C.
const FIELDS = [
  "software",
  "version",
  "pubkey",
  "self",
  "nips",
  "name",
] as const;
type Field = typeof FIELDS[number];
export type ChangeTag = ["C", Field] | ["C", Field, string, string];

const encoder = new TextEncoder();
const MAX_TAG_BYTES = 1024;
const TEXT_FIELDS = [
  "description",
  "contact",
  "icon",
  "banner",
  "posting_policy",
  "payments_url",
  "terms_of_service",
  "privacy_policy",
];

function sourceKey(field: Field): string {
  return field === "nips" ? "supported_nips" : field;
}

// A successful HTTP response can still be an empty object or a gateway error.
// Old SQLite rows can also contain {} from a failed fetch.
function isDocument(info: RelayInfo | undefined): info is RelayInfo {
  if (!info || typeof info !== "object" || Array.isArray(info) || info.error) {
    return false;
  }
  return FIELDS.some((field) =>
    info[sourceKey(field)] != null && value(info, field)
  ) ||
    TEXT_FIELDS.some((key) =>
      typeof info[key] === "string" && info[key].trim()
    ) ||
    ["retention", "relay_countries", "language_tags", "tags"].some((key) =>
      Array.isArray(info[key])
    ) ||
    [info.limitation, info.fees].some((v) =>
      v && typeof v === "object" && !Array.isArray(v)
    );
}

// Absence in a usable document is meaningful. Malformed values are unknown.
function value(info: RelayInfo, field: Field): string | undefined {
  const raw = info[sourceKey(field)];
  if (raw === undefined) return field === "nips" ? "[]" : "";
  if (field === "nips") {
    if (!Array.isArray(raw)) return undefined;
    const nips = new Set<number>();
    for (const item of raw) {
      const n = typeof item === "string" && /^\d{1,5}$/.test(item)
        ? Number(item)
        : item;
      // Some relays advertise IDs like 9a, EC and BUD-00 alongside numbers.
      // Keep those in the raw delta, outside the numeric set clients query.
      if (typeof n === "string" && /^(?:[\da-f]{2}|BUD-\d{2})$/i.test(n)) {
        continue;
      }
      if (
        typeof n !== "number" || !Number.isInteger(n) || n < 0 || n >= 100000
      ) {
        return undefined;
      }
      nips.add(n);
    }
    return JSON.stringify([...nips].sort((a, b) => a - b));
  }
  if (typeof raw !== "string") return undefined;
  const text = raw.trim().replace(/\s+/g, " ");
  if (text && (field === "pubkey" || field === "self")) {
    return /^[0-9a-f]{64}$/i.test(text) ? text.toLowerCase() : undefined;
  }
  return text;
}

/** Select the NIP-11 baseline independently of this check's RTT, DNS and geo. */
export function observeRelayInfo(
  previous: RelayInfo | undefined,
  check: CheckResult<RelayInfo> | undefined,
): { info: RelayInfo; changeTags: ChangeTag[] } {
  const changeTags: ChangeTag[] = [];
  if (
    !check || check.error || (check.status && check.status !== "success") ||
    !isDocument(check.data)
  ) {
    return { info: previous ?? {}, changeTags };
  }
  let info = check.data;
  if (!isDocument(previous)) return { info, changeTags };

  // Compare the actual fields, never tag names from the generic delta flattener.
  for (const field of FIELDS) {
    const before = value(previous, field);
    const after = value(info, field);
    if (after === undefined) {
      // A malformed field must not erase a good value for the next check.
      // Keep the original result intact for the local cache and kind 30166.
      if (info === check.data) info = { ...info };
      const key = sourceKey(field);
      if (Object.hasOwn(previous, key)) info[key] = previous[key];
      else delete info[key];
      continue;
    }
    if (before === undefined || before === after) continue;

    const tag: ChangeTag = ["C", field, before, after];
    // Oversized pairs still match #C. The ordinary delta carries the detail.
    changeTags.push(
      before.length + after.length <= MAX_TAG_BYTES &&
        encoder.encode(JSON.stringify(tag)).length <= MAX_TAG_BYTES
        ? tag
        : ["C", field],
    );
  }
  return { info, changeTags };
}
