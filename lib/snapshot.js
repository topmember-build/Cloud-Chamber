function validateLeaderboard(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return "Leaderboard response is not a JSON object";
  }
  if (typeof data.asOf !== "string" || Number.isNaN(Date.parse(data.asOf))) {
    return "Leaderboard response has no valid asOf timestamp";
  }
  if (typeof data.capturedAt !== "string" || Number.isNaN(Date.parse(data.capturedAt))) {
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

module.exports = { validateLeaderboard };
