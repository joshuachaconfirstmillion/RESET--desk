import { useState } from "react";
import type { AppState } from "../lib/types";
import { todayISO } from "../lib/logic";
import { CADENCE_DAYS, CADENCE_TEMPLATE, markTouchSent, snoozeLead, touchesDue, upcomingTouches, moveLead } from "../lib/speedee";
import { fillOutreach, OUTREACH } from "../lib/templates";
import { Empty, Section, copyText } from "./ui";

type Set = (f: (s: AppState) => AppState) => void;

export function FollowUps({ s, set }: { s: AppState; set: Set }) {
  const today = todayISO();
  const due = touchesDue(s.shippers, today);
  const upcoming = upcomingTouches(s.shippers, today, 7);
  const [open, setOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState("");
  const patch = (id: string, f: (x: AppState["shippers"][number]) => AppState["shippers"][number]) => set((st) => ({ ...st, shippers: st.shippers.map((x) => (x.id === id ? f(x) : x)) }));
  const researched = s.shippers.filter((x) => !x.touchLog?.length && x.station === "Prospect" && !x.doNotContact).length;
  return (
    <div>
      <div className="card hi">
        <b>The cadence does the remembering.</b>
        <div className="mut small">Touches go out on day {CADENCE_DAYS.join(", ")}. Copy the email, paste it into a Gmail draft, send it from Gmail, then tap "I sent it". Replies stop the cadence automatically when you log them.</div>
      </div>
      <Section title={`Due now (${due.length})`}>
        {due.length === 0 ? <Empty>You're caught up. {researched > 0 ? "Move prospects to Researched on the Load Line to line up tomorrow's intros." : ""}</Empty> : due.map((d) => {
          const t = OUTREACH.find((o) => o.id === d.templateId)!;
          const mail = fillOutreach(t, d.shipper);
          const key = `${d.shipper.id}:${d.day}`;
          return (
            <div className="card" key={key} style={{ marginTop: 10 }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <div><b>{d.shipper.company}</b> <span className="badge amber">{t.title}</span>
                  {d.overdueDays > 0 && <span className="badge red" style={{ marginLeft: 6 }}>{d.overdueDays}d late</span>}</div>
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <button className="btn sm pri" onClick={async () => { await copyText(mail.text); setCopied(key); setTimeout(() => setCopied(""), 1500); }}>{copied === key ? "Copied ✓" : "Copy email"}</button>
                <button className="btn sm" onClick={() => setOpen(open === key ? null : key)}>{open === key ? "Hide" : "Preview"}</button>
                <button className="btn sm" onClick={() => patch(d.shipper.id, (x) => markTouchSent(x, d.day, d.templateId))}>I sent it</button>
                <button className="btn sm" onClick={() => patch(d.shipper.id, (x) => snoozeLead(x, 3, today))}>Snooze 3 days</button>
                <button className="btn sm" onClick={() => patch(d.shipper.id, (x) => moveLead(x, "Call (Joshua)", today))}>They replied: call</button>
              </div>
              {open === key && <pre className="tpl">{mail.text}</pre>}
            </div>
          );
        })}
      </Section>
      <Section title="Coming up this week">
        {upcoming.length === 0 ? <Empty>Nothing scheduled in the next 7 days.</Empty> : (
          <ul className="list small">{upcoming.map((u) => <li key={`${u.shipper.id}:${u.day}`}>{u.dueDate} · {u.shipper.company} · {OUTREACH.find((o) => o.id === CADENCE_TEMPLATE[u.day])?.title}</li>)}</ul>
        )}
      </Section>
      <Section title="The four emails">
        <p className="mut small" style={{ marginTop: 0 }}>Copy-only. Nothing here sends. The app learns which of these gets the most replies as you log them.</p>
        {OUTREACH.map((t) => <details key={t.id} style={{ margin: "8px 0" }}><summary>{t.title}</summary><pre className="tpl">{`Subject: ${t.subject}\n\n${t.body}`}</pre></details>)}
      </Section>
    </div>
  );
}
