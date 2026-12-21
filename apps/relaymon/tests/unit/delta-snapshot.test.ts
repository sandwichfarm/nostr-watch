import { assertEquals } from "https://deno.land/std@0.218.2/assert/mod.ts";
import { detectDeltas } from "../../src/delta/detector.ts";
import { forDeltaComparison, observeDnsGeo } from "../../src/delta/snapshot.ts";
import type { DeltaState } from "../../src/db/db.ts";
import type { CheckResult, DnsResult, GeoResult } from "../../src/types/relay.ts";

const dns = (ips: string[], extra: Record<string, unknown>[] = []) =>
  ({
    Status: 0,
    Answer: [
      ...extra,
      ...ips.map((data) => ({ name: "relay.example.com", type: 1, TTL: 60, data })),
    ],
    ipv4: ips,
    ipv6: null,
  }) as DnsResult;

const place = (city: string) => ({ country: "Germany", city, isp: "Hetzner" });

const ok = <T>(data: T): CheckResult<T> => ({ data, duration: 10, status: "success" } as CheckResult<T>);

const state = (s: Partial<DeltaState>): DeltaState => ({ state: { name: "relay" }, ...s });

function diff(prev: DeltaState, curr: DeltaState, dnsAddresses = false) {
  return detectDeltas(
    forDeltaComparison(prev, true, { dnsAddresses }),
    forDeltaComparison(curr, true, { dnsAddresses }),
  );
}

Deno.test("observeDnsGeo: a failed DNS lookup keeps the last snapshot", () => {
  const last = state({ dns: dns(["1.1.1.1"]), geo: [place("Berlin")] as unknown as GeoResult });
  const failedDns = { data: null, duration: -1, status: "error", message: "No DNS Answer" } as unknown as CheckResult<DnsResult>;
  const emptyGeo = ok([] as unknown as GeoResult);

  const observed = observeDnsGeo(last, failedDns, emptyGeo);

  assertEquals(observed, { dns: last.dns, geo: last.geo });
  assertEquals(diff(last, state(observed)), []);
});

Deno.test("observeDnsGeo: missing results keep the last snapshot", () => {
  const last = state({ dns: dns(["1.1.1.1"]), geo: [place("Berlin")] as unknown as GeoResult });
  assertEquals(observeDnsGeo(last, undefined, undefined), { dns: last.dns, geo: last.geo });
});

Deno.test("observeDnsGeo: a good lookup replaces the snapshot", () => {
  const last = state({ dns: dns(["1.1.1.1"]) });
  const fresh = dns(["2.2.2.2"]);
  const geo = [place("Paris")] as unknown as GeoResult;
  assertEquals(observeDnsGeo(last, ok(fresh), ok(geo)), { dns: fresh, geo });
});

Deno.test("forDeltaComparison: round-robin address rotation produces no deltas by default", () => {
  const cname = { name: "relay.example.com", type: 5, TTL: 300, data: "lb.example.net." };
  const prev = state({ dns: dns(["10.0.0.1", "10.0.0.2"], [cname]), geo: [place("Berlin"), place("Berlin")] as unknown as GeoResult });
  const curr = state({ dns: dns(["10.0.0.3", "10.0.0.4"], [cname]), geo: [place("Berlin")] as unknown as GeoResult });

  assertEquals(diff(prev, curr), []);
});

Deno.test("forDeltaComparison: non-address DNS records still compare", () => {
  const prev = state({ dns: dns(["10.0.0.1"], [{ name: "relay.example.com", type: 5, TTL: 300, data: "a.example.net." }]) });
  const curr = state({ dns: dns(["10.0.0.1"], [{ name: "relay.example.com", type: 5, TTL: 300, data: "b.example.net." }]) });

  const keys = diff(prev, curr).map((d) => d.key).sort();
  assertEquals(keys, ["+dns.Answer", "-dns.Answer"]);
});

Deno.test("forDeltaComparison: dnsAddresses reports address changes", () => {
  const prev = state({ dns: dns(["10.0.0.1"]) });
  const curr = state({ dns: dns(["10.0.0.2"]) });

  const deltas = diff(prev, curr, true).filter((d) => d.key.endsWith("dns.ipv4"));
  assertEquals(deltas.map((d) => [d.key, d.value]).sort(), [["+dns.ipv4", "10.0.0.2"], ["-dns.ipv4", "10.0.0.1"]]);
});

Deno.test("forDeltaComparison: geo locations compare regardless of order", () => {
  const prev = state({ geo: [place("Berlin"), place("Paris")] as unknown as GeoResult });
  const curr = state({ geo: [place("Paris"), place("Berlin")] as unknown as GeoResult });
  assertEquals(diff(prev, curr), []);

  const moved = state({ geo: [place("Munich")] as unknown as GeoResult });
  assertEquals(diff(prev, moved).some((d) => d.key === "geo.0.city" && d.value === "Munich"), true);
});

Deno.test("forDeltaComparison: padding stored by older builds is ignored", () => {
  const prev = state({ state: { name: "relay", kinds: [1, 7, null, null], attributes: ["a", null] } as never });
  const curr = state({ state: { name: "relay", kinds: [1, 7], attributes: ["a"] } as never });
  assertEquals(diff(prev, curr), []);
});
