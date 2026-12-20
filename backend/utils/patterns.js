"use strict";

const plain = (m) => (m instanceof Map ? Object.fromEntries(m) : m && typeof m === "object" ? m : {});

function sharedWrongPairs(rows, questions, { minShared = 4, minRatio = 0.6, popular = 0.4, top = 20 } = {}) {
  const right = new Map(questions.map((q) => [String(q._id), q.correctKey]));
  const given = rows.map((r) => plain(r.answers));
  const answered = {};
  const chose = {};
  for (const g of given) {
    for (const [q, c] of Object.entries(g)) {
      if (!right.has(q) || !c) continue;
      answered[q] = (answered[q] || 0) + 1;
      chose[`${q}:${c}`] = (chose[`${q}:${c}`] || 0) + 1;
    }
  }
  const rare = (q, c) => (chose[`${q}:${c}`] || 0) / (answered[q] || 1) <= popular;
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      if (rows[i].userId && rows[j].userId && String(rows[i].userId) === String(rows[j].userId)) continue;
      let bothWrong = 0;
      let same = 0;
      for (const q of Object.keys(given[i])) {
        const a = given[i][q], b = given[j][q], key = right.get(q);
        if (!key || !a || !b || a === key || b === key) continue;
        bothWrong += 1;
        if (a === b && rare(q, a)) same += 1;
      }
      if (same >= minShared && bothWrong && same / bothWrong >= minRatio) out.push({ a: rows[i].student, b: rows[j].student, same, bothWrong });
    }
  }
  return out.sort((x, y) => y.same - x.same || y.same / y.bothWrong - x.same / x.bothWrong).slice(0, top);
}

function attemptFlags(rows, { high = 75, fastShare = 0.25, awayHigh = 60 } = {}) {
  const out = [];
  for (const r of rows) {
    if (typeof r.percentage !== "number" || r.percentage < high) continue;
    const reasons = [];
    const allowed = r.deadline && r.startedAt ? (new Date(r.deadline) - new Date(r.startedAt)) / 1000 : 0;
    const used = r.submittedAt && r.startedAt ? (new Date(r.submittedAt) - new Date(r.startedAt)) / 1000 : 0;
    if (allowed > 0 && used > 0 && used / allowed < fastShare) reasons.push(`scored ${r.percentage}% using only ${Math.round((used / allowed) * 100)}% of the time`);
    if ((r.awaySeconds || 0) >= awayHigh) reasons.push(`away ${r.awaySeconds} s and still scored ${r.percentage}%`);
    if (reasons.length) out.push({ id: r.id, student: r.student, percentage: r.percentage, reasons });
  }
  return out;
}

module.exports = { sharedWrongPairs, attemptFlags };
