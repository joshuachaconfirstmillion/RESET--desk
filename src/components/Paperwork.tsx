import { useState } from "react";
import { addFile } from "../lib/files";
import { appendNote, applyFields, askDeskAi, clearDeskKey, DeskAiError, getDeskKey, MAX_INPUT, proposals, setDeskKey, withMissing, type AiFields, type AiTask } from "../lib/deskAi";
import type { Load } from "../lib/types";
import { copyText, Field, Section } from "./ui";

export function DeskKeySettings() {
  const [key, setKey] = useState(getDeskKey);
  const [msg, setMsg] = useState("");
  const save = () => {
    setDeskKey(key);
    setKey(getDeskKey());
    setMsg(getDeskKey() ? "Saved on this device only." : "Cleared.");
  };
  const clear = () => {
    clearDeskKey();
    setKey("");
    setMsg("Cleared.");
  };
  return (
    <div className="card">
      <b>Desk AI key</b>
      <p className="mut small">Stored only on this device. Backups do not include it.</p>
      <Field label="Desk AI key" type="password" value={key} onChange={setKey} />
      <div className="row" style={{ marginTop: 8 }}>
        <button type="button" className="btn" onClick={save}>Save key</button>
        <button type="button" className="btn" onClick={clear}>Clear</button>
      </div>
      {msg && <p className="small">{msg}</p>}
    </div>
  );
}

function MissingList({ load }: { load: Load | null }) {
  const missing = load?.ai?.missing;
  if (!missing) return null;
  return (
    <div>
      <b>Missing</b>
      {missing.length === 0 ? <p className="small">Nothing missing.</p> : (
        <ul className="ai-missing" aria-label={load ? `Missing on ${load.loadRef}` : "Missing"}>
          {missing.map((item) => <li key={item}>{item}</li>)}
        </ul>
      )}
    </div>
  );
}

export function PaperworkPanel({ load, loads, onPick, onChange }: {
  load: Load | null;
  loads?: Load[];
  onPick?: (id: string) => void;
  onChange: (id: string, patch: Partial<Load>) => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [offer, setOffer] = useState<AiFields | null>(null);
  const [draft, setDraft] = useState("");
  const [copied, setCopied] = useState(false);

  const run = async (task: AiTask) => {
    if (!load) return;
    setErr(""); setMsg(""); setCopied(false);
    setBusy(true);
    try {
      const result = await askDeskAi(task, text, load);
      const remembered = withMissing(load, result.missing).ai;
      if (task === "extract") {
        onChange(load.id, { ai: remembered });
        setOffer(result.fields);
        setDraft("");
        if (proposals(load, result.fields).length === 0) setMsg("No details found in that paste.");
      } else if (task === "paperwork") {
        setOffer(null);
        setDraft(result.draft);
        const notes = appendNote(load.notes, result.draft);
        onChange(load.id, { ai: remembered, notes });
        const body = result.draft.trim();
        if (body) {
          try {
            await addFile({ ownerType: "load", ownerId: load.id, type: "other", file: new Blob([body], { type: "text/plain" }), name: `${load.loadRef || "load"}-paperwork.txt` });
            setMsg("Saved to this load's notes and documents.");
          } catch (e) {
            setMsg(`Saved to notes. The document could not be stored. ${(e as Error).message}`);
          }
        } else setMsg("No draft came back.");
      } else {
        onChange(load.id, { ai: remembered });
        setOffer(null);
        setDraft("");
        setMsg(result.missing.length === 0 ? "Nothing missing." : "");
      }
    } catch (e) {
      setErr(e instanceof DeskAiError ? e.message : "Could not reach Desk AI. Check your connection and try again.");
    } finally { setBusy(false); }
  };

  const apply = () => {
    if (!load || !offer) return;
    const rows = proposals(load, offer);
    const conflicts = rows.filter((row) => row.current.trim() && row.current.trim() !== row.next.trim());
    const overwrite = conflicts.length > 0 && confirm(`Replace ${conflicts.map((row) => row.label).join(", ")}? Empty fields are filled either way.`);
    if (conflicts.length > 0 && !overwrite) onChange(load.id, applyFields(load, offer, false));
    else onChange(load.id, applyFields(load, offer, conflicts.length > 0));
    setOffer(null);
    setMsg("Applied.");
  };

  const review = load && offer ? proposals(load, offer) : [];
  return (
    <Section title="AI paperwork">
      <p className="mut small">Paste an RFQ or email. Review anything before it changes the load.</p>
      {loads && onPick && (
        <label className="f">Load
          <select aria-label="Load for paperwork" value={load?.id ?? ""} onChange={(e) => onPick(e.target.value)}>
            <option value="">Choose a load</option>
            {loads.map((item) => <option key={item.id} value={item.id}>{item.loadRef} · {item.shipperName || "No shipper"}</option>)}
          </select>
        </label>
      )}
      {!load && <p className="small">Add a load first, then paste the email here.</p>}
      <label className="f">RFQ or email
        <textarea aria-label="RFQ or email" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the shipper's email or RFQ" />
      </label>
      <p className="mut small">{text.trim().length}/{MAX_INPUT}</p>
      <div className="row">
        <button type="button" className="btn" disabled={busy || !load} onClick={() => { void run("extract"); }}>Fill details</button>
        <button type="button" className="btn" disabled={busy || !load} onClick={() => { void run("check"); }}>Check what's missing</button>
        <button type="button" className="btn" disabled={busy || !load} onClick={() => { void run("paperwork"); }}>Prepare paperwork</button>
      </div>
      {err && <p className="err">{err}</p>}
      {msg && <p className="small">{msg}</p>}
      {review.length > 0 && (
        <div>
          <p className="small">Empty fields are filled. A field that already has a value stays unless you confirm.</p>
          <ul className="list">{review.map((row) => (
            <li key={row.field}><b>{row.label}</b><div className="small">{row.current ? `Now: ${row.current}` : "Empty"} → {row.next}</div></li>
          ))}</ul>
          <button type="button" className="btn pri" onClick={apply}>Apply</button>
        </div>
      )}
      {draft.trim() && (
        <div>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <b>Draft</b>
            <button type="button" className="btn sm pri" onClick={async () => { setCopied(await copyText(draft)); }}>{copied ? "Copied ✓" : "Copy"}</button>
          </div>
          <pre className="tpl">{draft}</pre>
        </div>
      )}
      <MissingList load={load} />
    </Section>
  );
}
