import { useState } from "react";
import { LEAD_STATIONS, LOAD_STATIONS, STATIONS, type AppState, type LeadStation, type Station } from "../lib/types";
import { checklistProgress, fmtDuration, leadStation, loadStation, moveLead, moveLoad, nextStation, stationStats, STATION_INFO, vetVerdict } from "../lib/speedee";
import { todayISO } from "../lib/logic";
import { Empty } from "./ui";
import { OwnerBadge } from "./Station";

type Set = (f: (s: AppState) => AppState) => void;
const SHOW = 8;

export function LoadLine({ s, set, onLead, onLoad }: { s: AppState; set: Set; onLead: (id: string) => void; onLoad: (id: string) => void }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const stats = stationStats(s, new Date());
  const advanceLead = (id: string, to: LeadStation) => set((st) => ({ ...st, shippers: st.shippers.map((x) => (x.id === id ? moveLead(x, to, todayISO()) : x)) }));
  const advanceLoad = (id: string, to: Station) => {
    const l = s.loads.find((x) => x.id === id);
    if (l && to === "Booked" && vetVerdict(l).status === "hold" && !confirm("This carrier has red flags. Book anyway?")) return;
    set((st) => ({ ...st, loads: st.loads.map((x) => (x.id === id ? moveLoad(x, to) : x)) }));
  };
  const total = s.shippers.filter((x) => leadStation(x) !== "Won").length + s.loads.length;
  return (
    <div>
      <div className="card hi" style={{ marginTop: 14 }}>
        <b>Every load, same 13 stations.</b> <span className="mut small">AI preps the research, drafts, vetting and paperwork. You make the short calls and close. Tap a card to open its checklist and timing.</span>
      </div>
      {total === 0 && <Empty>Nothing on the line yet.</Empty>}
      <div className="kanban" style={{ alignItems: "flex-start" }}>
        {STATIONS.map((st, col) => {
          const isLead = col < LEAD_STATIONS.length;
          const leads = isLead ? s.shippers.filter((x) => leadStation(x) === st) : [];
          const loads = !isLead ? s.loads.filter((x) => loadStation(x) === st) : [];
          const count = leads.length + loads.length;
          const stat = stats[st];
          const expanded = open[st];
          const shownLeads = expanded ? leads : leads.slice(0, SHOW);
          return (
            <div className="col" key={st} style={{ width: 240 }}>
              <h3><span>{col + 1}. {st}</span><span className="badge">{count}</span></h3>
              <div className="row" style={{ margin: "0 4px 8px" }}>
                <OwnerBadge station={st} />
                <span className="mut small">{stat && st !== "Prospect" ? `avg ${fmtDuration(stat.avgMs)}` : ""}</span>
              </div>
              {shownLeads.map((c) => {
                const p = checklistProgress(c, st);
                const nxt = nextStation(st) as LeadStation | null;
                return (
                  <div className="item" key={c.id} style={{ minHeight: 0, cursor: "default" }}>
                    <button className="li-btn" onClick={() => onLead(c.id)}>
                      <b>{c.company}</b><div className="mut small">{c.city}{c.contactName ? ` · ${c.contactName}` : ""} · {p.done}/{p.total}</div>
                    </button>
                    {nxt && LEAD_STATIONS.includes(nxt) && <button className="btn sm" style={{ marginTop: 6 }} onClick={() => advanceLead(c.id, nxt)}>→ {nxt}</button>}
                  </div>
                );
              })}
              {leads.length > SHOW && <button className="btn sm" onClick={() => setOpen({ ...open, [st]: !expanded })}>{expanded ? "Show fewer" : `Show all ${leads.length}`}</button>}
              {loads.map((l) => {
                const nxt = nextStation(st);
                const v = vetVerdict(l);
                const p = checklistProgress(l, st);
                return (
                  <div className="item" key={l.id} style={{ minHeight: 0, cursor: "default" }}>
                    <button className="li-btn" onClick={() => onLoad(l.id)}>
                      <b>{l.loadRef} · {l.shipperName}</b>
                      <div className="mut small">{l.origin || "?"} → {l.destination || "?"} · {p.done}/{p.total}</div>
                    </button>
                    {(st === "Carrier sourced" || st === "Carrier vetted") && <span className={`badge ${v.status === "clear" ? "green" : v.status === "hold" ? "red" : ""}`}>{v.status === "clear" ? "Vetted" : v.status === "hold" ? "Red flag" : `${v.done}/${v.total} vetted`}</span>}
                    {nxt && LOAD_STATIONS.includes(nxt as never) && <div><button className="btn sm" style={{ marginTop: 6 }} onClick={() => advanceLoad(l.id, nxt)}>→ {nxt}</button></div>}
                  </div>
                );
              })}
              {count === 0 && <Empty>{STATION_INFO[st].blurb}</Empty>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
