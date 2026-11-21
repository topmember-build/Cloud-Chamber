async function redisCommand(command) {
  const baseUrl = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!baseUrl || !token) throw new Error("Upstash Redis environment variables are missing");

  const response = await fetch(baseUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(10000),
    cache: "no-store"
  });
  if (!response.ok) throw new Error(`Upstash Redis returned HTTP ${response.status}`);

  const result = await response.json();
  if (result.error) throw new Error(`Upstash Redis command failed: ${result.error}`);
  return result.result;
}

module.exports = { redisCommand };
