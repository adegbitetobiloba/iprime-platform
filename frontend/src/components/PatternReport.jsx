import { useFetch } from "../useFetch.js";

export default function PatternReport({ examId }) {
  const { data, error, loading } = useFetch(`/admin/integrity/exams/${examId}/patterns`);
  if (loading) return <div className="exam-card skeleton" aria-hidden="true" />;
  if (error) return <p className="alert alert-error" role="alert">The pattern report could not be loaded: {error}</p>;
  const empty = data.pairs.length === 0 && data.flags.length === 0;
  return (
    <section className="panel aa-block" aria-labelledby="aa-patterns">
      <h2 className="panel-title" id="aa-patterns">Answer patterns</h2>
      <p className="muted sd-small">
        Compared {data.sample} submitted sittings. These are leads for a person to check, not proof. Students may share wrong answers by chance, and
        this never changes a score.
      </p>
      {empty && <p className="muted">No unusual patterns found.</p>}
      {data.pairs.length > 0 && (
        <>
          <h3>Same wrong answers</h3>
          <ul className="sd-list">
            {data.pairs.map((p, i) => (
              <li key={i} className="sd-row">
                <div>
                  <strong>{p.a}</strong> and <strong>{p.b}</strong>
                  <span className="muted">same wrong answer on {p.same} of {p.bothWrong} questions both got wrong</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {data.flags.length > 0 && (
        <>
          <h3>Single sittings worth a look</h3>
          <ul className="sd-list">
            {data.flags.map((f) => (
              <li key={f.id} className="sd-row">
                <div><strong>{f.student}</strong><span className="muted">{f.reasons.join(" · ")}</span></div>
                <strong>{f.percentage}%</strong>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
