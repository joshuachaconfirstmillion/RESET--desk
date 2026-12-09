import { useCallback, useEffect, useRef, useState } from "react";
import { hasPasscode, hiddenTooLong, idleTooLong, isUnlocked, lockNow, MIN_PASSCODE, removePasscode, setPasscode, unlock, watchIdleLock } from "../lib/lock";
import { releaseCachedState, replaceState, requestPersistence, resetAll, useAppState } from "../lib/store";
import { isLargeBackup, readBackup, todayISO } from "../lib/logic";
import { exportAttachmentBackups, formatBytes, replaceAllFiles, storageReport } from "../lib/files";
import { Analytics, Batches, Contracts, Overview, Pipeline, ShipperDrawer, Shippers } from "./Freight";
import { LoadDrawer, Loads, TemplatesPanel } from "./Loads";
import { Drawer, Field, download } from "./ui";
import { LoadLine } from "./LoadLine";
import { Calls } from "./Calls";
import { FollowUps } from "./FollowUps";
import { Dispatch } from "./Dispatch";
import { Dashboard } from "./Dashboard";
import { Documents } from "./Documents";
import { DeskKeySettings } from "./Paperwork";

const PRIMARY = ["Dashboard", "Load Line", "Calls", "Loads", "Documents"] as const;
const MORE = ["Follow-ups", "Dispatch", "Overview", "Pipeline", "Shippers", "Batches", "Contracts", "Analytics"] as const;
const TABS = [...PRIMARY, ...MORE] as const;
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
    if (confirm("Reset this device? This erases ALL data stored here (shippers, loads, notes, documents) and the passcode. Import a backup afterwards if you have one.")) { resetAll(); removePasscode(); location.reload(); }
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
      <a className="site-link back-home" href="https://reset-fleet.pages.dev">Back to home</a>
    </form></div>
  );
}

function BackupPanel({ onClose }: { onClose: () => void }) {
  const [s] = useAppState();
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState("");
  const [used, setUsed] = useState("");
  useEffect(() => {
    void storageReport().then((r) => {
      const quota = r.quota ? ` · device storage ${formatBytes(r.usage ?? 0)} of ${formatBytes(r.quota)}` : "";
      setUsed(`${r.count} document${r.count === 1 ? "" : "s"} · ${formatBytes(r.filesBytes)}${quota}`);
    });
  }, []);
  const onFile = async (f?: File) => {
    if (!f) return;
    try {
      const { state: d, attachments } = readBackup(await f.text());
      const docs = attachments === null ? "" : `, ${attachments.length} document${attachments.length === 1 ? "" : "s"}`;
      if (!confirm(`Replace everything on this device with this backup (${d.shippers.length} shippers, ${d.loads.length} loads${docs})?`)) return;
      replaceState(d);
      if (attachments) {
        try { await replaceAllFiles(attachments); setMsg("Imported, including documents."); }
        catch (e) { setMsg(`Desk data imported, but documents could not all be saved. ${(e as Error).message}`); }
      } else setMsg("Imported. This backup had no documents, so files already on this device were kept.");
    } catch (e) { setMsg(`Import failed: ${(e as Error).message}`); }
  };
  const onExport = async () => {
    try {
      const attachments = await exportAttachmentBackups();
      const text = JSON.stringify({ ...s, attachments });
      const bytes = new Blob([text]).size;
      if (isLargeBackup(bytes) && !confirm(`This backup is about ${formatBytes(bytes)} because it includes documents. Large files can be slow to email or save. Export anyway?`)) return;
      download(`reset-fleet-backup-${todayISO()}.json`, text, "application/json");
      setMsg(bytes > 1_500_000 ? `Exported ${formatBytes(bytes)}. Keep this file somewhere safe.` : "Exported.");
    } catch (e) { setMsg(`Export failed: ${(e as Error).message}`); }
  };
  const [pc, setPc] = useState("");
  return (
    <Drawer title="Backup & settings" onClose={onClose}>
      <p className="small">Your data lives only in this browser on this device. Export a backup regularly and keep it somewhere safe (email it to yourself, save to Files or Drive). To move to another phone or computer, export here and import there. Documents are included in the file.</p>
      {used && <p className="small">{used}</p>}
      <div className="row">
        <button className="btn pri" onClick={() => { void onExport(); }}>Export backup</button>
        <button className="btn" onClick={() => file.current?.click()}>Import backup</button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {msg && <p className="small">{msg}</p>}
      <DeskKeySettings />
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
  const [tab, setTab] = useState<Tab>(() => (TABS.find((t) => t === decodeURIComponent(location.hash.slice(1))) ?? "Dashboard"));
  const [moreOpen, setMoreOpen] = useState(false);
  const [shipper, setShipper] = useState<string | null>(null);
  const [load, setLoad] = useState<string | null>(null);
  const [tpl, setTpl] = useState<{ id: string | null } | null>(null);
  const [backup, setBackup] = useState(false);
  useEffect(() => { location.hash = tab; window.scrollTo(0, 0); }, [tab]);
  const go = (t: Tab) => { setTab(t); setMoreOpen(false); };
  const tplLoad = tpl?.id ? s.loads.find((l) => l.id === tpl.id) ?? null : null;
  return (
    <>
      <header className="top">
        <div className="top-row">
          <div className="brand">RESET <b>Fleet</b></div>
          <div className="row top-actions">
            <a className="site-link" href="https://reset-fleet.pages.dev">RESET site</a>
            <button type="button" className="btn sm" onClick={() => setBackup(true)}>Backup</button>
            <button type="button" className="btn logout" onClick={onLock}>Log out</button>
          </div>
        </div>
        <div className="tab-bar">
          <nav className="tabs" aria-label="Sections">
            {PRIMARY.map((t) => <button key={t} className={`tab${t === tab ? " on" : ""}`} onClick={() => go(t)}>{t}</button>)}
          </nav>
          <button className={`tab more-tab${moreOpen || MORE.includes(tab as typeof MORE[number]) ? " on" : ""}`} aria-expanded={moreOpen} onClick={() => setMoreOpen((v) => !v)}>More</button>
        </div>
        {moreOpen && (
          <div className="more-sheet" role="menu">
            {MORE.map((t) => <button key={t} role="menuitem" className={`more-item${t === tab ? " on" : ""}`} onClick={() => go(t)}>{t}</button>)}
          </div>
        )}
      </header>
      <main className="wrap">
        {(MORE as readonly string[]).includes(tab) && <p className="page-kicker">{tab}</p>}
        {tab === "Overview" && <Overview s={s} onGo={(x) => go(x as Tab)} />}
        {tab === "Load Line" && <LoadLine s={s} set={set} onLead={setShipper} onLoad={setLoad} />}
        {tab === "Calls" && <Calls s={s} set={set} />}
        {tab === "Follow-ups" && <FollowUps s={s} set={set} />}
        {tab === "Dispatch" && <Dispatch s={s} set={set} />}
        {tab === "Dashboard" && <Dashboard s={s} onGo={(x) => go(x as Tab)} />}
        {tab === "Pipeline" && <Pipeline s={s} onOpen={setShipper} />}
        {tab === "Shippers" && <Shippers s={s} set={set} onOpen={setShipper} />}
        {tab === "Batches" && <Batches s={s} set={set} />}
        {tab === "Contracts" && <Contracts s={s} set={set} />}
        {tab === "Analytics" && <Analytics s={s} onOpen={setShipper} />}
        {tab === "Loads" && <Loads s={s} set={set} onOpen={setLoad} onTemplates={(id) => setTpl({ id })} />}
        {tab === "Documents" && <Documents s={s} onOpenLoad={setLoad} onOpenShipper={setShipper} />}
      </main>
      {shipper && <ShipperDrawer id={shipper} s={s} set={set} onClose={() => setShipper(null)} />}
      {load && <LoadDrawer id={load} s={s} set={set} onClose={() => setLoad(null)} onTemplates={(id) => setTpl({ id })} />}
      {tpl && <TemplatesPanel load={tplLoad} onClose={() => setTpl(null)} />}
      {backup && <BackupPanel onClose={() => setBackup(false)} />}
    </>
  );
}

function useAutoLock(enabled: boolean, onLock: () => void) {
  const onLockRef = useRef(onLock);
  onLockRef.current = onLock;
  useEffect(() => {
    if (!enabled) return;
    return watchIdleLock(() => onLockRef.current());
  }, [enabled]);
}

function initiallyUnlocked(): boolean {
  if (!isUnlocked()) return false;
  if (hiddenTooLong() || idleTooLong()) {
    lockNow();
    return false;
  }
  return true;
}

export default function App() {
  const [ok, setOk] = useState(initiallyUnlocked);
  const lock = useCallback(() => {
    lockNow();
    releaseCachedState();
    setOk(false);
  }, []);
  useEffect(() => {
    if (ok) requestPersistence();
    else releaseCachedState();
  }, [ok]);
  useAutoLock(ok, lock);
  if (!ok) return <LockScreen onDone={() => setOk(true)} />;
  return <Desk onLock={lock} />;
}
