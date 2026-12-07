import { STATIONS, type Load, type LogStation, type Shipper, type Station } from "../lib/types";
import { VET_CHECKS, VET_FLAGS, STATION_INFO, checklistProgress, checkKey, fmtDuration, leadStation, loadStation, nextStation, saferUrl, stationOwner, toggleCheck, vetVerdict, NEW_AUTHORITY_DAYS } from "../lib/speedee";
import { Field, Section } from "./ui";

export const OwnerBadge = ({ station }: { station: LogStation }) => {
  const o = stationOwner(station);
  return <span className={`badge ${o === "Joshua" ? "amber" : "green"}`}>{o === "Joshua" ? "Joshua" : "AI-prep"}</span>;
};

const idx = (s: Station) => STATIONS.indexOf(s);

export function StationPanel({ kind, item, onToggle, onMove }: {
  kind: "lead" | "load"; item: Shipper | Load; onToggle: (station: Station, i: number) => void; onMove: (to: Station) => void;
}) {
  const st = (kind === "lead" ? leadStation(item as Shipper) : loadStation(item as Load)) as LogStation;
  const log = item.stationLog ?? [];
  const now = Date.now();
  if (st === "Won") return (
    <Section title="Load Line"><p style={{ margin: 0 }}>Won. This shipper has a load on the line. Follow it in the Loads tab.</p></Section>
  );
  const info = STATION_INFO[st];
  const prog = checklistProgress(item, st);
  const nxt = nextStation(st);
  return (
    <Section title="Load Line" hi>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div><b style={{ fontSize: 18 }}>{st}</b> <OwnerBadge station={st} /></div>
        <span className="mut small">{prog.done}/{prog.total} done</span>
      </div>
      <p className="mut small" style={{ margin: "4px 0 8px" }}>{info.blurb}</p>
      {info.checklist.map((label, i) => (
        <label className="chk" key={i}>
          <input type="checkbox" checked={!!item.checks?.[checkKey(st, i)]} onChange={() => onToggle(st, i)} /> {label}
        </label>
      ))}
      <div className="row" style={{ marginTop: 8 }}>
        {nxt && <button className="btn pri" onClick={() => onMove(nxt)}>Move to {nxt} →</button>}
        <select style={{ width: "auto" }} value={st} onChange={(e) => onMove(e.target.value as Station)} aria-label="Move to station">
          {STATIONS.filter((s) => (kind === "lead" ? idx(s) < 6 : idx(s) >= 6)).map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      {log.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <div className="mut small">TIME AT EACH STATION</div>
          <ul className="list small">
            {log.map((e, k) => {
              const end = log[k + 1] ? Date.parse(log[k + 1].at) : now;
              return <li key={k}>{e.station} <span className="mut">· {new Date(e.at).toLocaleString()} · {fmtDuration(end - Date.parse(e.at))}{log[k + 1] ? "" : " (now)"}</span></li>;
            })}
          </ul>
        </div>
      )}
    </Section>
  );
}

export function VettingPanel({ load, onChange }: { load: Load; onChange: (p: Partial<Load>) => void }) {
  const v = load.vet ?? { checks: {}, flags: {} };
  const verdict = vetVerdict(load);
  const set = (kind: "checks" | "flags", id: string) => onChange({ vet: { ...v, [kind]: { ...v[kind], [id]: !v[kind][id] } } });
  const color = verdict.status === "clear" ? "green" : verdict.status === "hold" ? "red" : "";
  return (
    <Section title="Carrier vetting" hi={verdict.status === "hold"}>
      <div className="grid g2">
        <Field label="Carrier MC #" value={load.carrierMc} onChange={(x) => onChange({ carrierMc: x })} />
        <Field label="Carrier DOT #" value={load.carrierDot ?? ""} onChange={(x) => onChange({ carrierDot: x })} />
        <Field label="Authority start date" type="date" value={load.authorityStart ?? ""} onChange={(x) => onChange({ authorityStart: x })} help={`Under ${NEW_AUTHORITY_DAYS} days old is flagged.`} />
      </div>
      <p>
        <a className="btn pri" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }} href={saferUrl(load.carrierMc, load.carrierDot ?? "")} target="_blank" rel="noreferrer">
          Open FMCSA SAFER snapshot
        </a>{" "}
        <a className="small" href="https://safer.fmcsa.dot.gov/CompanySnapshot.aspx" target="_blank" rel="noreferrer">search by hand</a>
      </p>
      <div className="row" style={{ marginBottom: 6 }}>
        <span className={`badge ${color}`}>{verdict.status === "clear" ? "Clear to book" : verdict.status === "hold" ? "Hold: resolve red flags" : "Keep vetting"}</span>
        <span className="mut small">{verdict.done}/{verdict.total} checks</span>
      </div>
      {verdict.flags.length > 0 && <p className="err">Red flags: {verdict.flags.join(" · ")}</p>}
      {VET_CHECKS.map((c) => (
        <label className="chk" key={c.id} title={c.hint}><input type="checkbox" checked={!!v.checks[c.id]} onChange={() => set("checks", c.id)} /> <span>{c.label}<span className="mut small" style={{ display: "block" }}>{c.hint}</span></span></label>
      ))}
      <div className="mut small" style={{ marginTop: 10 }}>FRAUD RED FLAGS (tick any you see)</div>
      {VET_FLAGS.filter((f) => f.id !== "new_authority").map((f) => (
        <label className="chk" key={f.id}><input type="checkbox" checked={!!v.flags[f.id]} onChange={() => set("flags", f.id)} /> <span>{f.label}<span className="mut small" style={{ display: "block" }}>{f.hint}</span></span></label>
      ))}
    </Section>
  );
}
