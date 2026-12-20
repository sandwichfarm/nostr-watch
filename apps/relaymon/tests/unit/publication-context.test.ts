import type { Event as SignedEvent } from "nostr-tools";
import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert";
import { Publisher } from "../../../../internal/publisher/src/Publisher.ts";
import {
  db,
  getLastDeltaState,
  getRelayInfo,
  initializeDB,
  isDeletionPublished,
  storeRelayInfo,
} from "../../src/db/db.ts";
import {
  deleteRelayCheckEvent,
  setDeletionPublishSuppressed,
} from "../../src/utils/deletion.ts";
import { maybeAnnounce } from "../../src/utils/announce.ts";
import {
  createInfoHash,
  reevaluateAllDeduplication,
  relayHostnameDedup,
  relayListHostnameDedup,
  setConfig,
} from "../../src/utils/hostnames.ts";
import {
  drainRemediationDeletionQueue,
  rerunDedupForAllRowsMigration,
} from "../../src/utils/remediation.ts";
import { rules } from "../../src/utils/dedup-overrides/index.ts";
import { IgnoreListSync } from "../../src/utils/IgnoreListSync.ts";
import { Worker } from "../../src/core/worker.ts";
import { runDaemon } from "../../src/core/daemon.ts";
import type { PublicationContext } from "../../src/utils/publishTransport.ts";
import type { QueueManager } from "../../src/utils/queueManager.ts";
import type { Config } from "../../src/types/config.ts";
import type { RelayCheckResult } from "../../src/types/relay.ts";
import { mockConfig, mockRelayResult } from "../helpers/fixtures.ts";

const key = "1".padStart(64, "0");
const target = "wss://publish.invalid";
const config = (): Config => ({
  ...structuredClone(mockConfig),
  publisher: {
    relays: [target],
    retry: { maxRetries: 0, initialBackoffMs: 1 },
    transport: { mode: "per-relay-process" },
  },
  monitor: { info: { name: "fixture" } },
  announce: { userMetaRelays: ["wss://metadata.invalid"] },
} as Config);
function context(
  onPublish: (event: SignedEvent, relay: string) => Promise<unknown> = () =>
    Promise.resolve("ACK"),
) {
  const events: Array<{ event: SignedEvent; relay: string }> = [];
  const stops: Array<() => void> = [];
  let leases = 0;
  const ctx = {
    stopping: false,
    onStop: (f: () => void) => stops.push(f),
    onDrain: () => {},
    publisherFactory: (key: string, relays: string[]) => {
      leases++;
      return new Publisher(key, relays, {
        transport: {
          publish: (relay, event) => {
            events.push({ event, relay });
            return onPublish(event, relay);
          },
          release: () => {
            leases--;
          },
        },
      });
    },
  };
  return {
    ctx: ctx as unknown as PublicationContext,
    state: ctx,
    events,
    stops,
    leases: () => leases,
  };
}
function seed(url: string, online = 1) {
  db.query(
    "INSERT OR REPLACE INTO relay_status (url, checked_at, network, ignore, online, retries) VALUES (?, 0, 'clearnet', 1, ?, 0)",
    [url, online],
  );
}
function reset() {
  db.query("DELETE FROM relay_status");
  db.query("DELETE FROM relay_info");
  db.query("DELETE FROM remediation_deletion_queue");
}
initializeDB(":memory:", false);
setDeletionPublishSuppressed(false);

Deno.test("every opt-in wrapper rejects missing context before signing, dispatch or cold DB mutation", async () => {
  const c = config();
  setConfig(c);
  await rejects(
    deleteRelayCheckEvent("wss://guard.invalid", "test", c),
    /runtime context/,
  );
  await rejects(maybeAnnounce(c), /runtime context/);
  throws(() => new IgnoreListSync(c, []), /runtime context/);
  throws(() => new Worker("fixture", {} as QueueManager, c), /runtime context/);
  await rejects(runDaemon(c), /runtime context/);
  throws(() => drainRemediationDeletionQueue(c), /runtime context/);
  await rejects(rerunDedupForAllRowsMigration(), /runtime context/);
  await rejects(relayHostnameDedup({} as RelayCheckResult), /runtime context/);
  await rejects(relayListHostnameDedup([]), /runtime context/);
  await rejects(reevaluateAllDeduplication(), /runtime context/);
  setConfig(mockConfig as Config);
});

for (const queued of [false, true]) {
  Deno.test(`kind5 ${queued ? "queued" : "direct"} markers require injected ACK and failure remains eligible`, async () => {
    reset();
    const c = config();
    const url = `wss://deletion-${queued}.invalid/`;
    seed(url);
    Deno.env.set("RELAYMON_NSEC", key);
    let success = false;
    const fake = context(() =>
      success
        ? Promise.resolve("ACK")
        : Promise.reject(new Error("negative ACK"))
    );
    const jobs: Array<() => Promise<void>> = [];
    const queue = queued
      ? {
        addPublishJob: (job: () => Promise<void>) => jobs.push(job),
      } as unknown as QueueManager
      : undefined;
    try {
      const first = await deleteRelayCheckEvent(
        url,
        "fixture",
        c,
        queue,
        fake.ctx,
      );
      if (queued) {
        strictEqual(first, true);
        await rejects(jobs.shift()!());
      } else strictEqual(first, false);
      strictEqual(isDeletionPublished(url), false);
      success = true;
      await deleteRelayCheckEvent(url, "fixture", c, queue, fake.ctx);
      if (queued) await jobs.shift()!();
      strictEqual(isDeletionPublished(url), true);
      strictEqual(fake.events.length, 2);
      strictEqual(fake.leases(), 0);
      ok(fake.events.every(({ event }) => event.kind === 5 && event.sig));
    } finally {
      Deno.env.delete("RELAYMON_NSEC");
    }
  });
}

Deno.test("cold remediation drains use the factory and stop between durable rows", async () => {
  reset();
  Deno.env.set("RELAYMON_NSEC", key);
  const c = config();
  for (
    const url of ["wss://cold-first.invalid/", "wss://cold-second.invalid/"]
  ) {
    seed(url);
    db.query(
      "INSERT INTO remediation_deletion_queue (url, reason, queued_at, attempts) VALUES (?, 'fixture', 0, 0)",
      [url],
    );
  }
  const fake = context(() => {
    fake.state.stopping = true;
    return Promise.resolve("ACK");
  });
  try {
    await drainRemediationDeletionQueue(c, fake.ctx);
    strictEqual(isDeletionPublished("wss://cold-first.invalid/"), true);
    strictEqual(isDeletionPublished("wss://cold-second.invalid/"), false);
    deepStrictEqual(
      db.query("SELECT url, attempts FROM remediation_deletion_queue"),
      [["wss://cold-second.invalid/", 0]],
    );
    strictEqual(fake.events.length, 1);
    strictEqual(fake.leases(), 0);
  } finally {
    Deno.env.delete("RELAYMON_NSEC");
  }
});

function enqueue(url: string) {
  db.query(
    "INSERT INTO remediation_deletion_queue (url, reason, queued_at, attempts) VALUES (?, 'fixture', 0, 0)",
    [url],
  );
}

Deno.test("remediation drain prunes durably published rows without sends or throttle", async () => {
  reset();
  Deno.env.set("RELAYMON_NSEC", key);
  const c = config();
  for (let i = 0; i < 25; i++) {
    const url = `wss://acked-${i}.invalid/`;
    seed(url);
    db.query(
      "UPDATE relay_status SET deletion_published_at = 1 WHERE url = ?",
      [url],
    );
    enqueue(url);
  }
  seed("wss://unsent.invalid/");
  enqueue("wss://unsent.invalid/");
  // Hard-deleted rows have no relay_status row and must still be sent.
  enqueue("wss://hard-deleted.invalid/");
  const fake = context();
  try {
    const started = Date.now();
    await drainRemediationDeletionQueue(c, fake.ctx);
    const elapsed = Date.now() - started;
    deepStrictEqual(db.query("SELECT url FROM remediation_deletion_queue"), []);
    deepStrictEqual(
      fake.events.map(({ event }) =>
        event.tags.find((t) => t[0] === "a")?.[1].split(":").slice(2).join(":")
      ).sort(),
      ["wss://hard-deleted.invalid/", "wss://unsent.invalid/"],
      "only rows without a durable ACK are sent",
    );
    // Skipped rows must not pay the per-send throttle.
    ok(elapsed < 2000, `drain took ${elapsed}ms`);
    strictEqual(fake.leases(), 0);
  } finally {
    Deno.env.delete("RELAYMON_NSEC");
  }
});

Deno.test("remediation drain is paced by first ACK, not the slowest relay, within a bounded window", async () => {
  reset();
  Deno.env.set("RELAYMON_NSEC", key);
  const fast = "wss://fast.invalid";
  const slow = "wss://slow.invalid";
  const c = config();
  c.publisher.relays = [fast, slow];
  // Window = floor(4 / 2) = 2 unsettled deletions.
  c.publisher.transport = {
    ...c.publisher.transport!,
    maxPendingPerRelay: 4,
  };
  const urls = [1, 2, 3, 4].map((n) => `wss://row-${n}.invalid/`);
  for (const url of urls) {
    seed(url);
    enqueue(url);
  }
  const slowAcks: Array<() => void> = [];
  const fake = context((_event, relay) =>
    relay.startsWith(slow)
      ? new Promise((resolve) => slowAcks.push(() => resolve("ACK")))
      : Promise.resolve("ACK")
  );
  let finished = false;
  const drain = drainRemediationDeletionQueue(c, fake.ctx).then(() => {
    finished = true;
  });
  try {
    const waitFor = async (cond: () => boolean, what: string) => {
      const deadline = Date.now() + 3000;
      while (!cond()) {
        if (Date.now() > deadline) throw new Error(`timed out: ${what}`);
        await new Promise((r) => setTimeout(r, 10));
      }
    };
    // Two rows are recorded on the fast relay's ACK while the slow relay
    // still holds both attempts.
    await waitFor(() => isDeletionPublished(urls[1]), "second row ACK");
    await new Promise((r) => setTimeout(r, 400));
    strictEqual(isDeletionPublished(urls[0]), true);
    strictEqual(isDeletionPublished(urls[2]), false, "window bounds admission");
    strictEqual(slowAcks.length, 2);
    strictEqual(fake.leases(), 2);
    strictEqual(finished, false);
    // Settling the slow relay reopens the window; the drain awaits every lease.
    const release = async () => {
      while (!finished) {
        slowAcks.splice(0).forEach((ack) => ack());
        await new Promise((r) => setTimeout(r, 10));
      }
    };
    await Promise.all([drain, release()]);
    for (const url of urls) strictEqual(isDeletionPublished(url), true);
    deepStrictEqual(db.query("SELECT url FROM remediation_deletion_queue"), []);
    strictEqual(fake.leases(), 0);
    strictEqual(fake.events.filter(({ relay }) => relay.startsWith(slow)).length, 4);
  } finally {
    slowAcks.splice(0).forEach((ack) => ack());
    await drain;
    Deno.env.delete("RELAYMON_NSEC");
  }
});

for (
  const branch of [
    "override",
    "nip11-root",
    "nip11-shorter",
    "defensive",
    "general",
  ] as const
) {
  Deno.test(`dedup ${branch} deletion uses the injected factory and ACK marker`, async () => {
    reset();
    const c = config();
    setConfig(c);
    Deno.env.set("RELAYMON_NSEC", key);
    const fake = context();
    const host = `${branch}.invalid`;
    const url = `wss://${host}/long/path`;
    seed(url);
    const info = {
      name: `same-${branch}`,
      supported_nips: [1, 11],
      software: "fixture",
    };
    const result = {
      url,
      hostname: host,
      protocol: "wss:",
      online: true,
      ignore: false,
      info: { data: {} },
    } as RelayCheckResult;
    let onlineUrls: string[] = [];
    if (branch === "override") {
      rules.unshift({
        name: "fixture-deny",
        action: "deny",
        reason: "fixture override",
        test: (u) => u.hostname === host,
      });
    } else {
      const sibling = branch === "nip11-shorter"
        ? `wss://${host}/a`
        : `wss://${host}/`;
      seed(sibling, branch === "defensive" ? 0 : 1);
      if (branch.startsWith("nip11")) {
        storeRelayInfo(sibling, info, createInfoHash(info));
        result.info = { data: info } as RelayCheckResult["info"];
      }
      if (branch === "general") {
        result.url = `wss://${host}/${"a".repeat(64)}`;
        seed(result.url);
      }
      onlineUrls = branch === "defensive" ? [] : [sibling];
    }
    try {
      const value = await relayHostnameDedup(result, {
        onlineUrls,
        publication: fake.ctx,
      });
      strictEqual(value.ignore, true);
      strictEqual(fake.events.length, 1);
      strictEqual(fake.events[0].event.kind, 5);
      strictEqual(isDeletionPublished(result.url), true);
      strictEqual(fake.leases(), 0);
    } finally {
      if (branch === "override") rules.shift();
      setConfig(mockConfig as Config);
      Deno.env.delete("RELAYMON_NSEC");
    }
  });
}

Deno.test("enabled opt-in kind10006 keeps dirty state on all-fail and clears only after ACK", async () => {
  reset();
  const c = config();
  c.relaymon.ignorelist = {
    enabled: true,
    relays: [target],
    pubkeys: [],
    interval: "24h",
    deletion_interval: "24h",
  };
  let succeed = false;
  const fake = context(() =>
    succeed ? Promise.resolve("ACK") : Promise.reject(new Error("negative ACK"))
  );
  const sync = new IgnoreListSync(c, [], fake.ctx);
  sync.addToIgnoreList("wss://ignored.invalid/", "fixture");
  await rejects(sync.publish(key), /All promises/);
  strictEqual(
    (sync as unknown as { localIgnoreListChanged: boolean })
      .localIgnoreListChanged,
    true,
  );
  succeed = true;
  await sync.publish(key);
  strictEqual(
    (sync as unknown as { localIgnoreListChanged: boolean })
      .localIgnoreListChanged,
    false,
  );
  deepStrictEqual(fake.events.map(({ event }) => event.kind), [10006, 10006]);
  strictEqual(fake.leases(), 0);
  sync.close();
  c.relaymon.ignorelist.enabled = false;
  const disabled = new IgnoreListSync(c, [], fake.ctx);
  disabled.addToIgnoreList("wss://another.invalid/");
  await disabled.publish(key);
  strictEqual(fake.events.length, 2);
  disabled.close();
});

Deno.test("announcement real wrapper uses injected monitor/metadata destinations for every required kind", async () => {
  Deno.env.set("RELAYMON_NSEC", key);
  const c = config();
  const fake = context();
  try {
    await maybeAnnounce(c, undefined, fake.ctx);
    const routes = fake.events.map(({ event, relay }) => [event.kind, relay]);
    ok(
      routes.some(([kind, r]) =>
        kind === 10166 && r === "wss://publish.invalid/"
      ),
    );
    ok(
      routes.some(([kind, r]) =>
        kind === 10166 && r === "wss://metadata.invalid/"
      ),
    );
    ok(
      routes.some(([kind, r]) => kind === 0 && r === "wss://metadata.invalid/"),
    );
    ok(
      routes.some(([kind, r]) =>
        kind === 10002 && r === "wss://metadata.invalid/"
      ),
    );
    strictEqual(fake.leases(), 0);
  } finally {
    Deno.env.delete("RELAYMON_NSEC");
  }
});

Deno.test("worker normal and TRA publishers share the injected boundary and stop retry/TRA admission", async () => {
  const { getPublicKey } = await import("nostr-tools");
  reset();
  Deno.env.set("RELAYMON_NSEC", key);
  const c = config();
  c.publisher.retry = { maxRetries: 1, initialBackoffMs: 1 };
  c.relaymon.trustedRelayAssertions = {
    enabled: true,
    relays: ["wss://tra.invalid"],
    min_observations: 1,
    material_change_threshold: 3,
    publish_unreachable: true,
  };
  const fake = context(() => Promise.reject(new Error("negative ACK")));
  const jobs: Array<() => Promise<void>> = [];
  const queue = {
    addPublishJob: (job: () => Promise<void>) => jobs.push(job),
  } as unknown as QueueManager;
  const worker = new Worker(
    getPublicKey(new Uint8Array(32).fill(0).map((_, i) => i === 31 ? 1 : 0)),
    queue,
    c,
    undefined,
    fake.ctx,
  );
  const result = {
    url: "wss://observed.invalid/",
    hostname: "observed.invalid",
    protocol: "wss:",
    network: "clearnet",
    checked_at: 1,
    online: true,
    ignore: false,
    parent: "",
    open: { data: true, duration: 1 },
    read: { data: true, duration: 1 },
    info: { data: { supported_nips: [1, 11] } },
  } as RelayCheckResult;
  try {
    worker.publishResult(result);
    await rejects(jobs.shift()!());
    await worker.publishTrustedRelayAssertion(result);
    await rejects(jobs.shift()!());
    strictEqual(fake.events[0].event.kind, 30166);
    strictEqual(fake.events[0].relay, "wss://publish.invalid/");
    strictEqual(fake.events[1].event.kind, 30385);
    strictEqual(fake.events[1].relay, "wss://tra.invalid/");
    fake.state.stopping = true;
    for (const stop of fake.stops) stop();
    worker.enqueueTrustedRelayObservation(result);
    await worker.drainPublicationWork();
    await new Promise((resolve) => setTimeout(resolve, 5));
    strictEqual(jobs.length, 0);
    strictEqual(
      (worker as unknown as { traQueue: unknown[] }).traQueue.length,
      0,
    );
  } finally {
    for (const stop of fake.stops) stop();
    await worker.closePublishers();
    Deno.env.delete("RELAYMON_NSEC");
    setConfig(mockConfig as Config);
  }
});

Deno.test("worker excludes inline media from signed reports and both sides of delta comparison", async () => {
  const { getPublicKey, verifyEvent } = await import("nostr-tools");
  const { hexToBytes } = await import("@noble/hashes/utils");
  reset();
  Deno.env.set("RELAYMON_NSEC", key);
  const c = config();
  c.relaymon.delta = {
    enabled: true,
    periods: { enabled: true, definitions: ["1d"] },
  };
  const encoder = new TextEncoder();
  const fake = context((event) => {
    const frame = JSON.stringify(["EVENT", event]);
    ok(verifyEvent(JSON.parse(frame)[1]), "the receiver verifies the signed wire event");
    if (encoder.encode(frame).byteLength > 65_536) {
      return Promise.reject(new Error("event too large"));
    }
    return Promise.resolve("ACK");
  });
  const jobs: Array<() => Promise<void>> = [];
  const queue = {
    addPublishJob: (job: () => Promise<void>) => jobs.push(job),
  } as unknown as QueueManager;
  const worker = new Worker(
    getPublicKey(hexToBytes(key)),
    queue,
    c,
    undefined,
    fake.ctx,
  );
  const inlineIcon = `data:image/png;base64,${"a".repeat(86_976)}`;
  const inlineBanner = "  DATA:image/svg+xml,%3Csvg%2F%3E";
  const mediaUrl = "https://observed.invalid/relay.png";
  const rawInfo = {
    name: "Fixture",
    software: "relay",
    icon: inlineIcon,
    banner: inlineBanner,
  };
  const result: RelayCheckResult = {
    url: "wss://inline-media-observed.invalid/",
    hostname: "inline-media-observed.invalid",
    protocol: "wss:",
    network: "clearnet",
    checked_at: 1,
    online: true,
    ignore: false,
    parent: "",
    open: { data: true, duration: 42 },
    info: { data: rawInfo, duration: 2 },
  };
  const runJobs = () => Promise.all(jobs.splice(0).map((job) => job()));
  try {
    storeRelayInfo(result.url, rawInfo, "fixture-hash");
    await worker.publishResult(result);
    await worker.publishDeltaEvent(result.url, result, "init", true);
    await runJobs();

    const report = fake.events.find(({ event }) => event.kind === 30166)!.event;
    deepStrictEqual(JSON.parse(report.content), { name: "Fixture", software: "relay" });
    ok(report.tags.some(([name, value]) => name === "d" && value === result.url));
    ok(report.tags.some(([name, value]) => name === "rtt-open" && value === "42"));
    const first = fake.events.find(({ event }) => event.kind === 1066)!.event;
    deepStrictEqual(first.tags, [
      ["r", result.url],
      ["O", "init"],
      ["T", "1d"],
      ["rtt-open", "42"],
      ["+name", "Fixture"],
      ["+software", "relay"],
      ["client", "@nostrwatch/relaymon"],
    ]);
    ok(fake.events.some(({ event }) => event.kind === 20166));
    deepStrictEqual(getRelayInfo(result.url)?.info, rawInfo);
    deepStrictEqual(getLastDeltaState(result.url)?.state, rawInfo);
    strictEqual(rawInfo.icon, inlineIcon);
    strictEqual(rawInfo.banner, inlineBanner);

    const next = {
      ...result,
      info: { data: { name: "Renamed", software: "relay", banner: mediaUrl }, duration: 2 },
    };
    await worker.publishResult(next);
    await worker.publishDeltaEvent(next.url, next, undefined, true);
    await runJobs();
    const nextReport = fake.events.filter(({ event }) => event.kind === 30166)
      .at(-1)!.event;
    const nextDelta = fake.events.filter(({ event }) => event.kind === 1066)
      .at(-1)!.event;
    deepStrictEqual(JSON.parse(nextReport.content), next.info.data);
    deepStrictEqual(nextDelta.tags, [
      ["r", result.url],
      ["rtt-open", "42"],
      ["name", "Renamed"],
      ["+banner", mediaUrl],
      ["C", "name", "Fixture", "Renamed"],
      ["client", "@nostrwatch/relaymon"],
    ]);
  } finally {
    for (const stop of fake.stops) stop();
    await worker.closePublishers();
    Deno.env.delete("RELAYMON_NSEC");
    setConfig(config());
  }
});

Deno.test("signed 1066 changes survive info outages, worker restart and a failed ACK", async () => {
  const { getPublicKey, verifyEvent } = await import("nostr-tools");
  const { hexToBytes } = await import("@noble/hashes/utils");
  reset();
  Deno.env.set("RELAYMON_NSEC", key);
  const c = config();
  c.relaymon.delta = { enabled: true };
  c.publisher.retry = { maxRetries: 1, initialBackoffMs: 1 };
  let rejectNext = false;
  const fake = context((event) => {
    ok(verifyEvent(JSON.parse(JSON.stringify(event))));
    if (rejectNext) {
      rejectNext = false;
      return Promise.reject(new Error("lost ACK"));
    }
    return Promise.resolve("ACK");
  });
  const jobs: Array<() => Promise<void>> = [];
  const retry = Promise.withResolvers<() => Promise<void>>();
  const queue = {
    addPublishJob(
      job: () => Promise<void>,
      options: { isRetry: boolean; category: string },
    ) {
      strictEqual(options.category, "delta");
      if (options.isRetry) retry.resolve(job);
      else jobs.push(job);
    },
  } as unknown as QueueManager;
  const start = () =>
    new Worker(getPublicKey(hexToBytes(key)), queue, c, undefined, fake.ctx);
  let worker = start();
  const url = "wss://metadata.invalid";
  const info = { name: "Fixture", version: "1", supported_nips: [9, 1] };
  const result = {
    ...mockRelayResult,
    url,
    hostname: "metadata.invalid",
    info: { data: info, duration: 2, status: "success" },
  };
  const publish = async (check: RelayCheckResult, status?: "down" | "up") => {
    const index = fake.events.length;
    await worker.publishDeltaEvent(url, check, status);
    strictEqual(jobs.length, 1);
    await jobs.shift()!();
    const { event } = fake.events[index];
    strictEqual(event.kind, 1066);
    return event.tags;
  };
  try {
    const empty = {
      ...result,
      info: { data: {}, duration: 2, status: "error" },
    };
    await publish(empty);
    ok(!(await publish(result)).some(([k]) => k === "C"));

    const failed = await publish({
      ...empty,
      open: { data: true, duration: 77 },
      dns: { data: { address: "192.0.2.1" }, duration: 5 },
      geo: { data: { country: "NL" }, duration: 2 },
    });
    deepStrictEqual(failed, [
      ["r", url],
      ["rtt-open", "77"],
      ["+dns.address", "192.0.2.1"],
      ["+geo.country", "NL"],
      ["client", "@nostrwatch/relaymon"],
    ]);
    deepStrictEqual(getLastDeltaState(url)?.state, info);
    strictEqual(getLastDeltaState(url)?.rttOpen, 77);
    const same = await publish(result);
    ok(!same.some(([k]) => k === "C" || k.startsWith("+")));

    const changed = {
      ...result,
      info: {
        ...result.info,
        data: { ...info, version: "2", supported_nips: [42, 1] },
      },
    };
    seed(url, 0);
    db.query("UPDATE relay_status SET retries = 3, ignore = 0 WHERE url = ?", [
      url,
    ]);
    const offline = await publish({
      ...changed,
      online: false,
      open: { data: false, duration: 100 },
    }, "down");
    ok(!offline.some(([k]) => k === "C" || k === "rtt-open"));
    ok(offline.some(([k, v]) => k === "retry" && v === "3"));
    const transition = fake.events.at(-1)!.event;
    strictEqual(transition.kind, 20166);
    ok(transition.tags.some(([k, v]) => k === "retry" && v === "3"));
    deepStrictEqual(getLastDeltaState(url)?.state, info);
    worker.stopPublicationProducers();
    await worker.closePublishers();
    worker = start();

    rejectNext = true;
    await rejects(publish(changed, "up"), /All promises/);
    const first = fake.events.at(-1)!.event;
    const wire = JSON.stringify(first);
    deepStrictEqual(first.tags, [
      ["r", url],
      ["O", "up"],
      ["rtt-open", "100"],
      ["version", "2"],
      ["-supported_nips", "9"],
      ["+supported_nips", "42"],
      ["C", "version", "1", "2"],
      ["C", "nips", "[1,9]", "[1,42]"],
      ["client", "@nostrwatch/relaymon"],
    ]);
    const timeout = setTimeout(() => retry.reject(new Error("no retry")), 1000);
    try {
      await (await retry.promise)();
    } finally {
      clearTimeout(timeout);
    }
    strictEqual(JSON.stringify(fake.events.at(-2)!.event), wire);
    strictEqual(fake.events.at(-1)!.event.kind, 20166);
    const noise = await publish({
      ...changed,
      info: {
        ...changed.info,
        data: { ...changed.info.data, limitation: { max_limit: 10 } },
      },
    });
    ok(noise.some(([k]) => k === "+limitation.max_limit"));
    ok(!noise.some(([k]) => k === "C"));
  } finally {
    worker.stopPublicationProducers();
    await worker.closePublishers();
    Deno.env.delete("RELAYMON_NSEC");
    setConfig(config());
  }
});
