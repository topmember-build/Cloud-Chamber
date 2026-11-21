const { redisCommand } = require("../lib/upstash");

function send(res, status, body) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

module.exports = async function history(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "public, max-age=60, s-maxage=60, stale-while-revalidate=120");

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET, OPTIONS");
    return send(res, 405, { error: "Method not allowed" });
  }
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
    return send(res, 503, { error: "Upstash Redis is not configured" });
  }

  try {
    let cursor = "0";
    const keys = [];
    do {
      const result = await redisCommand(["SCAN", cursor, "MATCH", "snapshot:*", "COUNT", 100]);
      if (!Array.isArray(result) || result.length !== 2 || !Array.isArray(result[1])) {
        throw new Error("Unexpected Upstash SCAN response");
      }
      cursor = String(result[0]);
      keys.push(...result[1]);
    } while (cursor !== "0");

    const values = [];
    for (let start = 0; start < keys.length; start += 100) {
      const batch = await redisCommand(["MGET", ...keys.slice(start, start + 100)]);
      if (!Array.isArray(batch)) throw new Error("Unexpected Upstash MGET response");
      values.push(...batch);
    }

    const snapshots = values
      .filter((value) => typeof value === "string")
      .map((value) => JSON.parse(value))
      .filter((snapshot) =>
        snapshot &&
        typeof snapshot.asOf === "string" &&
        typeof snapshot.capturedAt === "string" &&
        Array.isArray(snapshot.rows)
      )
      .map((snapshot) => ({
        asOf: snapshot.asOf,
        capturedAt: snapshot.capturedAt,
        rows: snapshot.rows.map(({ id, name, position, delta, isNew }) => ({
          id,
          name,
          position,
          delta,
          isNew
        }))
      }))
      .sort((a, b) => a.asOf.localeCompare(b.asOf));

    return send(res, 200, { snapshots });
  } catch (error) {
    console.error("Snapshot history lookup failed", error);
    return send(res, 500, { error: "Snapshot history lookup failed; see function logs" });
  }
};
