const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeLeaderboard, validateLeaderboard } = require("../lib/snapshot");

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

test("falls back to asOf when capturedAt is missing", () => {
  const snapshot = normalizeLeaderboard({
    asOf: "2026-11-21T04:00:00Z",
    rows: [{ id: "creator-id", name: "Creator", position: 1, delta: 0, isNew: false }]
  });
  assert.equal(snapshot.capturedAt, snapshot.asOf);
  assert.equal(validateLeaderboard(snapshot), null);
});

test("normalizes numeric capturedAt timestamps", () => {
  const snapshot = normalizeLeaderboard({
    asOf: "2026-11-21T04:00:00Z",
    capturedAt: 1763702432106,
    rows: [{ id: "creator-id", name: "Creator", position: 1, delta: 0, isNew: false }]
  });
  assert.equal(validateLeaderboard(snapshot), null);
  assert.match(snapshot.capturedAt, /^2025-/);
});

test("rejects invalid numeric capturedAt timestamps", () => {
  assert.match(validateLeaderboard({
    asOf: "2026-11-21T04:00:00Z",
    capturedAt: Number.NaN,
    rows: [{ id: "creator-id", name: "Creator", position: 1, delta: 0, isNew: false }]
  }), /capturedAt/);
});
