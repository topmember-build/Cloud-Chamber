const test = require("node:test");
const assert = require("node:assert/strict");
const { validateLeaderboard } = require("../lib/snapshot");

test("accepts a leaderboard snapshot with public row fields", () => {
  assert.equal(validateLeaderboard({
    asOf: "2026-11-21T04:00:00Z",
    capturedAt: "2026-11-21T04:00:32.106Z",
    rows: [{ id: "creator-id", name: "Creator", position: 1, delta: 0, isNew: false }]
  }), null);
});

test("rejects malformed leaderboard rows", () => {
  assert.match(validateLeaderboard({
    asOf: "2026-11-21T04:00:00Z",
    capturedAt: "2026-11-21T04:00:32.106Z",
    rows: [{ id: "creator-id", name: "Creator", position: "1", delta: 0, isNew: false }]
  }), /row 0/);
});
