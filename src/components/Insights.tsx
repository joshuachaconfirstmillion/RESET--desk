import type { AppState } from "../lib/types";
import { nextBestActions, weeklyReview, fmtDuration } from "../lib/speedee";
import { Section } from "./ui";

export function NextBestActions({ s, onGo }: { s: AppState; onGo: (tab: string) => void }) {
  const acts = nextBestActions(s);
  const [first, ...rest] = acts;
  return (
    <Section title="Next best action" hi>
      {first && (
        <button className="li-btn" onClick={() => onGo(first.tab)}>
          <b className="hero-title">{first.title}</b>
          <div className="small mut">{first.detail}</div>
        </button>
      )}
      {rest.length > 0 && (
        <details className="inline-fold">
          <summary>{rest.length} more</summary>
          <ul className="list">
            {rest.map((a) => (
              <li key={a.id}><button className="li-btn" onClick={() => onGo(a.tab)}>
                <b>{a.title}</b><div className="small mut">{a.detail}</div>
              </button></li>
            ))}
          </ul>
        </details>
      )}
    </Section>
  );
}

export function WeeklyReviewCard({ s }: { s: AppState }) {
  const r = weeklyReview(s);
  return (
    <Section title="Weekly review">
      <b>{r.headline}</b>
      <p style={{ margin: "6px 0" }}><span className="badge amber">One fix</span> {r.fix}</p>
      <div className="grid g2">{r.stats.map((x) => <div key={x.label}><div className="mut small">{x.label.toUpperCase()}</div><b>{x.value}</b></div>)}</div>
      {r.slowest && <p className="mut small" style={{ marginBottom: 0 }}>Based on {r.slowest.n} visits to {r.slowest.station}, averaging {fmtDuration(r.slowest.avgMs)}.</p>}
    </Section>
  );
}
