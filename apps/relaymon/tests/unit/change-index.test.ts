import { deepStrictEqual, ok } from "node:assert/strict";
import { matchFilter, verifyEvent } from "nostr-tools";
import { observeRelayInfo } from "../../src/delta/change-index.ts";
import { Kind1066 } from "../../src/delta/kind1066.ts";
import { detectDeltas } from "../../src/delta/detector.ts";
import type { RelayInfo } from "../../src/types/relay.ts";

const builder = new Kind1066("1".padStart(64, "0"));
const url = "wss://relay.example/";
const owner = "a".repeat(64);
const self = "b".repeat(64);
const check = (data: RelayInfo) => ({ data, duration: 10 });

Deno.test("one index tag per field covers replacements, additions and removals", () => {
  const before = {
    name: "Old",
    software: "relay-a",
    version: "1",
    pubkey: owner,
    supported_nips: [42, 9, 1, 1],
  };
  const after = {
    name: "New",
    software: "relay-b",
    version: "2",
    self,
    supported_nips: [50, 9, 7, 7],
  };
  const { changeTags } = observeRelayInfo(before, check(after));
  deepStrictEqual(changeTags, [
    ["C", "software", "relay-a", "relay-b"],
    ["C", "version", "1", "2"],
    ["C", "pubkey", owner, ""],
    ["C", "self", "", self],
    ["C", "nips", "[1,9,42]", "[7,9,50]"],
    ["C", "name", "Old", "New"],
  ]);
  deepStrictEqual(
    observeRelayInfo(after, check(before)).changeTags,
    changeTags.map(([c, field, from, to]) => [c, field, to, from]),
  );
  deepStrictEqual(before.supported_nips, [42, 9, 1, 1]);
});

Deno.test("an unusable check preserves the baseline and a first good one only seeds it", () => {
  const good = { name: "Relay", version: "1" };
  for (const previous of [undefined, {}, { error: "bad gateway" }]) {
    deepStrictEqual(observeRelayInfo(previous, check(good)), {
      info: good,
      changeTags: [],
    });
  }
  for (
    const failed of [
      undefined,
      check({}),
      check({ error: "service unavailable" }),
      check({ message: "gateway timeout" }),
      check({ name: false } as unknown as RelayInfo),
      check({ version: {} } as unknown as RelayInfo),
      check({ pubkey: "not-a-key" }),
      check({ name: " " }),
      check(null as unknown as RelayInfo),
      check([] as unknown as RelayInfo),
      { ...check({ version: "2" }), status: "error" },
      { ...check({ version: "2" }), error: new Error("timeout") },
    ]
  ) {
    deepStrictEqual(observeRelayInfo(good, failed), {
      info: good,
      changeTags: [],
    });
  }
});

Deno.test("bad fields leave valid neighbors and the next comparison intact", () => {
  const good = { name: "Original", version: "1", supported_nips: [1, 9] };
  const partial = {
    name: "Renamed",
    version: ["2"],
    supported_nips: [1, "bogus"],
  };
  const { info, changeTags } = observeRelayInfo(
    good,
    check(partial as unknown as RelayInfo),
  );
  deepStrictEqual(changeTags, [["C", "name", "Original", "Renamed"]]);
  deepStrictEqual(info, { ...good, name: "Renamed" });
  deepStrictEqual(partial.version, ["2"]);
  const nulls = { name: "Original", version: null, supported_nips: null };
  deepStrictEqual(
    observeRelayInfo(good, check(nulls as unknown as RelayInfo)),
    {
      info: good,
      changeTags: [],
    },
  );
  const recovered = { ...good, name: "Renamed", version: "2" };
  deepStrictEqual(observeRelayInfo(info, check(recovered)).changeTags, [
    ["C", "version", "1", "2"],
  ]);
});

Deno.test("metadata normalization ignores noise and invalid fields", () => {
  const before = { name: "Test Relay", pubkey: owner, supported_nips: [1, 7] };
  const noisy = {
    name: "  Test\n Relay ",
    pubkey: owner.toUpperCase(),
    supported_nips: ["07", 1, 7],
    limitation: { max_limit: 99 },
    stats: { count: 10 },
    "+version": "forged",
  } as unknown as RelayInfo;
  deepStrictEqual(observeRelayInfo(before, check(noisy)).changeTags, []);
  const malformed = {
    ...noisy,
    pubkey: "no key",
    self: "<bad>",
    version: { bogus: true },
    supported_nips: [-1, 3.14, 100000],
    name: "Valid change",
  } as unknown as RelayInfo;
  deepStrictEqual(observeRelayInfo(before, check(malformed)).changeTags, [
    ["C", "name", "Test Relay", "Valid change"],
  ]);
});

Deno.test("mixed NIP lists keep extension IDs in ordinary diffs and index numeric changes", () => {
  const document = (
    ...supported_nips: (string | number)[]
  ) => ({ name: "Relay", supported_nips } as RelayInfo);
  const previous = document("1", "9a", "BUD-00");
  const next = document("1", 42, "9a", "EC", "BUD-00");
  const { info, changeTags } = observeRelayInfo(previous, check(next));
  deepStrictEqual(changeTags, [["C", "nips", "[1]", "[1,42]"]]);
  deepStrictEqual(detectDeltas(previous, info), [
    { key: "+supported_nips", value: "42", type: "add" },
    { key: "+supported_nips", value: "EC", type: "add" },
  ]);
  const idsOnly = observeRelayInfo(next, check(document("1", 42)));
  deepStrictEqual(idsOnly.changeTags, []);
  deepStrictEqual(idsOnly.info, document("1", 42));
});

Deno.test("NIP list appearance and disappearance are set changes", () => {
  const before = { name: "Relay" };
  const after = { ...before, supported_nips: [11, 1] };
  deepStrictEqual(observeRelayInfo(before, check(after)).changeTags, [
    ["C", "nips", "[]", "[1,11]"],
  ]);
  deepStrictEqual(observeRelayInfo(after, check(before)).changeTags, [
    ["C", "nips", "[1,11]", "[]"],
  ]);
});

Deno.test("the 1024-byte cap counts the whole UTF-8 tag and keeps oversized changes queryable", () => {
  const tag = ["C", "name", "é", ""];
  const room = 1024 - new TextEncoder().encode(JSON.stringify(tag)).length;
  const name = "x".repeat(room);
  const previous = { name: "é" };
  deepStrictEqual(observeRelayInfo(previous, check({ name })).changeTags, [
    ["C", "name", "é", name],
  ]);
  const next = { name: name + "!" };
  const { changeTags } = observeRelayInfo(previous, check(next));
  const event = builder.generateEvent({
    url,
    online: true,
    deltas: detectDeltas(previous, next),
    changeTags,
  });
  deepStrictEqual(event.tags.slice(1, -1), [
    ["name", next.name],
    ["C", "name"],
  ]);
});

Deno.test("a NIP-01 filter matches any indexed field on the signed event", async () => {
  const before = { name: "Relay", version: "1" };
  const after = { name: "New", version: "2" };
  const data = {
    url,
    online: true,
    periods: ["6h", "1d"],
    deltas: detectDeltas(before, after),
    changeTags: observeRelayInfo(before, check(after)).changeTags,
  };
  const signed = await builder.generateAndSignEvent(
    data,
    "1".padStart(64, "0"),
  );
  const event = JSON.parse(JSON.stringify(signed));
  ok(verifyEvent(event));
  const filter = { kinds: [1066], authors: [event.pubkey], "#r": [url] };
  ok(matchFilter({ ...filter, "#C": ["self", "name"] }, event));
  ok(matchFilter({ ...filter, "#C": ["version"] }, event));
  ok(matchFilter({ ...filter, "#C": ["version"], "#T": ["1d"] }, event));
  ok(!matchFilter({ ...filter, "#C": ["2", "pubkey"] }, event));
  for (const status of [{ online: false }, { operationalStatus: "init" }]) {
    const skipped = builder.generateEvent({ ...data, ...status });
    ok(!skipped.tags.some(([key]) => key === "C"));
  }
});

Deno.test("raw NIP-11 keys cannot forge a signed change index or a second target", () => {
  for (
    const [before, after] of [
      [{ C: "test" }, { C: "version" }],
      [{ r: "old" }, { r: "wss://other.invalid" }],
      [{ O: "up" }, { O: "init" }],
      [{}, { C: "name" }],
      [{ C: "pubkey" }, {}],
    ]
  ) {
    const event = builder.generateEvent({
      url,
      online: true,
      deltas: detectDeltas(before, after),
    });
    deepStrictEqual(event.tags, [
      ["r", url],
      ["client", "@nostrwatch/relaymon"],
    ]);
  }
});
