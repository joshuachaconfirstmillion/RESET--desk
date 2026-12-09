import { useState } from "react";
import { DOC_LABELS, DOC_TYPES, LOAD_STATUSES, type AppState, type DocType, type Load, type LoadStatus } from "../lib/types";
import { atLeastStage, fmtMoney, loadMath, loadsCSV, needsAttention, newLoad, receiveDoc, statusIndex, todayISO, uid } from "../lib/logic";
import { deleteFilesFor } from "../lib/files";
import { Attachments } from "./Attachments";
import { renderTemplate, TEMPLATES } from "../lib/templates";
import { moveLoad, toggleCheck, vetVerdict } from "../lib/speedee";
import type { Station } from "../lib/types";
import { StationPanel, VettingPanel } from "./Station";
import { Bars, Drawer, Empty, Field, Section, copyText, download } from "./ui";
import { PaperworkPanel } from "./Paperwork";

type Set = (f: (s: AppState) => AppState) => void;

export function TemplatesPanel({ load, onClose }: { load: Load | null; onClose: () => void }) {
  const [done, setDone] = useState("");
  return (
    <Drawer title={load ? `Templates · ${load.loadRef}` : "Templates"} onClose={onClose}>
      <div className="banner" style={{ margin: "10px 0" }}>Copy-only. This app never sends email or places calls. Review before sending from your own Gmail.</div>
      <p className="mut small">Filled from {load ? `load ${load.loadRef}` : "no load (all values are placeholders)"}. Anything in [BRACKETS] still needs your input.</p>
      {TEMPLATES.map((t) => {
        const text = renderTemplate(t, load);
        return (
          <div className="card" key={t.id}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <b>{t.title}</b>
              <button className="btn sm pri" onClick={async () => { setDone((await copyText(text)) ? t.id : "fail"); setTimeout(() => setDone(""), 1800); }}>
                {done === t.id ? "Copied ✓" : done === "fail" ? "Copy failed" : "Copy to clipboard"}
              </button>
            </div>
            <pre className="tpl">{text}</pre>
          </div>
        );
      })}
    </Drawer>
  );
}

const money = (v: number | null) => (v === null ? "-" : fmtMoney(v));

const patchLoad = (set: Set, id: string, p: Partial<Load>) => set((st) => ({ ...st, loads: st.loads.map((x) => (x.id === id ? { ...x, ...p } : x)) }));

export function Loads({ s, set, onOpen, onTemplates }: { s: AppState; set: Set; onOpen: (id: string) => void; onTemplates: (id: string | null) => void }) {
  const [filter, setFilter] = useState<string>("All");
  const [adding, setAdding] = useState(false);
  const [paperId, setPaperId] = useState("");
  const attention = needsAttention(s.loads);
  const rows = s.loads.filter((l) => filter === "All" || l.status === filter);
  return (
    <div>
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn pri" onClick={() => setAdding(true)}>Add load</button>
        <button className="btn" onClick={() => onTemplates(null)}>Templates</button>
        <button className="btn" onClick={() => download("loads.csv", loadsCSV(s.loads), "text/csv")}>Export loads CSV</button>
      </div>
      <PaperworkPanel load={s.loads.find((l) => l.id === paperId) ?? null} loads={s.loads} onPick={setPaperId} onChange={(id, p) => patchLoad(set, id, p)} />
      <Section title="Needs attention" hi={attention.length > 0}>
        {attention.length === 0 ? <Empty>Nothing needs attention.</Empty> : (
          <ul className="list">{attention.map((a, i) => (
            <li key={i}><button className="li-btn" onClick={() => onOpen(a.load.id)}><b>{a.load.loadRef} · {a.load.shipperName}</b><div className="small" style={{ color: "var(--paper)" }}>{a.reason}</div></button></li>))}</ul>
        )}
      </Section>
      <Section title="Loads by status"><Bars rows={LOAD_STATUSES.map((st) => ({ label: st, value: s.loads.filter((l) => l.status === st).length }))} /></Section>
      <div className="row" style={{ marginTop: 14 }}>
        {["All", ...LOAD_STATUSES].map((f) => <button key={f} className={`step${filter === f ? " cur" : ""}`} onClick={() => setFilter(f)}>{f}</button>)}
      </div>
      <div className="card">
        {rows.length === 0 ? <Empty>{s.loads.length === 0 ? "No loads yet. Tap Add load once a shipper books." : "No loads with this status."}</Empty> : (
          <ul className="list">{rows.map((l) => {
            const m = loadMath(l);
            return (
              <li key={l.id}><button className="li-btn" onClick={() => onOpen(l.id)}>
                <b>{l.loadRef}</b> · {l.shipperName} <span className="badge amber">{l.status}</span>
                <div className="small mut">{l.origin || "?"} → {l.destination || "?"} · pickup {l.pickupDate || "-"}</div>
                <div className="small">Rate {money(m.rate)} · margin {money(m.margin)} · commission {money(m.commission)}</div>
              </button>
              {l.ai?.missing && l.ai.missing.length > 0 && (
                <ul className="ai-missing" aria-label={`Missing on ${l.loadRef}`}>{l.ai.missing.map((item) => <li key={item}>{item}</li>)}</ul>
              )}
              </li>);
          })}</ul>
        )}
      </div>
      {adding && <AddLoad s={s} set={set} onClose={() => setAdding(false)} onCreated={(id) => { setAdding(false); onOpen(id); }} />}
    </div>
  );
}

function AddLoad({ s, set, onClose, onCreated }: { s: AppState; set: Set; onClose: () => void; onCreated: (id: string) => void }) {
  const [shipperId, setShipperId] = useState("");
  const [name, setName] = useState("");
  const [f, setF] = useState({ origin: "", destination: "", pickupDate: "", deliveryDate: "", equipment: "", shipperRate: "" });
  const shipper = s.shippers.find((x) => x.id === shipperId);
  const finalName = shipper ? shipper.company : name.trim();
  const create = () => {
    const l = newLoad(s.loads, { ...f, prebook: "Carrier sourced", shipperId: shipper?.id ?? null, shipperName: finalName, equipment: f.equipment || shipper?.equipment || "" });
    set((st) => ({
      ...st, loads: [l, ...st.loads],
      shippers: shipper ? st.shippers.map((x) => (x.id === shipper.id ? { ...x, stage: atLeastStage(x.stage, "Load Booked") } : x)) : st.shippers,
    }));
    onCreated(l.id);
  };
  return (
    <Drawer title="Add load" onClose={onClose}>
      <label className="f">Shipper (from list)
        <select value={shipperId} onChange={(e) => setShipperId(e.target.value)}>
          <option value="">- type a name instead -</option>
          {[...s.shippers].sort((a, b) => a.company.localeCompare(b.company)).map((x) => <option key={x.id} value={x.id}>{x.company}</option>)}
        </select>
      </label>
      {!shipper && <Field label="Shipper name" value={name} onChange={setName} />}
      <div className="grid g2">
        <Field label="Origin" value={f.origin} onChange={(v) => setF({ ...f, origin: v })} />
        <Field label="Destination" value={f.destination} onChange={(v) => setF({ ...f, destination: v })} />
        <Field label="Pickup date" type="date" value={f.pickupDate} onChange={(v) => setF({ ...f, pickupDate: v })} />
        <Field label="Delivery date" type="date" value={f.deliveryDate} onChange={(v) => setF({ ...f, deliveryDate: v })} />
        <Field label="Equipment" value={f.equipment} onChange={(v) => setF({ ...f, equipment: v })} />
        <Field label="Shipper rate ($)" type="number" value={f.shipperRate} onChange={(v) => setF({ ...f, shipperRate: v })} />
      </div>
      <p className="mut small">Load # is assigned automatically ({"e.g. "}{newLoad(s.loads).loadRef}) and can be edited later. Linking a shipper moves it to Load Booked.</p>
      <button className="btn pri" disabled={!finalName} onClick={create}>Create load</button>
    </Drawer>
  );
}

export function LoadDrawer({ id, s, set, onClose, onTemplates }: { id: string; s: AppState; set: Set; onClose: () => void; onTemplates: (id: string) => void }) {
  const l = s.loads.find((x) => x.id === id);
  const [cc, setCc] = useState({ location: "", statusNote: "", eta: "", contact: "" });
  if (!l) return null;
  const m = loadMath(l);
  const patch = (p: Partial<Load>) => set((st) => ({ ...st, loads: st.loads.map((x) => (x.id === id ? { ...x, ...p } : x)) }));
  const setStatus = (status: LoadStatus) => {
    const p: Partial<Load> = { status, prebook: null };
    if (status === "Invoiced" && !l.invoicedDate) p.invoicedDate = todayISO();
    if (status === "Paid" && !l.paidDate) p.paidDate = todayISO();
    set((st) => ({
      ...st, loads: st.loads.map((x) => (x.id === id ? { ...x, ...p } : x)),
      shippers: status === "Paid" && l.shipperId ? st.shippers.map((x) => (x.id === l.shipperId ? { ...x, stage: atLeastStage(x.stage, "Paid") } : x)) : st.shippers,
    }));
  };
  const setDoc = (d: DocType, p: Partial<Load["docs"][DocType]>) => patch({ docs: { ...l.docs, [d]: { ...l.docs[d], ...p } } });
  const addCall = () => {
    patch({ checkCalls: [{ id: uid(), calledAt: new Date().toISOString(), ...cc, eta: cc.eta ? new Date(cc.eta).toISOString() : "" }, ...l.checkCalls] });
    setCc({ location: "", statusNote: "", eta: "", contact: "" });
  };
  const del = () => {
    if (!confirm(`Delete load ${l.loadRef}? This cannot be undone.`)) return;
    set((st) => ({ ...st, loads: st.loads.filter((x) => x.id !== id) }));
    void deleteFilesFor("load", id);
    onClose();
  };
  return (
    <Drawer title={`${l.loadRef} · ${l.shipperName}`} onClose={onClose}>
      <div className="stepper" style={{ margin: "12px 0" }}>
        {LOAD_STATUSES.map((st, i) => (
          <button key={st} className={`step ${st === l.status ? "cur" : i < statusIndex(l.status) ? "done" : ""}`} onClick={() => setStatus(st)}>{i + 1}. {st}</button>
        ))}
      </div>
      <StationPanel kind="load" item={l} onToggle={(station, i) => set((st) => ({ ...st, loads: st.loads.map((x) => (x.id === id ? toggleCheck(x, station, i) : x)) }))}
        onMove={(to: Station) => { if (to === "Booked" && vetVerdict(l).status === "hold" && !confirm("This carrier has red flags. Book anyway?")) return; set((st) => ({ ...st, loads: st.loads.map((x) => (x.id === id ? moveLoad(x, to) : x)) })); }} />
      <VettingPanel load={l} onChange={patch} />
      <div className="card hi">
        <div className="grid g2">
          <div><div className="mut small">MARGIN</div><b>{money(m.margin)}</b></div>
          <div><div className="mut small">MARGIN %</div><b>{m.marginPct === null ? "-" : `${(m.marginPct * 100).toFixed(1)}%`}</b></div>
          <div><div className="mut small">COMMISSION</div><b>{money(m.commission)}</b></div>
        </div>
      </div>
      <PaperworkPanel load={l} onChange={(loadId, p) => patchLoad(set, loadId, p)} />
      <button className="btn pri" style={{ marginTop: 12 }} onClick={() => onTemplates(id)}>Templates</button>
      <div className="grid g2" style={{ marginTop: 12 }}>
        <Field label="Load #" value={l.loadRef} onChange={(v) => patch({ loadRef: v })} />
        <Field label="Shipper name" value={l.shipperName} onChange={(v) => patch({ shipperName: v })} />
        <Field label="Carrier" value={l.carrierName} onChange={(v) => patch({ carrierName: v })} />
        <Field label="Carrier contact (name / phone / email)" value={l.carrierContact} onChange={(v) => patch({ carrierContact: v })} />
        <Field label="Equipment" value={l.equipment} onChange={(v) => patch({ equipment: v })} />
        <Field label="Origin" value={l.origin} onChange={(v) => patch({ origin: v })} />
        <Field label="Destination" value={l.destination} onChange={(v) => patch({ destination: v })} />
        <Field label="Pickup date" type="date" value={l.pickupDate} onChange={(v) => patch({ pickupDate: v })} />
        <Field label="Delivery date" type="date" value={l.deliveryDate} onChange={(v) => patch({ deliveryDate: v })} />
        <Field label="Commodity" value={l.commodity} onChange={(v) => patch({ commodity: v })} />
        <Field label="Weight (lbs)" type="number" value={l.weightLbs} onChange={(v) => patch({ weightLbs: v })} />
        <Field label="Shipper rate ($)" type="number" value={l.shipperRate} onChange={(v) => patch({ shipperRate: v })} />
        <Field label="Carrier pay ($)" type="number" value={l.carrierPay} onChange={(v) => patch({ carrierPay: v })} />
        <Field label="Commission split %" type="number" value={l.splitPct} onChange={(v) => patch({ splitPct: v })} help="from your broker agreement" />
        <Field label="Invoiced date" type="date" value={l.invoicedDate} onChange={(v) => patch({ invoicedDate: v })} />
        <Field label="Paid date" type="date" value={l.paidDate} onChange={(v) => patch({ paidDate: v })} />
      </div>
      <Field label="Notes" area value={l.notes} onChange={(v) => patch({ notes: v })} />

      <Section title="Documents">
        {DOC_TYPES.map((d) => (
          <div key={d} className="row" style={{ justifyContent: "space-between" }}>
            <label className="chk"><input type="checkbox" checked={l.docs[d].received} onChange={(e) => setDoc(d, { received: e.target.checked, receivedAt: e.target.checked ? l.docs[d].receivedAt || todayISO() : "" })} /> {DOC_LABELS[d]}</label>
            <input type="date" style={{ width: 170 }} aria-label={`${DOC_LABELS[d]} date`} value={l.docs[d].receivedAt} onChange={(e) => setDoc(d, { receivedAt: e.target.value })} />
          </div>
        ))}
        <Attachments ownerType="load" ownerId={l.id} onTagged={(kind) => { const next = receiveDoc(l, kind); if (next !== l) patch({ docs: next.docs }); }} />
      </Section>

      <Section title="Check-call log (you type these in; the app calls no one)">
        <div className="grid g2">
          <Field label="Location" value={cc.location} onChange={(v) => setCc({ ...cc, location: v })} />
          <Field label="Contact" value={cc.contact} onChange={(v) => setCc({ ...cc, contact: v })} />
          <Field label="ETA" type="datetime-local" value={cc.eta} onChange={(v) => setCc({ ...cc, eta: v })} />
          <Field label="Status note" value={cc.statusNote} onChange={(v) => setCc({ ...cc, statusNote: v })} />
        </div>
        <button className="btn" style={{ marginTop: 8 }} disabled={!cc.location && !cc.statusNote} onClick={addCall}>Add entry</button>
        {l.checkCalls.length === 0 ? <Empty>No check calls logged.</Empty> : (
          <ul className="list" style={{ marginTop: 8 }}>{l.checkCalls.map((c) => (
            <li key={c.id}><div className="small mut">{new Date(c.calledAt).toLocaleString()}{c.contact && ` · ${c.contact}`}</div>
              <div>{c.location}{c.statusNote && ` - ${c.statusNote}`}</div>{c.eta && <div className="small">ETA {new Date(c.eta).toLocaleString()}</div>}
              <button className="btn sm" onClick={() => patch({ checkCalls: l.checkCalls.filter((x) => x.id !== c.id) })}>Remove</button></li>))}</ul>
        )}
      </Section>
      <button className="btn danger" style={{ marginTop: 16 }} onClick={del}>Delete load</button>
    </Drawer>
  );
}
