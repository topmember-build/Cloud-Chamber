const test = require("node:test");
const assert = require("node:assert/strict");
const storage = require("../lib/upstash");

function responseRecorder() {
  return {
    headers: {},
    statusCode: 200,
    body: "",
    status(code) {
      this.statusCode = code;
      return this;
    },
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
      return this;
    },
    end(body = "") {
      this.body = body;
    }
  };
}

test("collector requires auth, fetches once and persists an idempotent snapshot", async () => {
  const previous = {
    command: storage.redisCommand,
    fetch: global.fetch,
    cronSecret: process.env.CRON_SECRET,
    redisUrl: process.env.UPSTASH_REDIS_REST_URL,
    redisToken: process.env.UPSTASH_REDIS_REST_TOKEN
  };
  let fetchCount = 0;
  let throttled = false;
  let duplicate = false;
  const redisCalls = [];
  const source = {
    asOf: "2026-11-21T04:00:00Z",
    capturedAt: "2026-11-21T04:00:32.106Z",
    rows: [{ id: "creator-id", name: "Creator", position: 1, delta: 0, isNew: false }]
  };

  process.env.CRON_SECRET = "test-secret";
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.example";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
  storage.redisCommand = async (command) => {
    redisCalls.push(command);
    if (command[1] === "collector:last-attempt") return throttled ? null : "OK";
    if (command[1].startsWith("snapshot:")) return duplicate ? null : "OK";
    return "OK";
  };
  global.fetch = async (url, options) => {
    fetchCount++;
    assert.equal(url, "https://leaderboard.motion.game/api/leaderboard");
    assert.match(options.headers["User-Agent"], /^CloudChamberSnapshotCollector\//);
    return new Response(JSON.stringify(source), { status: 200 });
  };
  delete require.cache[require.resolve("../api/collect")];
  const collect = require("../api/collect");

  try {
    const denied = responseRecorder();
    await collect({ method: "GET", headers: {} }, denied);
    assert.equal(denied.statusCode, 401);
    assert.equal(fetchCount, 0);

    const first = responseRecorder();
    await collect({ method: "GET", headers: { authorization: "Bearer test-secret" } }, first);
    assert.equal(first.statusCode, 201);
    assert.deepEqual(JSON.parse(first.body), { status: "stored", asOf: source.asOf, rowCount: 1 });
    assert.equal(fetchCount, 1);
    assert.equal(redisCalls[1][1], `snapshot:${source.asOf}`);

    duplicate = true;
    const duplicateResponse = responseRecorder();
    await collect({ method: "GET", headers: { authorization: "Bearer test-secret" } }, duplicateResponse);
    assert.equal(duplicateResponse.statusCode, 200);
    assert.equal(JSON.parse(duplicateResponse.body).reason, "Snapshot already exists");
    assert.equal(fetchCount, 2);

    throttled = true;
    const second = responseRecorder();
    await collect({ method: "GET", headers: { authorization: "Bearer test-secret" } }, second);
    assert.equal(second.statusCode, 200);
    assert.equal(JSON.parse(second.body).status, "skipped");
    assert.equal(fetchCount, 2);
  } finally {
    storage.redisCommand = previous.command;
    global.fetch = previous.fetch;
    for (const [key, value] of [
      ["CRON_SECRET", previous.cronSecret],
      ["UPSTASH_REDIS_REST_URL", previous.redisUrl],
      ["UPSTASH_REDIS_REST_TOKEN", previous.redisToken]
    ]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    delete require.cache[require.resolve("../api/collect")];
  }
});

test("history is public, sorted, CORS-enabled and returns the specified fields", async () => {
  const previous = {
    command: storage.redisCommand,
    redisUrl: process.env.UPSTASH_REDIS_REST_URL,
    redisToken: process.env.UPSTASH_REDIS_REST_TOKEN
  };
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.example";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
  storage.redisCommand = async (command) => {
    if (command[0] === "SCAN") return ["0", ["snapshot:2026-11-21T04:00:00Z", "snapshot:2026-11-21T00:00:00Z"]];
    if (command[0] === "MGET") {
      return [
        JSON.stringify({
          asOf: "2026-11-21T04:00:00Z",
          capturedAt: "later",
          ignored: true,
          rows: [{ id: "b", name: "Later", position: 2, delta: 1, isNew: false, extra: "omitted" }]
        }),
        JSON.stringify({
          asOf: "2026-11-21T00:00:00Z",
          capturedAt: "earlier",
          rows: [{ id: "a", name: "Earlier", position: 1, delta: 0, isNew: true }]
        })
      ];
    }
    throw new Error("Unexpected Redis command");
  };
  delete require.cache[require.resolve("../api/history")];
  const history = require("../api/history");

  try {
    const res = responseRecorder();
    await history({ method: "GET" }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["access-control-allow-origin"], "*");
    assert.equal(res.headers["cache-control"].includes("max-age=60"), true);
    assert.deepEqual(JSON.parse(res.body).snapshots.map(({ asOf }) => asOf), [
      "2026-11-21T00:00:00Z",
      "2026-11-21T04:00:00Z"
    ]);
    assert.deepEqual(JSON.parse(res.body).snapshots[1].rows[0], {
      id: "b",
      name: "Later",
      position: 2,
      delta: 1,
      isNew: false
    });
  } finally {
    storage.redisCommand = previous.command;
    if (previous.redisUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = previous.redisUrl;
    if (previous.redisToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = previous.redisToken;
    delete require.cache[require.resolve("../api/history")];
  }
});
