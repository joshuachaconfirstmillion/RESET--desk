import { useEffect, useRef, useState } from "react";
import { hasPasscode, isUnlocked, lockNow, MIN_PASSCODE, removePasscode, setPasscode, unlock } from "../lib/lock";
import { replaceState, requestPersistence, resetAll, useAppState } from "../lib/store";
import { parseBackup, todayISO } from "../lib/logic";
import { Analytics, Batches, Contracts, Overview, Pipeline, ShipperDrawer, Shippers } from "./Freight";
import { LoadDrawer, Loads, TemplatesPanel } from "./Loads";
import { Drawer, Field, download } from "./ui";
import { LoadLine } from "./LoadLine";
import { Calls } from "./Calls";
import { FollowUps } from "./FollowUps";
import { Dispatch } from "./Dispatch";
import { Dashboard } from "./Dashboard";

const TABS = ["Overview", "Load Line", "Calls", "Follow-ups", "Loads", "Dispatch", "Dashboard", "Pipeline", "Shippers", "Batches", "Contracts", "Analytics"] as const;
type Tab = (typeof TABS)[number];

function LockScreen({ onDone }: { onDone: () => void }) {
  const first = !hasPasscode();
  const [p1, setP1] = useState(""), [p2, setP2] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try {
      if (first) {
        if (p1 !== p2) throw new Error("Passcodes do not match");
        await setPasscode(p1); onDone();
      } else if (await unlock(p1)) onDone(); else setErr("Wrong passcode");
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  const forgot = () => {
    if (confirm("Reset this device? This erases ALL data stored here (shippers, loads, notes) and the passcode. Import a backup afterwards if you have one.")) { resetAll(); removePasscode(); location.reload(); }
  };
  return (
    <div className="center"><form className="lock card" onSubmit={submit}>
      <div className="brand" style={{ fontSize: 26 }}>RESET <b>Fleet</b></div>
      <a className="site-link" href="https://reset-fleet.pages.dev">RESET site</a>
      <p className="mut small">{first ? `Set a passcode for this device (${MIN_PASSCODE}+ characters). It is stored only here, as a salted hash. Write it down: it cannot be recovered.` : "Enter your passcode."}</p>
      <Field label="Passcode" type="password" value={p1} onChange={setP1} />
      {first && <Field label="Confirm passcode" type="password" value={p2} onChange={setP2} />}
      {err && <p className="err">{err}</p>}
      <button className="btn pri" style={{ width: "100%", marginTop: 12 }} disabled={busy || !p1}>{first ? "Create passcode" : "Unlock"}</button>
      {!first && <p><button type="button" className="btn sm" onClick={forgot}>Forgot passcode (erases this device)</button></p>}
    </form></div>
  );
}

function BackupPanel({ onClose }: { onClose: () => void }) {
  const [s] = useAppState();
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState("");
  const onFile = async (f?: File) => {
    if (!f) return;
    try {
      const d = parseBackup(await f.text());
      if (!confirm(`Replace everything on this device with this backup (${d.shippers.length} shippers, ${d.loads.length} loads)?`)) return;
      replaceState(d); setMsg("Imported.");
    } catch (e) { setMsg(`Import failed: ${(e as Error).message}`); }
  };
  const [pc, setPc] = useState("");
  return (
    <Drawer title="Backup & settings" onClose={onClose}>
      <p className="small">Your data lives only in this browser on this device. Export a backup regularly and keep it somewhere safe (email it to yourself, save to Files or Drive). To move to another phone or computer, export here and import there.</p>
      <div className="row">
        <button className="btn pri" onClick={() => download(`reset-fleet-backup-${todayISO()}.json`, JSON.stringify(s, null, 1), "application/json")}>Export backup</button>
        <button className="btn" onClick={() => file.current?.click()}>Import backup</button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {msg && <p className="small">{msg}</p>}
      <div className="card"><b>Change passcode</b>
        <Field label="New passcode" type="password" value={pc} onChange={setPc} />
        <button className="btn" style={{ marginTop: 8 }} disabled={pc.length < MIN_PASSCODE} onClick={async () => { await setPasscode(pc); setPc(""); setMsg("Passcode changed."); }}>Save new passcode</button>
      </div>
      <p className="mut small">This app never sends email, texts or calls. Not indexed by search engines.</p>
    </Drawer>
  );
}

function Desk({ onLock }: { onLock: () => void }) {
  const [s, set] = useAppState();
  const [tab, setTab] = useState<Tab>(() => (TABS.find((t) => t === decodeURIComponent(location.hash.slice(1))) ?? "Overview"));
  const [shipper, setShipper] = useState<string | null>(null);
  const [load, setLoad] = useState<string | null>(null);
  const [tpl, setTpl] = useState<{ id: string | null } | null>(null);
  const [backup, setBackup] = useState(false);
  useEffect(() => { location.hash = tab; window.scrollTo(0, 0); }, [tab]);
  const tplLoad = tpl?.id ? s.loads.find((l) => l.id === tpl.id) ?? null : null;
  return (
    <>
      <header className="top">
        <div className="top-row">
          <div className="brand">RESET <b>Fleet</b></div>
          <div className="row top-actions"><a className="site-link" href="https://reset-fleet.pages.dev">RESET site</a><button className="btn sm" onClick={() => setBackup(true)}>Backup</button><button className="btn sm" onClick={onLock}>Lock</button></div>
        </div>
        <nav className="tabs" aria-label="Sections">{TABS.map((t) => <button key={t} className={`tab${t === tab ? " on" : ""}`} onClick={() => setTab(t)}>{t}</button>)}</nav>
      </header>
      <main className="wrap">
        {tab === "Overview" && <Overview s={s} onGo={(x) => setTab(x as Tab)} />}
        {tab === "Load Line" && <LoadLine s={s} set={set} onLead={setShipper} onLoad={setLoad} />}
        {tab === "Calls" && <Calls s={s} set={set} />}
        {tab === "Follow-ups" && <FollowUps s={s} set={set} />}
        {tab === "Dispatch" && <Dispatch s={s} set={set} />}
        {tab === "Dashboard" && <Dashboard s={s} onGo={(x) => setTab(x as Tab)} />}
        {tab === "Pipeline" && <Pipeline s={s} onOpen={setShipper} />}
        {tab === "Shippers" && <Shippers s={s} set={set} onOpen={setShipper} />}
        {tab === "Batches" && <Batches s={s} set={set} />}
        {tab === "Contracts" && <Contracts s={s} set={set} />}
        {tab === "Analytics" && <Analytics s={s} onOpen={setShipper} />}
        {tab === "Loads" && <Loads s={s} set={set} onOpen={setLoad} onTemplates={(id) => setTpl({ id })} />}
      </main>
      {shipper && <ShipperDrawer id={shipper} s={s} set={set} onClose={() => setShipper(null)} />}
      {load && <LoadDrawer id={load} s={s} set={set} onClose={() => setLoad(null)} onTemplates={(id) => setTpl({ id })} />}
      {tpl && <TemplatesPanel load={tplLoad} onClose={() => setTpl(null)} />}
      {backup && <BackupPanel onClose={() => setBackup(false)} />}
    </>
  );
}

export default function App() {
  const [ok, setOk] = useState(isUnlocked());
  useEffect(() => { if (ok) requestPersistence(); }, [ok]);
  if (!ok) return <LockScreen onDone={() => setOk(true)} />;
  return <Desk onLock={() => { lockNow(); setOk(false); }} />;
}
