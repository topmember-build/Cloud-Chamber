function parseTimestamp(value) {
  if (typeof value === "number") {
    const milliseconds = value < 1e12 ? value * 1000 : value;
    const date = new Date(milliseconds);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === "string") {
    const milliseconds = Date.parse(value);
    return Number.isNaN(milliseconds) ? null : new Date(milliseconds);
  }
  return null;
}

function validateLeaderboard(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return "Leaderboard response is not a JSON object";
  }
  if (typeof data.asOf !== "string" || Number.isNaN(Date.parse(data.asOf))) {
    return "Leaderboard response has no valid asOf timestamp";
  }
  if (
    data.capturedAt !== undefined &&
    !parseTimestamp(data.capturedAt)
  ) {
    return "Leaderboard response has no valid capturedAt timestamp";
  }
  if (!Array.isArray(data.rows)) return "Leaderboard response has no rows array";

  for (const [index, row] of data.rows.entries()) {
    if (
      !row ||
      typeof row.id !== "string" ||
      typeof row.name !== "string" ||
      !Number.isInteger(row.position) ||
      !Number.isInteger(row.delta) ||
      typeof row.isNew !== "boolean"
    ) {
      return `Leaderboard row ${index} does not match the public response schema`;
    }
  }
  return null;
}

function normalizeLeaderboard(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return data;

  if (typeof data.capturedAt === "number") {
    const date = parseTimestamp(data.capturedAt);
    if (date) data.capturedAt = date.toISOString();
  } else if (data.capturedAt === undefined && typeof data.asOf === "string") {
    data.capturedAt = data.asOf;
  }

  return data;
}

module.exports = { validateLeaderboard, normalizeLeaderboard };
