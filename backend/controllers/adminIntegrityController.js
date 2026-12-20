const mongoose = require("mongoose");
const Exam = require("../models/Exam");
const Attempt = require("../models/Attempt");
const AttemptEvent = require("../models/AttemptEvent");
const people = require("../utils/people");
const { normalizePolicy } = require("../utils/guard");
const { summarise } = require("../utils/integritySummary");
const { retentionDays } = require("../utils/retention");
const { sharedWrongPairs, attemptFlags } = require("../utils/patterns");

const isId = (v) => mongoose.isValidObjectId(v);
const serverError = (res, err) => {
  console.error(err);
  res.status(500).json({ error: "Something went wrong. Please try again." });
};

// GET /api/admin/integrity/exams/:id : one row per attempt, with the integrity facts an administrator needs to review.
exports.exam = async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: "Examination not found" });
    const exam = await Exam.findById(req.params.id).select("title guard").lean();
    if (!exam) return res.status(404).json({ error: "Examination not found" });
    const attempts = await Attempt.find({ examId: exam._id }).sort({ createdAt: -1 }).limit(500).lean();
    const users = await people.list(attempts.map((a) => a.userId));
    const byUser = new Map(users.map((u) => [String(u._id), u]));

    const sums = await AttemptEvent.aggregate([
      { $match: { examId: exam._id, attemptId: { $in: attempts.map((a) => a._id) } } },
      { $group: { _id: { a: "$attemptId", t: "$type" }, n: { $sum: 1 }, ms: { $sum: { $ifNull: ["$durationMs", 0] } } } },
    ]);
    const byAttempt = new Map();
    for (const s of sums) {
      const k = String(s._id.a);
      const o = byAttempt.get(k) || { counts: {}, awayMs: 0 };
      o.counts[s._id.t] = s.n;
      if (s._id.t === "away") o.awayMs += s.ms;
      byAttempt.set(k, o);
    }

    const rows = attempts.map((a) => {
        const u = byUser.get(String(a.userId)) || {};
        const ev = byAttempt.get(String(a._id)) || { counts: {}, awayMs: 0 };
        return {
          id: String(a._id),
          student: u.guest ? u.firstName : [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || "Deleted account",
          studentId: u.guest ? "" : u.studentId || "",
          status: a.status, startedAt: a.startedAt, submittedAt: a.submittedAt,
          autoSubmitted: Boolean(a.autoSubmitted), submitReason: a.submitReason || null,
          score: a.score, totalMarks: a.totalMarks, percentage: a.percentage,
          violations: a.violations || 0, maxViolations: normalizePolicy(a.guard || exam.guard).maxViolations,
          lateSynced: Boolean(a.lateSynced), lateSyncedCount: a.lateSyncedCount || 0, lateSyncRejected: a.lateSyncRejected || 0,
          saves: a.saveCount || 0,
          awaySeconds: Math.round(ev.awayMs / 1000),
          counts: ev.counts,
        };
      });
    res.json({ exam: { id: String(exam._id), title: exam.title, guard: normalizePolicy(exam.guard) }, summary: summarise(rows), retentionDays: retentionDays(), attempts: rows });
  } catch (err) { serverError(res, err); }
};

// GET /api/admin/integrity/attempts/:id/events : the timeline of one attempt (oldest first).
exports.events = async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: "Attempt not found" });
    const attempt = await Attempt.findById(req.params.id).lean();
    if (!attempt) return res.status(404).json({ error: "Attempt not found" });
    const events = await AttemptEvent.find({ attemptId: attempt._id }).sort({ at: 1 }).limit(1500).lean();
    res.json({
      attempt: { id: String(attempt._id), status: attempt.status, startedAt: attempt.startedAt, deadline: attempt.deadline, submittedAt: attempt.submittedAt, submitReason: attempt.submitReason || null, violations: attempt.violations || 0, lateSynced: Boolean(attempt.lateSynced) },
      events: events.map((e) => ({ id: String(e._id), type: e.type, source: e.source, at: e.at, clientAt: e.clientAt, durationMs: e.durationMs, counted: Boolean(e.counted), meta: e.meta })),
    });
  } catch (err) { serverError(res, err); }
};


// GET /api/admin/integrity/exams/:id/patterns : answer patterns across the submitted sittings of one exam. Leads, not proof.
exports.patterns = async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: "Examination not found" });
    const exam = await Exam.findById(req.params.id).select("title questions._id questions.correctKey").lean();
    if (!exam) return res.status(404).json({ error: "Examination not found" });
    const attempts = await Attempt.find({ examId: exam._id, status: "submitted" })
      .select("userId answers startedAt submittedAt deadline percentage").limit(500).lean();
    const users = await people.list(attempts.map((a) => a.userId));
    const byUser = new Map(users.map((u) => [String(u._id), u]));
    const away = await AttemptEvent.aggregate([
      { $match: { examId: exam._id, type: "away", attemptId: { $in: attempts.map((a) => a._id) } } },
      { $group: { _id: "$attemptId", ms: { $sum: { $ifNull: ["$durationMs", 0] } } } },
    ]);
    const awayBy = new Map(away.map((x) => [String(x._id), Math.round(x.ms / 1000)]));
    const rows = attempts.map((a) => {
      const u = byUser.get(String(a.userId)) || {};
      return {
        id: String(a._id), userId: String(a.userId),
        student: u.guest ? u.firstName : [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || "Deleted account",
        answers: a.answers, startedAt: a.startedAt, submittedAt: a.submittedAt, deadline: a.deadline, percentage: a.percentage,
        awaySeconds: awayBy.get(String(a._id)) || 0,
      };
    });
    res.json({
      exam: { id: String(exam._id), title: exam.title },
      sample: rows.length,
      pairs: sharedWrongPairs(rows, exam.questions || []),
      flags: attemptFlags(rows),
    });
  } catch (err) { serverError(res, err); }
};
