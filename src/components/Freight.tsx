import { useMemo, useState } from "react";
import { STAGES, LOAD_STATUSES, CONTRACT_STATUSES, type AppState, type Contract, type Shipper, type Stage } from "../lib/types";
import { computeMetrics, daysUntil, fmtMoney, fmtPct, followUpsDue, moveStage, pipelineCSV, todayISO, uid, importMissingSeed } from "../lib/logic";
import { Bars, Drawer, Empty, Field, Metric, Section, download } from "./ui";
import { Attachments } from "./Attachments";
import { moveLead, stationForStage, toggleCheck } from "../lib/speedee";
import { StationPanel } from "./Station";
import { NextBestActions, WeeklyReviewCard } from "./Insights";
import type { Station, LeadStation } from "../lib/types";

type Set = (f: (s: AppState) => AppState) => void;

export function Metrics({ s }: { s: AppState }) {
  const m = computeMetrics(s.shippers, s.loads);
  return (
    <div className="grid g2" style={{ marginTop: 14 }}>
      <Metric label="Emails sent" value={m.emailsSent} />
      <Metric label="Replies" value={m.replies} />
      <Metric label="Reply rate" value={fmtPct(m.replyRate)} />
      <Metric label="Quotes sent" value={m.quotes} />
      <Metric label="Loads booked" value={m.loads} />
      <Metric label="Commission earned" value={fmtMoney(m.commissionEarned)} />
      <Metric label="Commission pending" value={fmtMoney(m.commissionPending)} />
    </div>
  );
}
export const stageRows = (c: Shipper[]) => STAGES.map((st) => ({ label: st, value: c.filter((x) => x.stage === st).length }));

export function Overview({ s, onGo }: { s: AppState; onGo?: (tab: string) => void }) {
  return (
    <div>
      <Metrics s={s} />
      {onGo && <NextBestActions s={s} onGo={onGo} />}
      <Section title="Pipeline funnel"><Bars rows={stageRows(s.shippers)} /></Section>
      {onGo && <WeeklyReviewCard s={s} />}
      <div className="grid g3">
        <div className="card"><div className="mut small">DAILY PACE</div><b>10 intros a day to start, then 20-30 as replies roll in</b></div>
        <div className="card hi"><div className="mut small" style={{ color: "var(--paper)" }}>THE PLAY</div><b>Lock in your broker partner, then fill the Load Line and let the cadence run.</b></div>
      </div>
    </div>
  );
}

export function Pipeline({ s, onOpen }: { s: AppState; onOpen: (id: string) => void }) {
  return (
    <div className="kanban">
      {STAGES.map((st) => {
        const list = s.shippers.filter((c) => c.stage === st);
        return (
          <div className="col" key={st}>
            <h3>{st}<span className="badge">{list.length}</span></h3>
            {list.map((c) => (
              <button className="item" key={c.id} onClick={() => onOpen(c.id)}>
                <b>{c.company}</b><div className="mut small">{c.city} · {c.category}</div>
                {c.doNotContact && <span className="badge red">Do not contact</span>}
              </button>
            ))}
            {list.length === 0 && <Empty>Empty</Empty>}
          </div>
        );
      })}
    </div>
  );
}

export function Shippers({ s, set, onOpen }: { s: AppState; set: Set; onOpen: (id: string) => void }) {
  const [q, setQ] = useState(""), [cat, setCat] = useState(""), [city, setCity] = useState("");
  const cats = [...new Set(s.shippers.map((c) => c.category))].sort();
  const cities = [...new Set(s.shippers.map((c) => c.city))].sort();
  const rows = s.shippers.filter((c) =>
    (!q || `${c.company} ${c.ships} ${c.notes}`.toLowerCase().includes(q.toLowerCase())) && (!cat || c.category === cat) && (!city || c.city === city));
  const reimport = () => {
    const r = importMissingSeed(s);
    if (r.addedShippers + r.addedContracts === 0) { alert("Nothing missing. All seed shippers and contracts are already here."); return; }
    set(() => r.state); alert(`Added ${r.addedShippers} shippers and ${r.addedContracts} contracts. Nothing was deleted.`);
  };
  return (
    <div>
      <div className="card">
        <div className="grid g3">
          <Field label="Search" value={q} onChange={setQ} placeholder="Company, product, notes" />
          <label className="f">Category<select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All</option>{cats.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className="f">City<select value={city} onChange={(e) => setCity(e.target.value)}><option value="">All</option>{cities.map((c) => <option key={c}>{c}</option>)}</select></label>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn" onClick={() => download("pipeline.csv", pipelineCSV(s.shippers), "text/csv")}>Export pipeline CSV</button>
          <button className="btn" onClick={reimport}>Re-import missing seed shippers</button>
          <span className="mut small">{rows.length} of {s.shippers.length}</span>
        </div>
      </div>
      <div className="card">
        {rows.length === 0 ? <Empty>No shippers match.</Empty> : (
          <ul className="list">
            {rows.map((c) => (
              <li key={c.id}><button className="li-btn" onClick={() => onOpen(c.id)}>
                <b>{c.company}</b> <span className="badge">{c.stage}</span> {c.doNotContact && <span className="badge red">DNC</span>}
                <div className="mut small">{c.city} · {c.category}</div><div className="small">{c.ships}</div>
              </button></li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function ShipperDrawer({ id, s, set, onClose }: { id: string; s: AppState; set: Set; onClose: () => void }) {
  const c = s.shippers.find((x) => x.id === id);
  if (!c) return null;
  const patch = (p: Partial<Shipper>) => set((st) => ({ ...st, shippers: st.shippers.map((x) => (x.id === id ? { ...x, ...p } : x)) }));
  const setStage = (stage: Stage) => set((st) => ({ ...st, shippers: st.shippers.map((x) => {
    if (x.id !== id) return x;
    const n = moveStage(x, stage, todayISO());
    return { ...n, station: stationForStage(stage) };
  }) }));
  const move = (to: Station) => set((st) => ({ ...st, shippers: st.shippers.map((x) => (x.id === id ? moveLead(x, to as LeadStation, todayISO()) : x)) }));
  return (
    <Drawer title={c.company} onClose={onClose}>
      <p className="mut small">{c.city} · {c.category}<br />{c.ships}</p>
      <div className="row">
        {c.website && <a href={c.website} target="_blank" rel="noreferrer">Website</a>}
        {c.contactPage && <a href={c.contactPage} target="_blank" rel="noreferrer">Contact page</a>}
        {c.email && <span className="small">{c.email}</span>}
      </div>
      {c.notes && <p className="small">{c.notes}</p>}
      <StationPanel kind="lead" item={c} onToggle={(station, i) => patch(toggleCheck(c, station, i))} onMove={move} />
      <div className="grid g2">
        <Field label="Contact name" value={c.contactName ?? ""} onChange={(v) => patch({ contactName: v })} />
        <Field label="Phone" value={c.phone ?? ""} onChange={(v) => patch({ phone: v })} />
        <Field label="Stage" value={c.stage} options={STAGES} onChange={(v) => setStage(v as Stage)} />
        <Field label="Date emailed" type="date" value={c.dateEmailed} onChange={(v) => patch({ dateEmailed: v })} />
        <Field label="Follow-up 1" type="date" value={c.followUp1} onChange={(v) => patch({ followUp1: v })} />
        <Field label="Follow-up 2" type="date" value={c.followUp2} onChange={(v) => patch({ followUp2: v })} />
        <Field label="Lane" value={c.lane} onChange={(v) => patch({ lane: v })} />
        <Field label="Volume" value={c.volume} onChange={(v) => patch({ volume: v })} />
        <Field label="Equipment" value={c.equipment} onChange={(v) => patch({ equipment: v })} />
        <Field label="Rate quoted" type="number" value={c.rateQuoted} onChange={(v) => patch({ rateQuoted: v })} />
        <Field label="Margin" type="number" value={c.margin} onChange={(v) => patch({ margin: v })} />
        <Field label="Commission" type="number" value={c.commission} onChange={(v) => patch({ commission: v })} />
      </div>
      <Field label="Reply (logging one stops the follow-up cadence)" area value={c.reply} onChange={(v) => patch({ reply: v })} />
      <Field label="My notes" area value={c.userNotes} onChange={(v) => patch({ userNotes: v })} />
      <Section title="Attachments"><Attachments ownerType="shipper" ownerId={c.id} /></Section>
      <label className="chk"><input type="checkbox" checked={c.doNotContact} onChange={(e) => patch({ doNotContact: e.target.checked })} /> Do not contact</label>
    </Drawer>
  );
}

export function Batches({ s, set }: { s: AppState; set: Set }) {
  const today = todayISO();
  const [f, setF] = useState({ date: today, approved: "", sent: "", notes: "" });
  const sentToday = s.batches.filter((b) => b.date === today).reduce((a, b) => a + b.sent, 0);
  const add = () => {
    set((st) => ({ ...st, batches: [{ id: uid(), date: f.date, approved: Number(f.approved) || 0, sent: Number(f.sent) || 0, notes: f.notes }, ...st.batches] }));
    setF({ date: today, approved: "", sent: "", notes: "" });
  };
  return (
    <div>
      <Section title="Today's sends">
        <div className="row" style={{ justifyContent: "space-between" }}><span>{sentToday} sent today</span><span className="mut">cap 25/day</span></div>
        <div className="bar" style={{ height: 16, marginTop: 6 }}><i style={{ width: `${Math.min(100, (sentToday / 25) * 100)}%`, background: sentToday > 25 ? "var(--red)" : undefined }} /></div>
      </Section>
      <Section title="Add batch entry">
        <div className="grid g2">
          <Field label="Date" type="date" value={f.date} onChange={(v) => setF({ ...f, date: v })} />
          <Field label="Approved" type="number" value={f.approved} onChange={(v) => setF({ ...f, approved: v })} />
          <Field label="Sent" type="number" value={f.sent} onChange={(v) => setF({ ...f, sent: v })} />
          <Field label="Notes" value={f.notes} onChange={(v) => setF({ ...f, notes: v })} />
        </div>
        <button className="btn pri" style={{ marginTop: 10 }} disabled={!f.date} onClick={add}>Add batch</button>
      </Section>
      <Section title="Batch log">
        {s.batches.length === 0 ? <Empty>No batches yet - nothing has been sent from this app.</Empty> : (
          <ul className="list">{s.batches.map((b) => (
            <li key={b.id} className="row" style={{ justifyContent: "space-between" }}>
              <div><b>{b.date}</b> · {b.approved} approved · {b.sent} sent{b.notes && <div className="mut small">{b.notes}</div>}</div>
              <button className="btn sm" onClick={() => set((st) => ({ ...st, batches: st.batches.filter((x) => x.id !== b.id) }))}>Delete</button>
            </li>))}</ul>
        )}
      </Section>
      <Section title="How sending works">
        <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
          <li>This app never sends anything. It only logs what you send yourself.</li>
          <li>Batches of 20-30 from the Prospect list, approved by Joshua first.</li>
          <li>Emails go out from his own Gmail, spaced through the day.</li>
          <li>Follow-ups at +4 and +7 business days; max 2 follow-ups.</li>
          <li>Stop on any "no thanks"; opt-outs are honored.</li>
          <li>Sign every email with your name and address, and make it easy to say "no thanks". Never guess an address.</li>
        </ul>
      </Section>
    </div>
  );
}

export function Contracts({ s, set }: { s: AppState; set: Set }) {
  const today = todayISO();
  const groups = useMemo(() => {
    const g = new Map<string, Contract[]>();
    for (const c of s.contracts) g.set(c.group, [...(g.get(c.group) ?? []), c]);
    return [...g.entries()].map(([k, v]) => [k, [...v].sort((a, b) => a.due.localeCompare(b.due))] as const);
  }, [s.contracts]);
  const patch = (id: string, p: Partial<Contract>) => set((st) => ({ ...st, contracts: st.contracts.map((c) => (c.id === id ? { ...c, ...p } : c)) }));
  return (
    <div>
      <div className="card hi small">
        <p style={{ margin: 0 }}>Most government freight contracts must be bid by the licensed broker (SAM.gov registration, own authority and insurance). A freight agent cannot bid directly. Private shippers are the better target.</p>
        <p style={{ marginBottom: 0 }}><b>SAM.gov showed 0 open notices for NAICS 484121, 484122 and 488510 on Dec 2, 2026.</b> Always confirm dates on the official posting.</p>
      </div>
      {s.contracts.length === 0 && <Empty>No contracts. Use "Re-import missing seed shippers" on the Shippers tab.</Empty>}
      {groups.map(([group, list]) => (
        <Section key={group} title={group}>
          {list.map((c) => {
            const d = daysUntil(c.due, today), closed = d <= 0;
            return (
              <div key={c.id} className="card" style={{ borderColor: closed ? "var(--red)" : undefined, opacity: c.status === "Ignored" ? 0.55 : 1 }}>
                <div className="row"><span className="badge amber">{c.fit}</span>
                  <b style={{ color: closed ? "var(--red)" : undefined }}>{d < 0 ? "Closed" : d === 0 ? "Closes today" : `${d} day${d === 1 ? "" : "s"} left`}</b></div>
                <div style={{ marginTop: 6 }}><b>{c.title}</b></div>
                <div className="mut small">{c.buyer} · {c.location}</div>
                <div className="small">Due {c.due}{c.dueNote && <span className="mut"> - {c.dueNote}</span>}</div>
                <p className="mut small">{c.eligibility}</p>
                <div className="grid g2">
                  <Field label="Status" value={c.status} options={CONTRACT_STATUSES} onChange={(v) => patch(c.id, { status: v as Contract["status"] })} />
                  <Field label="My notes" value={c.userNotes} onChange={(v) => patch(c.id, { userNotes: v })} />
                </div>
                <a className="btn sm" style={{ display: "inline-flex", alignItems: "center", marginTop: 8, textDecoration: "none" }} href={c.link} target="_blank" rel="noreferrer">Open posting</a>
              </div>
            );
          })}
        </Section>
      ))}
    </div>
  );
}

export function Analytics({ s, onOpen }: { s: AppState; onOpen: (id: string) => void }) {
  const m = computeMetrics(s.shippers, s.loads);
  const due = followUpsDue(s.shippers, todayISO());
  const cats = [...new Set(s.shippers.map((c) => c.category))].sort();
  return (
    <div>
      <Metrics s={s} />
      <div className="grid g3" style={{ marginTop: 14 }}>
        {m.conversions.map((c) => <Metric key={c.label} label={c.label} value={fmtPct(c.value)} />)}
        <Metric label="Avg margin per load" value={m.avgMargin === null ? "-" : fmtMoney(m.avgMargin)} />
        <Metric label="Avg commission per load" value={m.avgCommission === null ? "-" : fmtMoney(m.avgCommission)} />
      </div>
      <Section title="Pipeline by stage"><Bars rows={stageRows(s.shippers)} /></Section>
      <Section title="Loads by status"><Bars rows={LOAD_STATUSES.map((st) => ({ label: st, value: s.loads.filter((l) => l.status === st).length }))} /></Section>
      <Section title="Shippers by category (Prospect)"><Bars rows={cats.map((c) => ({ label: c, value: s.shippers.filter((x) => x.category === c && x.stage === "Prospect").length }))} /></Section>
      <Section title="Follow-ups due today / overdue">
        {due.length === 0 ? <Empty>No follow-ups due</Empty> : (
          <ul className="list">{due.map((d) => (
            <li key={`${d.card.id}-${d.which}`}><button className="li-btn row" style={{ justifyContent: "space-between" }} onClick={() => onOpen(d.card.id)}>
              <span>{d.card.company} · {d.which}</span><span style={{ color: d.overdue ? "var(--red)" : "var(--paper)" }}>{d.overdue ? `Overdue (${d.date})` : "Today"}</span>
            </button></li>))}</ul>
        )}
      </Section>
    </div>
  );
}
