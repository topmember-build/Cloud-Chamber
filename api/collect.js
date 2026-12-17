const { timingSafeEqual } = require("node:crypto");
const { redisCommand } = require("../lib/upstash");
const { normalizeLeaderboard, validateLeaderboard } = require("../lib/snapshot");

const SOURCE_URL = "https://leaderboard.motion.game/api/leaderboard";
const FOUR_HOURS_SECONDS = 4 * 60 * 60;

function send(res, status, body) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

function authorized(req, secret) {
  const header = req.headers.authorization || "";
  const match = /^Bearer (.+)$/.exec(header);
  if (!match) return false;
  const supplied = Buffer.from(match[1]);
  const expected = Buffer.from(secret);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

module.exports = async function collect(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return send(res, 405, { error: "Method not allowed" });
  }

  const secret = process.env.CRON_SECRET;
  if (!secret) return send(res, 503, { error: "CRON_SECRET is not configured" });
  if (!authorized(req, secret)) return send(res, 401, { error: "Unauthorized" });
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
    return send(res, 503, { error: "Upstash Redis is not configured" });
  }

  try {
    const lease = await redisCommand([
      "SET",
      "collector:last-attempt",
      new Date().toISOString(),
      "NX",
      "EX",
      FOUR_HOURS_SECONDS
    ]);

    if (lease !== "OK") {
      return send(res, 200, {
        status: "skipped",
        reason: "A collection attempt was made within the last four hours"
      });
    }

    const response = await fetch(SOURCE_URL, {
      headers: {
        Accept: "application/json",
        "User-Agent": "CloudChamberSnapshotCollector/1.0 (public leaderboard archive)"
      },
      signal: AbortSignal.timeout(20000),
      cache: "no-store"
    });

    if (!response.ok) {
      console.error(`Leaderboard request failed with HTTP ${response.status}`);
      return send(res, 502, { error: "The public leaderboard request failed" });
    }

    const data = normalizeLeaderboard(await response.json());
    const validationError = validateLeaderboard(data);
    if (validationError) return send(res, 502, { error: validationError });

    const key = `snapshot:${data.asOf}`;
    const stored = await redisCommand(["SET", key, JSON.stringify(data), "NX"]);
    if (stored !== "OK") {
      return send(res, 200, { status: "skipped", reason: "Snapshot already exists", asOf: data.asOf });
    }

    return send(res, 201, { status: "stored", asOf: data.asOf, rowCount: data.rows.length });
  } catch (error) {
    console.error("Snapshot collection failed", error);
    return send(res, 500, { error: "Snapshot collection failed; see function logs" });
  }
};
