import { useState } from "react";
import { CALL_OUTCOMES, type AppState } from "../lib/types";
import { todayISO } from "../lib/logic";
import { applyCallOutcome, bestCallHours, buildCallBlocks, callScript, fmtHour, KIND_LABEL, type CallItem } from "../lib/speedee";
import { Empty, Section, copyText } from "./ui";

type Set = (f: (s: AppState) => AppState) => void;

function CallCard({ s, item, onOutcome }: { s: AppState; item: CallItem; onOutcome: (o: (typeof CALL_OUTCOMES)[number]) => void }) {
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState(false);
  const sh = s.shippers.find((x) => x.id === item.shipperId);
  const load = s.loads.find((x) => x.id === item.loadId);
  const sc = callScript(item.kind, { name: sh?.company ?? item.name, contact: item.contact, ships: sh?.ships, lane: sh?.lane || (load ? `${load.origin} to ${load.destination}` : ""), rate: sh?.rateQuoted });
  const text = [sc.opener, ...sc.lines, sc.ask, "", `If voicemail: ${sc.voicemail}`].join("\n");
  return (
    <div className="card" style={{ marginTop: 10 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div><b>{item.name}</b> <span className="badge amber">{KIND_LABEL[item.kind]}</span> <span className="mut small">~{item.minutes} min</span></div>
        {item.phone && <a className="btn sm pri" style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }} href={`tel:${item.phone}`}>Dial {item.phone}</a>}
      </div>
      <div className="small mut">{item.reason}{item.contact ? ` · ask for ${item.contact}` : ""}</div>
      <button className="btn sm" style={{ marginTop: 8 }} onClick={() => setShow(!show)}>{show ? "Hide script" : "Show script"}</button>
      {show && (
        <div style={{ marginTop: 8 }}>
          <pre className="tpl">{text}</pre>
          <button className="btn sm" onClick={async () => { setCopied(await copyText(text)); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Copied ✓" : "Copy script"}</button>
        </div>
      )}
      <div className="row" style={{ marginTop: 10 }}>
        {CALL_OUTCOMES.map((o) => <button key={o} className={`step${o === "Booked" ? " cur" : ""}`} onClick={() => onOutcome(o)}>{o}</button>)}
      </div>
    </div>
  );
}

export function Calls({ s, set }: { s: AppState; set: Set }) {
  const now = new Date();
  const { blocks, overflow } = buildCallBlocks(s, now);
  const today = todayISO(now);
  const todays = s.calls.filter((c) => todayISO(new Date(c.at)) === today);
  const best = bestCallHours(s.calls)[0];
  const total = blocks.reduce((a, b) => a + b.used, 0);
  return (
    <div>
      <div className="card hi">
        <b>Today: two short blocks, about {total} minutes of calling.</b>
        <div className="mut small">The AI picked who's warmest and wrote the opener. You just dial, talk, and tap the outcome.{best ? ` Your best hour so far is ${fmtHour(best.hour)}.` : " Log a few calls and I'll learn your best hours."}</div>
      </div>
      {blocks.map((b) => (
        <Section key={b.label} title={`${b.label} · ${b.start} · ${b.used}/${b.minutes} min`}>
          {b.items.length === 0 ? <Empty>No one queued for this block. Move leads to Call (Joshua) or Quote on the Load Line.</Empty> : b.items.map((it) => (
            <CallCard key={it.key} s={s} item={it} onOutcome={(o) => set((st) => applyCallOutcome(st, it, o))} />
          ))}
        </Section>
      ))}
      {overflow > 0 && <p className="mut small">{overflow} more waiting for tomorrow's blocks.</p>}
      <Section title="Calls logged today">
        {todays.length === 0 ? <Empty>No calls logged yet today.</Empty> : (
          <ul className="list small">{todays.map((c) => <li key={c.id}>{new Date(c.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · {c.name} · {KIND_LABEL[c.kind]} → <b>{c.outcome}</b></li>)}</ul>
        )}
      </Section>
    </div>
  );
}
