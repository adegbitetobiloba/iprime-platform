import { useMemo } from "react";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// A faint, repeated label (student name + code) over the exam. It cannot be clicked and does not hide the questions.
export default function ExamWatermark({ name, code }) {
  const bg = useMemo(() => {
    const label = esc([name, code].filter(Boolean).join(" · ").slice(0, 60));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="280" height="170"><text x="140" y="85" text-anchor="middle" transform="rotate(-25 140 85)" font-family="sans-serif" font-size="14" fill="#7a869a" fill-opacity="0.16">${label}</text></svg>`;
    return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
  }, [name, code]);
  return <div className="exam-watermark" aria-hidden="true" style={{ backgroundImage: bg }} />;
}
