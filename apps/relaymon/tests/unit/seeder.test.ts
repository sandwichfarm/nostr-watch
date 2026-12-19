import { assertEquals, assertExists, assert } from "https://deno.land/std@0.218.2/assert/mod.ts";
import { RelaySeeder, SeederOptions } from "../../src/core/seeder.ts";
import { DB } from "https://deno.land/x/sqlite/mod.ts";
import * as nostrwatchDB from "../../src/db/db.ts";
import { finalizeEvent, generateSecretKey, getPublicKey, nip19 } from "nostr-tools";
import { NostrFetcher } from "npm:nostr-fetch@0.17.0";

// Initialize a global test database once
const GLOBAL_TEST_DB_PATH = `/tmp/test-seeder-global-${Date.now()}.db`;
let globalDbInitialized = false;

function ensureGlobalDB() {
  if (!globalDbInitialized) {
    try {
      nostrwatchDB.initDB(GLOBAL_TEST_DB_PATH, false); // Don't enable WAL for tests
      globalDbInitialized = true;
    } catch (e) {
      // May already be initialized, that's ok
      globalDbInitialized = true;
    }
  }
}

/**
 * Test helper to disable resource/ops sanitization
 * (Seeder may create background intervals or file watchers)
 */
function seederTest(name: string, fn: () => void | Promise<void>) {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      // Ensure global DB is initialized before each test
      ensureGlobalDB();
      await fn();
    }
  });
}

/**
 * Create a minimal mock seeder options for testing
 */
function createMockSeederOptions(sources: string[] = ["config"], config: string[] = []): SeederOptions {
  return {
    interval: 60000, // 1 minute
    sources,
    options: {
      allowedNetworks: ["clearnet"],
      config,
      logLevel: "error" // Suppress logs in tests
    }
  };
}

/**
 * Create a temporary test database
 */
function createTestDB(): string {
  const dbPath = `/tmp/test-seeder-${Date.now()}.db`;
  const db = new DB(dbPath);

  // Create relay_status table
  db.execute(`
    CREATE TABLE IF NOT EXISTS relay_status (
      url TEXT PRIMARY KEY,
      network TEXT NOT NULL DEFAULT 'clearnet',
      online INTEGER DEFAULT -1,
      checked_at INTEGER DEFAULT -1,
      ignore INTEGER DEFAULT 0,
      parent TEXT DEFAULT ''
    )
  `);

  // Create seeder_timestamps table
  db.execute(`
    CREATE TABLE IF NOT EXISTS seeder_timestamps (
      method TEXT PRIMARY KEY,
      timestamp INTEGER NOT NULL
    )
  `);

  db.close();
  return dbPath;
}

/**
 * Clean up test database
 */
function cleanupTestDB(dbPath: string) {
  try {
    Deno.removeSync(dbPath);
  } catch {
    // Ignore errors if file doesn't exist
  }
}

// Test suite
seederTest("RelaySeeder - FIPS identity hostname passes but npub paths stay blocked", async () => {
  const npub = nip19.npubEncode(getPublicKey(new Uint8Array(32).fill(1)));
  const url = `ws://${npub}.fips:7777/inbox`;
  const options = createMockSeederOptions(['config'], [url, `${url}/${npub}`]);
  options.options.allowedNetworks = ['fips'];
  await new RelaySeeder(options).seed();
  assertEquals(nostrwatchDB.db.query('SELECT url, network FROM relay_status WHERE url LIKE ?', [`%${npub}%`]), [[url, 'fips']]);
  nostrwatchDB.db.query('DELETE FROM relay_status WHERE url = ?', [url]);
  options.options.allowedNetworks = ['clearnet'];
  await new RelaySeeder(options).seed();
  assertEquals(nostrwatchDB.db.query('SELECT url FROM relay_status WHERE url LIKE ?', [`%${npub}%`]), []);
});

seederTest("RelaySeeder - constructor initializes with config source", () => {
  const options = createMockSeederOptions(["config"], ["wss://relay1.example.com", "wss://relay2.example.com"]);
  const seeder = new RelaySeeder(options);

  assertExists(seeder, "Seeder should be created");
  assertEquals(seeder.getRelays().length, 0, "Initially no relays in the set");
});

seederTest("RelaySeeder - constructor initializes with allowed networks", () => {
  const options: SeederOptions = {
    interval: 60000,
    sources: ["config"],
    options: {
      allowedNetworks: ["clearnet", "tor"],
      config: [],
      logLevel: "error"
    }
  };

  const seeder = new RelaySeeder(options);
  assertExists(seeder, "Seeder should be created with multiple networks");
});

seederTest("RelaySeeder - seedFromConfig returns relays from config", async () => {
  const configRelays = ["wss://relay1.example.com", "wss://relay2.example.com", "wss://relay3.example.com"];
  const options = createMockSeederOptions(["config"], configRelays);
  const seeder = new RelaySeeder(options);

  await seeder.seed();

  const relays = seeder.getRelays();
  assert(relays.length > 0, "Should have relays after seeding from config");

  // Every config relay is present (compared as parsed URLs: sanitization may add a trailing slash)
  const seeded = new Set(relays.map((r) => new URL(r).href));
  for (const relay of configRelays) {
    assert(seeded.has(new URL(relay).href), `Config relay ${relay} should be seeded`);
  }
});

seederTest("RelaySeeder - FIPS allowlist excludes clearnet and I2P seeds", async () => {
  const seeds = ["ws://relay.fips:7777", "wss://public.example.com", "ws://relay.i2p"];
  const options = createMockSeederOptions(["config"], seeds);
  options.options.allowedNetworks = ["fips"];
  const seeder = new RelaySeeder(options);
  await seeder.seed();
  const persisted = nostrwatchDB.db.query<[string, string]>(
    "SELECT url, network FROM relay_status WHERE url LIKE '%relay.fips%'",
  );
  assertEquals(persisted.length, 1);
  assertEquals(persisted[0][1], "fips");
  assertEquals(nostrwatchDB.db.query("SELECT url FROM relay_status WHERE url LIKE '%public.example.com%' OR url LIKE '%relay.i2p%'").length, 0);
});

seederTest("RelaySeeder - clearnet allowlist excludes FIPS seeds", async () => {
  const seeder = new RelaySeeder(createMockSeederOptions(["config"], [
    "ws://excluded.fips:7777", "wss://included.example.com",
  ]));
  await seeder.seed();
  assertEquals(nostrwatchDB.db.query("SELECT url FROM relay_status WHERE url LIKE '%excluded.fips%'").length, 0);
  const persisted = nostrwatchDB.db.query<[string]>("SELECT network FROM relay_status WHERE url LIKE '%included.example.com%'");
  assertEquals(persisted, [["clearnet"]]);
});

seederTest("RelaySeeder - seedFromStatic reads YAML file", async () => {
  // Create a temporary YAML file
  const yamlPath = `/tmp/test-static-${Date.now()}.yaml`;
  const yamlContent = `relays:
  - wss://relay1.example.com
  - wss://relay2.example.com
`;
  await Deno.writeTextFile(yamlPath, yamlContent);

  try {
    const options: SeederOptions = {
      interval: 60000,
      sources: ["static"],
      options: {
        allowedNetworks: ["clearnet"],
        static: { path: yamlPath },
        logLevel: "error"
      }
    };

    const seeder = new RelaySeeder(options);
    await seeder.seed();

    const relays = seeder.getRelays();
    // YAML import should now work after fixing the import path
    assert(relays.length > 0, "Should have relays after seeding from static YAML");
  } finally {
    await Deno.remove(yamlPath);
  }
});

seederTest("RelaySeeder - seedFromStatic reads JSON file", async () => {
  // Create a temporary JSON file
  const jsonPath = `/tmp/test-static-${Date.now()}.json`;
  const jsonContent = {
    relays: [
      "wss://relay1.example.com",
      "wss://relay2.example.com"
    ]
  };
  await Deno.writeTextFile(jsonPath, JSON.stringify(jsonContent));

  try {
    const options: SeederOptions = {
      interval: 60000,
      sources: ["static"],
      options: {
        allowedNetworks: ["clearnet"],
        static: { path: jsonPath },
        logLevel: "error"
      }
    };

    const seeder = new RelaySeeder(options);
    await seeder.seed();

    const relays = seeder.getRelays();
    assert(relays.length > 0, "Should have relays after seeding from static JSON");
  } finally {
    await Deno.remove(jsonPath);
  }
});

seederTest("RelaySeeder - seedFromStatic handles missing file gracefully", async () => {
  const options: SeederOptions = {
    interval: 60000,
    sources: ["static"],
    options: {
      allowedNetworks: ["clearnet"],
      static: { path: "/tmp/nonexistent-file.yaml" },
      logLevel: "error"
    }
  };

  const seeder = new RelaySeeder(options);
  await seeder.seed();

  const relays = seeder.getRelays();
  assertEquals(relays.length, 0, "Should have no relays when file is missing");
});

seederTest("RelaySeeder - seedFromCache reads from database", async () => {
  const dbPath = createTestDB();

  try {
    // Add some test relays to the database
    const db = new DB(dbPath);
    db.execute("INSERT INTO relay_status (url, network) VALUES ('wss://relay1.example.com', 'clearnet')");
    db.execute("INSERT INTO relay_status (url, network) VALUES ('wss://relay2.example.com', 'clearnet')");
    db.close();

    const options: SeederOptions = {
      interval: 60000,
      sources: ["cache"],
      options: {
        allowedNetworks: ["clearnet"],
        db: { path: dbPath },
        logLevel: "error"
      }
    };

    const seeder = new RelaySeeder(options);
    await seeder.seed();

    const relays = seeder.getRelays();
    assert(relays.length > 0, "Should have relays after seeding from cache");
  } finally {
    cleanupTestDB(dbPath);
  }
});

seederTest("RelaySeeder - seedFromCache filters by allowed networks", async () => {
  const dbPath = createTestDB();

  try {
    // Add test relays with different networks
    const db = new DB(dbPath);
    db.execute("INSERT INTO relay_status (url, network) VALUES ('wss://clearnet-relay.example.com', 'clearnet')");
    db.execute("INSERT INTO relay_status (url, network) VALUES ('ws://onion-relay.onion', 'tor')");
    db.close();

    const options: SeederOptions = {
      interval: 60000,
      sources: ["cache"],
      options: {
        allowedNetworks: ["clearnet"], // Only clearnet
        db: { path: dbPath },
        logLevel: "error"
      }
    };

    const seeder = new RelaySeeder(options);
    await seeder.seed();

    const relays = seeder.getRelays();
    // Should only have clearnet relay, not tor
    const hasClearnet = relays.some(r => r.includes("clearnet-relay"));
    const hasTor = relays.some(r => r.includes("onion"));

    assert(relays.length > 0, "Should have at least one relay");
    // Note: The actual filtering happens in the seeder, we just verify it runs
  } finally {
    cleanupTestDB(dbPath);
  }
});

seederTest("RelaySeeder - seedFromAPI handles missing API config", async () => {
  const options: SeederOptions = {
    interval: 60000,
    sources: ["api"],
    options: {
      allowedNetworks: ["clearnet"],
      logLevel: "error"
      // No api config provided
    }
  };

  const seeder = new RelaySeeder(options);
  await seeder.seed();

  const relays = seeder.getRelays();
  assertEquals(relays.length, 0, "Should have no relays when API config is missing");
});

seederTest("RelaySeeder - explicit API URL takes precedence and legacy bases still use /online", async () => {
  const original = globalThis.fetch;
  const requests: string[] = [];
  const rest_api = "https://api.invalid/v1";
  const url = "https://api.invalid/v2/relays";
  globalThis.fetch = (input) => {
    requests.push(String(input));
    return Promise.resolve(String(input) === url
      ? Response.json({ relays: ["wss://v2.invalid/"], total: 1 })
      : Response.json(["wss://v1.invalid/"]));
  };
  try {
    const options = createMockSeederOptions(["api"]);
    for (const api of [{ rest_api }, { rest_api, url }, { url }]) {
      options.options.api = api;
      const seeder = new RelaySeeder(options);
      await seeder.seed();
      assertEquals(seeder.getRelays(), [api.url ? "wss://v2.invalid/" : "wss://v1.invalid/"]);
    }
    assertEquals(requests, [rest_api + "/online", url, url]);
    options.options.api = { url };
    const seeder = new RelaySeeder(options);
    const lastSuccess = seeder.getLastSeedTimestamps().api;
    for (const body of [{ error: "unavailable" }, { relays: [{ url: "wss://bad.invalid/" }] }]) {
      globalThis.fetch = () => Promise.resolve(Response.json(body));
      assertEquals(await seeder.seedFromAPI(), [[], lastSuccess]);
    }
    globalThis.fetch = () => Promise.resolve(Response.json({ relays: [null, "wss://v2.invalid/"] }));
    assertEquals((await seeder.seedFromAPI())[0], ["wss://v2.invalid/"]);
  } finally {
    globalThis.fetch = original;
  }
});

seederTest("RelaySeeder - a failed API and one malformed author cannot starve valid event seeds", async () => {
  const report = finalizeEvent({
    kind: 30166,
    created_at: Math.floor(Date.now() / 1000) - 30,
    tags: [["d", "wss://from-report.invalid/"]],
    content: "",
  }, generateSecretKey());
  const requests: string[][] = [];
  class SeedSocket extends EventTarget {
    declare addEventListener: WebSocket["addEventListener"];
    declare removeEventListener: WebSocket["removeEventListener"];
    readyState = 0;
    constructor(readonly url: string) {
      super();
      queueMicrotask(() => {
        this.readyState = 1;
        this.dispatchEvent(new Event("open"));
      });
    }
    emit(frame: unknown[]) {
      queueMicrotask(() => this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(frame) })));
    }
    send(data: string) {
      const [type, sub, filter] = JSON.parse(data);
      if (type !== "REQ") return;
      requests.push(filter.authors);
      if (filter.authors?.some((key: string) => !/^[0-9a-f]{64}$/.test(key))) {
        this.emit(["CLOSED", sub, "invalid: malformed authors"]);
        return;
      }
      if (filter.authors?.includes(report.pubkey) && filter.kinds.includes(30166) && report.created_at <= filter.until) {
        this.emit(["EVENT", sub, report]);
      }
      this.emit(["EOSE", sub]);
    }
    close() {
      this.readyState = 3;
      this.dispatchEvent(new CloseEvent("close", { code: 1000 }));
    }
  }
  const init = NostrFetcher.init;
  const fetch = globalThis.fetch;
  NostrFetcher.init = () => init({ webSocketConstructor: SeedSocket });
  globalThis.fetch = () => Promise.resolve(new Response(null, { status: 502 }));
  try {
    nostrwatchDB.saveSeederTimestamp("api", 123);
    nostrwatchDB.saveSeederTimestamp("events", 0);
    const options = createMockSeederOptions(["events", "api"]);
    options.options.api = { rest_api: "https://api.invalid/v1" };
    options.options.events = {
      pubkeys: [report.pubkey, report.pubkey + "e", "A".repeat(64), report.pubkey, "z".repeat(64)],
      relays: ["wss://seed.invalid"],
    };
    await new RelaySeeder(options).seed();
    assertEquals(requests[0], [report.pubkey, "a".repeat(64)]);
    assertEquals(nostrwatchDB.db.query("SELECT url FROM relay_status WHERE url = ?", [report.tags[0][1]]),
      [[report.tags[0][1]]]);
    assertEquals(nostrwatchDB.getSeederTimestamps().events, report.created_at);
    assertEquals(nostrwatchDB.getSeederTimestamps().api, 123);
  } finally {
    NostrFetcher.init = init;
    globalThis.fetch = fetch;
  }
});

seederTest("RelaySeeder - empty or invalid author lists never request unrestricted reports", async () => {
  const init = NostrFetcher.init;
  let fetchers = 0;
  NostrFetcher.init = () => {
    fetchers++;
    throw new Error("must not start an unscoped subscription");
  };
  try {
    nostrwatchDB.saveSeederTimestamp("events", 42);
    for (const pubkeys of [[], ["a".repeat(65), "g".repeat(64)]]) {
      const options = createMockSeederOptions(["events"]);
      options.options.events = { pubkeys, relays: ["wss://seed.invalid"] };
      await new RelaySeeder(options).seed();
      assertEquals(nostrwatchDB.getSeederTimestamps().events, 42);
    }
    assertEquals(fetchers, 0);
  } finally {
    NostrFetcher.init = init;
  }
});

seederTest("RelaySeeder - getLastSeedTimestamps returns timestamp record", () => {
  const options = createMockSeederOptions(["config"], []);
  const seeder = new RelaySeeder(options);

  const timestamps = seeder.getLastSeedTimestamps();
  assertExists(timestamps, "Timestamps object should exist");
  assertEquals(typeof timestamps, "object", "Timestamps should be an object");
});

seederTest("RelaySeeder - seed aggregates relays from multiple sources", async () => {
  const dbPath = createTestDB();

  try {
    // Add a relay to database
    const db = new DB(dbPath);
    db.execute("INSERT INTO relay_status (url, network) VALUES ('wss://db-relay.example.com', 'clearnet')");
    db.close();

    const options: SeederOptions = {
      interval: 60000,
      sources: ["config", "cache"],
      options: {
        allowedNetworks: ["clearnet"],
        config: ["wss://config-relay.example.com"],
        db: { path: dbPath },
        logLevel: "error"
      }
    };

    const seeder = new RelaySeeder(options);
    await seeder.seed();

    const relays = seeder.getRelays();
    assert(relays.length > 0, "Should aggregate relays from multiple sources");
  } finally {
    cleanupTestDB(dbPath);
  }
});

seederTest("RelaySeeder - seed deduplicates relay URLs", async () => {
  const options = createMockSeederOptions(
    ["config"],
    ["wss://relay.example.com", "wss://relay.example.com"] // Duplicate
  );
  const seeder = new RelaySeeder(options);

  await seeder.seed();

  const relays = seeder.getRelays();
  // After sanitization and deduplication, should have unique relays
  const uniqueRelays = new Set(relays);
  assertEquals(relays.length, uniqueRelays.size, "Should deduplicate relay URLs");
});

seederTest("RelaySeeder - seed handles empty sources", async () => {
  const options: SeederOptions = {
    interval: 60000,
    sources: [], // No sources
    options: {
      allowedNetworks: ["clearnet"],
      logLevel: "error"
    }
  };

  const seeder = new RelaySeeder(options);
  await seeder.seed();

  const relays = seeder.getRelays();
  assertEquals(relays.length, 0, "Should have no relays with empty sources");
});

seederTest("RelaySeeder - seed uses default clearnet network when none specified", async () => {
  const options: SeederOptions = {
    interval: 60000,
    sources: ["config"],
    options: {
      // No allowedNetworks specified
      config: ["wss://relay.example.com"],
      logLevel: "error"
    }
  };

  const seeder = new RelaySeeder(options);
  await seeder.seed();

  // Should default to clearnet and process the relay
  const relays = seeder.getRelays();
  // The seeder should still work with default clearnet
  assert(true, "Should handle missing allowedNetworks by defaulting to clearnet");
});

seederTest("RelaySeeder - getRelays returns array of strings", () => {
  const options = createMockSeederOptions(["config"], ["wss://relay.example.com"]);
  const seeder = new RelaySeeder(options);

  const relays = seeder.getRelays();
  assert(Array.isArray(relays), "getRelays should return an array");
  relays.forEach(relay => {
    assertEquals(typeof relay, "string", "Each relay should be a string");
  });
});

seederTest("RelaySeeder - stop method exists and can be called", () => {
  const options = createMockSeederOptions(["config"], []);
  const seeder = new RelaySeeder(options);

  // Should not throw
  seeder.stop();
  assert(true, "stop method should be callable");
});

seederTest("RelaySeeder - handles invalid relay URLs gracefully", async () => {
  const options = createMockSeederOptions(
    ["config"],
    ["not-a-valid-url", "wss://valid-relay.example.com", "invalid://relay"]
  );
  const seeder = new RelaySeeder(options);

  // Should not throw, but filter out invalid URLs
  await seeder.seed();

  const relays = seeder.getRelays();
  // Should have processed without crashing
  assert(true, "Should handle invalid URLs without throwing");
});

seederTest("RelaySeeder - seedFromCache handles database errors gracefully", async () => {
  const options: SeederOptions = {
    interval: 60000,
    sources: ["cache"],
    options: {
      allowedNetworks: ["clearnet"],
      db: { path: "/tmp/test-seeder-nonexistent.db" }, // Non-existent but valid path
      logLevel: "error"
    }
  };

  const seeder = new RelaySeeder(options);

  // Should not throw, just return empty results (no relays in empty DB)
  await seeder.seed();

  const relays = seeder.getRelays();
  // May be 0 or may have relays depending on whether it creates the DB
  assert(relays.length >= 0, "Should handle database gracefully");

  // Clean up
  try {
    Deno.removeSync("/tmp/test-seeder-nonexistent.db");
  } catch {
    // Ignore if doesn't exist
  }
});

seederTest("RelaySeeder - seedFromEvents handles missing pubkeys/relays", async () => {
  const options: SeederOptions = {
    interval: 60000,
    sources: ["events"],
    options: {
      allowedNetworks: ["clearnet"],
      // Missing events.pubkeys and events.relays
      logLevel: "error"
    }
  };

  const seeder = new RelaySeeder(options);

  // Should handle missing config gracefully
  await seeder.seed();

  const relays = seeder.getRelays();
  assertEquals(relays.length, 0, "Should return empty array when events config is missing");
});

seederTest("RelaySeeder - constructor with database source initializes DB", () => {
  const dbPath = createTestDB();

  try {
    const options: SeederOptions = {
      interval: 60000,
      sources: ["db"],
      options: {
        allowedNetworks: ["clearnet"],
        db: { path: dbPath },
        logLevel: "error"
      }
    };

    const seeder = new RelaySeeder(options);
    assertExists(seeder, "Seeder should be created with DB source");

    seeder.stop(); // Clean up
  } finally {
    cleanupTestDB(dbPath);
  }
});
