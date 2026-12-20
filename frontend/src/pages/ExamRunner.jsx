import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Calculator from "../calculator/Calculator.jsx";
import SafeHtml from "../components/SafeHtml.jsx";
import useExamGuard from "../lib/exam/useExamGuard.js";
import useExamControl from "../lib/exam/useExamControl.js";
import ExamWatermark from "../components/ExamWatermark.jsx";
import "../examReliability.css";

const fmt = (s) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = String(m).padStart(2, "0"), ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

// Answers the server has not confirmed yet are also kept on this device (with the time each was given), so closing the
// tab or losing the connection does not lose them. They are sent when the student submits, when time runs out, or when
// the connection returns. Cleared once the attempt ends.
const pendingKey = (id) => `iprime.exam.pending.${id}`;
const readPending = (id) => {
  try {
    const v = JSON.parse(localStorage.getItem(pendingKey(id)) || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch { return {}; }
};
const writePending = (id, obj) => {
  try {
    if (Object.keys(obj).length) localStorage.setItem(pendingKey(id), JSON.stringify(obj));
    else localStorage.removeItem(pendingKey(id));
  } catch { /* storage unavailable (private mode): in-memory retry still works */ }
};

// The examination screen. The countdown is derived from the deadline the SERVER set when the attempt began,
// corrected by the server's clock, so refreshing the page or changing the device clock cannot add time.
export default function ExamRunner() {
  const { id } = useParams();
  const { token, user } = useAuth();
  const navigate = useNavigate();
  const navRef = useRef(navigate); // kept in a ref so a changing navigate function can never trigger a reload of the attempt
  navRef.current = navigate;

  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [answers, setAnswers] = useState({});
  const [flagged, setFlagged] = useState([]);
  const [idx, setIdx] = useState(0);
  const [saveState, setSaveState] = useState({}); // questionId -> "pending" | "failed"
  const [remaining, setRemaining] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [paused, setPaused] = useState(false);   // an administrator paused the exam: the clock is stopped and answers are held
  const [fsAck, setFsAck] = useState(false);
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));

  const offsetRef = useRef(0);        // server clock minus device clock
  const deadlineRef = useRef(0);
  const pausedAtRef = useRef(null);   // server time the exam was paused at, or null
  const inflight = useRef({});
  const pendingRef = useRef({});      // questionId -> { choice?, flagged?, at } not yet confirmed by the server (mirrors localStorage)
  const kickedRef = useRef(false);
  const submittingRef = useRef(false);
  const nextTryRef = useRef(0);
  const submitRef = useRef(() => {});
  const cardRef = useRef(null);
  const confirmBtnRef = useRef(null);
  const answersRef = useRef(answers); answersRef.current = answers;
  const flaggedRef = useRef(flagged); flaggedRef.current = flagged;
  const saveStateRef = useRef(saveState); saveStateRef.current = saveState;

  const serverNow = () => Date.now() + offsetRef.current;
  const clearPending = useCallback(() => { pendingRef.current = {}; writePending(id, {}); }, [id]);

  // Load (or resume) the attempt from the server, then lay any unsent local answers on top of it.
  useEffect(() => {
    let off = false;
    api(`/attempts/${id}`, { token })
      .then((d) => {
        if (off) return;
        if (d.submitted) { writePending(id, {}); navRef.current(`/results/${id}`, { replace: true }); return; }
        offsetRef.current = new Date(d.attempt.serverNow).getTime() - Date.now();
        deadlineRef.current = new Date(d.attempt.deadline).getTime();
        pausedAtRef.current = d.attempt.paused && d.attempt.pausedAt ? new Date(d.attempt.pausedAt).getTime() : null;
        setPaused(Boolean(d.attempt.paused));

        const known = new Set(d.questions.map((x) => x.id));
        const stored = readPending(id);
        const pend = {};
        const mergedAnswers = { ...(d.attempt.answers || {}) };
        let mergedFlags = [...(d.attempt.flagged || [])];
        for (const [qid, p] of Object.entries(stored)) {
          if (!known.has(qid) || !p || typeof p !== "object") continue; // ignore anything that is not part of this attempt
          pend[qid] = p;
          if ("choice" in p) { if (p.choice === null) delete mergedAnswers[qid]; else mergedAnswers[qid] = p.choice; }
          if ("flagged" in p) mergedFlags = p.flagged ? [...new Set([...mergedFlags, qid])] : mergedFlags.filter((x) => x !== qid);
        }
        pendingRef.current = pend;
        writePending(id, pend);
        setAnswers(mergedAnswers);
        setFlagged(mergedFlags);
        setSaveState(Object.fromEntries(Object.keys(pend).map((qid) => [qid, "failed"]))); // "failed" = still has to be sent
        setData(d);
      })
      .catch((e) => { if (!off) setLoadError(e.message); });
    return () => { off = true; };
  }, [id, token]);

  // Saves one change. Never pretends: a failure is shown and retried. The change is also kept on this device, with the
  // time it was made, until the server confirms it. keepAt: a retry must not move the time forward.
  const save = useCallback(async (qid, body, keepAt = false) => {
    const prev = pendingRef.current[qid] || {};
    pendingRef.current[qid] = { ...prev, ...body, at: keepAt && prev.at ? prev.at : new Date(serverNow()).toISOString() };
    writePending(id, pendingRef.current);
    inflight.current[qid] = (inflight.current[qid] || 0) + 1;
    setSaveState((s) => ({ ...s, [qid]: "pending" }));
    try {
      const r = await api(`/attempts/${id}/answers`, { method: "PUT", token, body: { questionId: qid, ...body } });
      offsetRef.current = new Date(r.serverNow).getTime() - Date.now();
      inflight.current[qid] -= 1;
      if (inflight.current[qid] === 0) {
        delete pendingRef.current[qid];
        writePending(id, pendingRef.current);
        setSaveState((s) => { const n = { ...s }; delete n[qid]; return n; });
      }
      return true;
    } catch (e) {
      inflight.current[qid] -= 1;
      if (e.code === "SUBMITTED") { clearPending(); navRef.current(`/results/${id}`, { replace: true }); return false; }
      if (e.code === "EXPIRED") {
        // The closing time has passed. Try to hand over what is still held here; the server decides what may count.
        deadlineRef.current = Math.min(deadlineRef.current, serverNow());
        nextTryRef.current = 0;
        if (inflight.current[qid] === 0) setSaveState((s) => ({ ...s, [qid]: "failed" }));
        return false;
      }
      if (e.code === "TIME_UP") { // the deadline passed on the server: stop plain saves, send everything through submit
        deadlineRef.current = Math.min(deadlineRef.current, serverNow());
        nextTryRef.current = 0;
      }
      if (inflight.current[qid] === 0) setSaveState((s) => ({ ...s, [qid]: "failed" }));
      return false;
    }
  }, [id, token, clearPending]);

  // Re-sends the current local value of every question whose last save failed.
  const retryFailed = useCallback(async () => {
    if (pausedAtRef.current != null) return false; // paused: answers are held until it resumes
    if (deadlineRef.current && serverNow() >= deadlineRef.current) return false; // time is up: handled by submit
    const failed = Object.keys(saveStateRef.current).filter((q) => saveStateRef.current[q] === "failed");
    let ok = true;
    for (const q of failed) {
      const r = await save(q, { choice: answersRef.current[q] ?? null, flagged: flaggedRef.current.includes(q) }, true);
      ok = ok && r;
    }
    return ok;
  }, [save]);

  // Submits through /sync: it hands the server everything this device still holds (each change with the time it was made)
  // and closes the attempt. Before the deadline all of it counts. After it, the server only accepts changes made before
  // the deadline, and only until the reconnection grace period ends. Works the same offline-then-online.
  const submit = useCallback(async (auto) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError("");
    try {
      const entries = Object.entries(pendingRef.current)
        .map(([qid, p]) => ({
          questionId: qid,
          ...("choice" in p ? { choice: p.choice } : {}),
          ...("flagged" in p ? { flagged: p.flagged } : {}),
          ...(p.at ? { answeredAt: p.at } : {}),
        }))
        .filter((e) => "choice" in e || "flagged" in e);
      const r = await api(`/attempts/${id}/sync`, { method: "POST", token, body: { answers: entries } });
      clearPending();
      navRef.current(`/results/${r.result.id}`, { replace: true });
    } catch (e) {
      if (e.code === "SUBMITTED") { clearPending(); navRef.current(`/results/${id}`, { replace: true }); return; }
      setSubmitError(e.message);
      submittingRef.current = false;
      setSubmitting(false);
      if (auto) nextTryRef.current = Date.now() + 5000; // keep trying by itself; a manual submit waits for the student
    }
  }, [id, token, clearPending]);
  submitRef.current = submit;

  // Send answers that were still unsent when the page was last closed, as soon as the attempt is loaded.
  useEffect(() => {
    if (!data || kickedRef.current) return;
    kickedRef.current = true;
    if (Object.keys(pendingRef.current).length) retryFailed();
  }, [data, retryFailed]);

  // Countdown from the server deadline. At zero the answers are locked and submitted automatically (retrying while offline).
  useEffect(() => {
    if (!data) return undefined;
    const tick = () => {
      // While paused the clock is frozen at the moment of the pause.
      const ref = pausedAtRef.current != null ? pausedAtRef.current : serverNow();
      const rem = Math.max(0, Math.ceil((deadlineRef.current - ref) / 1000));
      setRemaining(rem);
      if (pausedAtRef.current == null && rem === 0 && !submittingRef.current && Date.now() >= nextTryRef.current) submitRef.current(true);
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [data]);

  // Retry failed saves in the background.
  useEffect(() => {
    const t = setInterval(() => { if (Object.values(saveStateRef.current).includes("failed")) retryFailed(); }, 6000);
    return () => clearInterval(t);
  }, [retryFailed]);

  // Show connection status; when the connection returns, send what is held (and submit at once if time is already up).
  useEffect(() => {
    const goOnline = () => {
      setOnline(true);
      if (deadlineRef.current && serverNow() >= deadlineRef.current) { nextTryRef.current = 0; submitRef.current(true); }
      else retryFailed();
    };
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => { window.removeEventListener("online", goOnline); window.removeEventListener("offline", goOffline); };
  }, [retryFailed]);

  // Warn before leaving with answers that are not on the server yet.
  useEffect(() => {
    const warn = (e) => { if (Object.keys(pendingRef.current).length) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  useEffect(() => {
    if (!confirming) return undefined;
    confirmBtnRef.current?.focus();
    const onKey = (e) => { if (e.key === "Escape" && !submittingRef.current) setConfirming(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirming]);

  useEffect(() => { cardRef.current?.scrollIntoView({ block: "start" }); }, [idx]);

  // ExamGuard: reports leaving the exam window and similar to the server, which counts violations and applies the exam's limit.
  const guard = useExamGuard({
    id, token,
    policy: data ? data.attempt.guard : null,
    active: Boolean(data) && remaining !== 0 && !paused,
    initialViolations: data ? data.attempt.violations || 0 : 0,
    beforeFlush: retryFailed,
    now: () => Date.now() + offsetRef.current,
  });
  // ExamControl: check in with the server, and receive an administrator's pause, extra time or request to submit.
  useExamControl({
    id, token, active: Boolean(data),
    onState: (r) => {
      if (r.serverNow) offsetRef.current = new Date(r.serverNow).getTime() - Date.now();
      if (r.closed) { navRef.current(`/results/${id}`, { replace: true }); return; }
      deadlineRef.current = new Date(r.deadline).getTime();
      pausedAtRef.current = r.paused && r.pausedAt ? new Date(r.pausedAt).getTime() : null;
      setPaused(Boolean(r.paused));
      if (r.command === "submit" && !submittingRef.current) submitRef.current(true); // answers still on this device are sent with it
    },
  });
  const warnRef = useRef(null);
  useEffect(() => { if (guard.closed) clearPending(); }, [guard.closed, clearPending]);
  useEffect(() => { if (guard.warning) warnRef.current?.focus(); }, [guard.warning]);

  // Return penalty: after a warning the exam stays covered for a short, growing wait (15 s, 30 s, then 60 s). The clock keeps
  // running, so leaving costs real exam time. The end time is kept on this device so a refresh does not skip it.
  const coolKey = `iprime.exam.cool.${id}`;
  const [coolUntil, setCoolUntil] = useState(() => { try { return Number(localStorage.getItem(coolKey)) || 0; } catch { return 0; } });
  const [, setBeat] = useState(0);
  const warnCount = guard.warning ? guard.warning.violations || 1 : 0;
  useEffect(() => {
    if (!warnCount) return;
    const until = Date.now() + Math.min(60, 15 * 2 ** (warnCount - 1)) * 1000;
    setCoolUntil(until);
    try { localStorage.setItem(coolKey, String(until)); } catch { /* storage unavailable */ }
  }, [warnCount, coolKey]);
  useEffect(() => {
    if (coolUntil <= Date.now()) return undefined;
    const t = setInterval(() => { setBeat((b) => b + 1); if (Date.now() >= coolUntil) clearInterval(t); }, 500);
    return () => clearInterval(t);
  }, [coolUntil]);
  const coolLeft = Math.max(0, Math.ceil((coolUntil - Date.now()) / 1000));

  if (loadError) {
    return (
      <section className="section"><div className="container narrow">
        <p className="alert alert-error" role="alert">{loadError}</p>
        <Link to="/exams">Back to examinations</Link>
      </div></section>
    );
  }
  if (!data) return <p className="page-note" role="status">Loading your examination...</p>;

  if (guard.closed) {
    return (
      <section className="section"><div className="container narrow">
        <h1>Your examination has been submitted</h1>
        <p className="runner-timeup" role="alert">
          You left the exam window more than the exam allows ({guard.closed.max || data.attempt.guard.maxViolations} times), so it was submitted automatically. Answers you had already saved were marked.
        </p>
        <p><Link className="btn btn-primary" to={`/results/${id}`}>See my result</Link></p>
      </div></section>
    );
  }

  const questions = data.questions;
  const total = questions.length;
  const q = questions[idx];
  const protect = Boolean(data.attempt.guard.enabled && data.attempt.guard.blockCopyPaste); // content protection: see useExamGuard.js
  const answeredCount = questions.filter((x) => answers[x.id]).length;
  const flaggedCount = questions.filter((x) => flagged.includes(x.id)).length;
  const failedCount = Object.values(saveState).filter((v) => v === "failed").length;
  const unsavedCount = Object.keys(saveState).length;
  const low = remaining !== null && remaining > 0 && remaining <= 300;
  const locked = remaining === 0; // time is up: answers are frozen, only the hand-in is left
  const frozen = locked || paused; // paused by an administrator: nothing can be changed until it resumes
  const st = saveState[q.id];
  const graceMs = new Date(data.attempt.closeAt || data.attempt.deadline).getTime() - new Date(data.attempt.deadline).getTime();
  const reconnectBy = graceMs > 0
    ? new Date(new Date(data.attempt.closeAt).getTime() - offsetRef.current).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : null;
  const pill = !online
    ? { state: "offline", text: "Offline. Answers kept on this device" }
    : failedCount > 0
      ? { state: "failed", text: `${failedCount} not saved` }
      : unsavedCount > 0
        ? { state: "saving", text: "Saving..." }
        : { state: "saved", text: "All answers saved" };

  const choose = (qid, key) => {
    if (frozen) return;
    setAnswers((a) => { const n = { ...a }; if (key === null) delete n[qid]; else n[qid] = key; return n; });
    save(qid, { choice: key });
  };
  const toggleFlag = (qid) => {
    if (frozen) return;
    const on = !flagged.includes(qid);
    setFlagged((f) => (on ? [...f, qid] : f.filter((x) => x !== qid)));
    save(qid, { flagged: on });
  };

  return (
    <div className="runner">
      {data.attempt.guard.enabled && user && (
        <ExamWatermark
          name={[user.firstName, user.lastName].filter(Boolean).join(" ")}
          code={user.studentId || String(id).slice(-6)}
        />
      )}
      <header className="runner-bar">
        <div className="runner-title">
          <strong>{data.exam.title}</strong>
          <span className="muted">{data.exam.subject}</span>
        </div>
        <div className={`timer${low ? " timer-low" : ""}`} role="timer">
          <span className="sr-only">Time remaining: </span>
          <span className="timer-num">{fmt(remaining ?? 0)}</span>
          {low && <span className="timer-note">Time is running low</span>}
        </div>
        <span className="save-pill" data-state={pill.state} role="status" aria-live="polite">{pill.text}</span>
        {data.attempt.guard.enabled && guard.violations > 0 && (
          <span className="guard-count" role="status">Warnings: {guard.violations} of {data.attempt.guard.maxViolations}</span>
        )}
        <div className="runner-actions">
          <Calculator />
          {!frozen && <button type="button" className="btn btn-primary btn-sm" onClick={() => setConfirming(true)}>Submit</button>}
        </div>
      </header>

      {locked && (
        <p className="runner-timeup" role="alert">
          {!online
            ? "Time is up. You are offline."
            : submitError
              ? "Time is up. We could not reach the server yet, and we keep trying."
              : "Time is up. Submitting your answers..."}
          <small>
            {!online || submitError
              ? `Your answers are safe on this device and will be submitted automatically as soon as you are connected.${reconnectBy ? ` Please reconnect by ${reconnectBy}.` : ""} Keep this page open, or reopen the exam when you are back online.`
              : "Your answers are locked."}
          </small>
        </p>
      )}

      {!locked && !online && (
        <p className="runner-offline" role="status">
          You are offline. Keep answering: your answers are kept on this device and will be sent automatically when you reconnect. The timer keeps running.
        </p>
      )}

      {!locked && online && failedCount > 0 && (
        <p className="alert alert-error runner-alert" role="alert">
          {failedCount} answer{failedCount > 1 ? "s have" : " has"} not been saved. Check your connection.{" "}
          <button type="button" className="link-btn" onClick={retryFailed}>Retry now</button>
        </p>
      )}

      <div className="runner-body">
        <section className={`q-card${protect ? " protect-text" : ""}`} ref={cardRef} aria-labelledby="q-title">
          <p className="q-meta">
            <span id="q-title">Question {idx + 1} of {total}</span>
            {q.subject && <span style={{ fontWeight: 700 }}>{q.subject}</span>}
            <span>{q.marks} {q.marks === 1 ? "mark" : "marks"}</span>
          </p>
          <SafeHtml className="q-text" html={q.textHtml} text={q.text} />

          <fieldset className="options" disabled={frozen}>
            <legend className="sr-only">Choose your answer</legend>
            {q.options.map((o) => (
              <label key={o.key} className={`option${answers[q.id] === o.key ? " is-selected" : ""}`}>
                <input type="radio" name={`q-${q.id}`} value={o.key} checked={answers[q.id] === o.key} onChange={() => choose(q.id, o.key)} />
                <span className="option-key">{o.label || o.key}</span>
                <SafeHtml as="span" inline className="option-text" html={o.html} text={o.text} />
              </label>
            ))}
          </fieldset>

          <div className="q-tools">
            <label className="flag-toggle">
              <input type="checkbox" checked={flagged.includes(q.id)} onChange={() => toggleFlag(q.id)} disabled={frozen} /> Mark for review
            </label>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => choose(q.id, null)} disabled={frozen || !answers[q.id]}>Clear answer</button>
            <span className="save-status" role="status">
              {st === "pending" ? "Saving..." : st === "failed" ? "Not saved" : answers[q.id] ? "Saved" : ""}
            </span>
          </div>

          <div className="q-nav">
            <button type="button" className="btn btn-secondary" onClick={() => setIdx((i) => Math.max(0, i - 1))} disabled={idx === 0}>Previous</button>
            {idx < total - 1 ? (
              <button type="button" className="btn btn-primary" onClick={() => setIdx((i) => Math.min(total - 1, i + 1))}>Next</button>
            ) : (
              !frozen && <button type="button" className="btn btn-primary" onClick={() => setConfirming(true)}>Finish and submit</button>
            )}
          </div>
        </section>

        <aside className="palette-card" aria-label="Question navigator">
          <h2>Questions</h2>
          <p className="muted palette-count">{answeredCount} of {total} answered</p>
          <ol className="palette">
            {questions.map((x, i) => {
              const a = Boolean(answers[x.id]);
              const f = flagged.includes(x.id);
              return (
                <li key={x.id}>
                  <button
                    type="button"
                    className={`palette-btn${a ? " is-answered" : ""}${f ? " is-flagged" : ""}${i === idx ? " is-current" : ""}`}
                    aria-current={i === idx ? "true" : undefined}
                    aria-label={`Question ${i + 1}, ${a ? "answered" : "not answered"}${f ? ", marked for review" : ""}`}
                    onClick={() => setIdx(i)}
                  >
                    {i + 1}
                  </button>
                </li>
              );
            })}
          </ol>
          <ul className="palette-key">
            <li><span className="key-swatch is-answered" aria-hidden="true" /> Answered</li>
            <li><span className="key-swatch" aria-hidden="true" /> Not answered</li>
            <li><span className="key-swatch is-flagged" aria-hidden="true" /> Marked for review</li>
          </ul>
        </aside>
      </div>

      {paused && !locked && (
        <div className="dialog-overlay">
          <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="pause-title">
            <h2 id="pause-title">Examination paused</h2>
            <p>Your invigilator has paused the examination. Your time is stopped and your answers are safe. Please wait: it will carry on by itself when it resumes. You do not need to do anything.</p>
          </div>
        </div>
      )}

      {coolLeft > 0 && !guard.warning && !locked && !paused && (
        <div className="dialog-overlay">
          <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="cool-title">
            <h2 id="cool-title">Please wait {coolLeft} s</h2>
            <p>You left the exam window, so the exam stays covered for a short time. Your clock is still running.</p>
          </div>
        </div>
      )}

      {guard.warning && !locked && !paused && (
        <div className="dialog-overlay">
          <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="guard-title" aria-describedby="guard-text">
            <h2 id="guard-title">Warning {guard.warning.violations} of {guard.warning.max}</h2>
            <p id="guard-text">
              You left the exam window. This has been recorded.{" "}
              {data.attempt.guard.autoSubmit
                ? `${guard.warning.remaining} more and your examination will be submitted automatically.`
                : "Your examiner will see this."}
            </p>
            <div className="form-actions">
              <button type="button" className="btn btn-primary" ref={warnRef} onClick={guard.dismissWarning} disabled={coolLeft > 0}>
                {coolLeft > 0 ? `Please wait ${coolLeft} s` : "I understand, return to the exam"}
              </button>
            </div>
          </div>
        </div>
      )}

      {guard.fullscreenUnsupported && !fsAck && !locked && (
        <div className="dialog-overlay">
          <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="nofs-title">
            <h2 id="nofs-title">Stay on this page</h2>
            <p>Your phone cannot show this exam in fullscreen. Do not switch apps, open another tab or lock your screen. Each time you leave is recorded and counts as a warning, and the exam is submitted automatically at the limit.</p>
            <div className="form-actions">
              <button type="button" className="btn btn-primary" onClick={() => setFsAck(true)}>I understand, continue</button>
            </div>
          </div>
        </div>
      )}

      {guard.needFullscreen && !locked && (
        <div className="dialog-overlay">
          <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="fs-title">
            <h2 id="fs-title">Fullscreen is required</h2>
            <p>This examination must be taken in fullscreen. Your time keeps running. Leaving fullscreen is recorded and counts as a warning.</p>
            <div className="form-actions">
              <button type="button" className="btn btn-primary" onClick={guard.enterFullscreen}>Go fullscreen and continue</button>
            </div>
          </div>
        </div>
      )}

      {confirming && !locked && (
        <div className="dialog-overlay">
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
            <h2 id="confirm-title">Submit your examination?</h2>
            <ul className="plain-list">
              <li><strong>{answeredCount}</strong> of {total} questions answered</li>
              <li><strong>{total - answeredCount}</strong> unanswered</li>
              {flaggedCount > 0 && <li><strong>{flaggedCount}</strong> marked for review</li>}
              <li>Time left: <strong>{fmt(remaining ?? 0)}</strong></li>
            </ul>
            {!online && <p className="alert alert-error" role="alert">You are offline, so the exam cannot be submitted yet. Your answers are kept on this device. Reconnect to submit, or keep answering: if time runs out first, it will be submitted automatically when you reconnect.</p>}
            {submitError && <p className="alert alert-error" role="alert">{submitError}</p>}
            <p className="muted">You cannot change your answers after submitting.</p>
            <div className="form-actions">
              <button type="button" className="btn btn-primary" ref={confirmBtnRef} onClick={() => submit(false)} disabled={submitting} aria-busy={submitting}>
                {submitting ? "Submitting..." : "Submit now"}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setConfirming(false)} disabled={submitting}>Keep working</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
