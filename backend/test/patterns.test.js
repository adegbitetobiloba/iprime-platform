const test = require("node:test");
const assert = require("node:assert/strict");
const { sharedWrongPairs, attemptFlags } = require("../utils/patterns");

const qs = Array.from({ length: 10 }, (_, i) => ({ _id: `q${i}`, correctKey: "A" }));
const allRight = () => Object.fromEntries(qs.map((q) => [q._id, "A"]));
const wrongOn = (n, key) => { const a = allRight(); for (let i = 0; i < n; i++) a[`q${i}`] = key; return a; };

test("two students sharing the same rare wrong answers are flagged", () => {
  const rows = [
    { userId: "1", student: "S1", answers: wrongOn(5, "B") },
    { userId: "2", student: "S2", answers: wrongOn(5, "B") },
    ...[3, 4, 5, 6, 7].map((n) => ({ userId: String(n), student: `S${n}`, answers: allRight() })),
  ];
  const r = sharedWrongPairs(rows, qs);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].a, r[0].b, r[0].same], ["S1", "S2", 5]);
});

test("a wrong answer that most students chose is ignored", () => {
  const rows = [1, 2, 3, 4, 5].map((n) => ({ userId: String(n), student: `S${n}`, answers: wrongOn(5, "B") }));
  assert.equal(sharedWrongPairs(rows, qs).length, 0);
});

test("a retake by the same person is not paired with itself", () => {
  const rows = [
    { userId: "1", student: "S1", answers: wrongOn(5, "B") },
    { userId: "1", student: "S1", answers: wrongOn(5, "B") },
    ...[3, 4, 5, 6, 7].map((n) => ({ userId: String(n), student: `S${n}`, answers: allRight() })),
  ];
  assert.equal(sharedWrongPairs(rows, qs).length, 0);
});

test("attempt flags: fast high score and high score after long absence", () => {
  const t0 = new Date("2026-12-01T10:00:00Z");
  const base = { startedAt: t0, deadline: new Date(t0.getTime() + 3600e3) };
  const f = attemptFlags([
    { id: "a", student: "Fast", percentage: 90, ...base, submittedAt: new Date(t0.getTime() + 300e3), awaySeconds: 0 },
    { id: "b", student: "Away", percentage: 80, ...base, submittedAt: new Date(t0.getTime() + 3000e3), awaySeconds: 120 },
    { id: "c", student: "Normal", percentage: 80, ...base, submittedAt: new Date(t0.getTime() + 3000e3), awaySeconds: 0 },
  ]);
  assert.deepEqual(f.map((x) => x.id), ["a", "b"]);
});
