import { useState } from "react";
import type { AppState, DispatchRun, Truck } from "../lib/types";
import { fmtMoney, num, todayISO, uid } from "../lib/logic";
import { dispatchTotals, evaluateRun } from "../lib/speedee";
import { Empty, Field, Metric, Section } from "./ui";

type Set = (f: (s: AppState) => AppState) => void;
const newTruck = (): Truck => ({ id: uid(), driver: "", equipment: "Flatbed", lanes: "", homeTime: "", targetPerMile: "2.50", feePct: "7", mpg: "6.5", notes: "" });
const m = (n: number | null, d = 2) => (n === null ? "-" : `$${n.toFixed(d)}`);

export function Dispatch({ s, set }: { s: AppState; set: Set }) {
  const [sel, setSel] = useState<string>(s.trucks[0]?.id ?? "");
  const truck = s.trucks.find((t) => t.id === sel) ?? s.trucks[0];
  const [c, setC] = useState({ rate: "", loaded: "", dead: "", fuel: "4.00", route: "" });
  const patchTruck = (id: string, p: Partial<Truck>) => set((st) => ({ ...st, trucks: st.trucks.map((t) => (t.id === id ? { ...t, ...p } : t)) }));
  const addTruck = () => { const t = newTruck(); set((st) => ({ ...st, trucks: [...st.trucks, t] })); setSel(t.id); };
  const ev = evaluateRun({ rate: num(c.rate) ?? 0, loadedMiles: num(c.loaded) ?? 0, deadheadMiles: num(c.dead) ?? 0, fuelPrice: num(c.fuel) ?? 0, mpg: num(truck?.mpg) ?? 6.5, targetPerMile: num(truck?.targetPerMile) ?? 0, feePct: num(truck?.feePct) ?? 0 });
  const hasInput = (num(c.rate) ?? 0) > 0 && ev.totalMiles > 0;
  const saveRun = () => {
    if (!truck) return;
    const r: DispatchRun = { id: uid(), truckId: truck.id, date: todayISO(), route: c.route, rate: c.rate, loadedMiles: c.loaded, deadheadMiles: c.dead, feePct: truck.feePct, status: "Booked", notes: "" };
    set((st) => ({ ...st, dispatches: [r, ...st.dispatches] })); setC({ ...c, rate: "", loaded: "", dead: "", route: "" });
  };
  const tot = dispatchTotals(s.dispatches);
  const verdict = { take: ["Take it", "green"], counter: ["Counter", "amber"], pass: ["Pass", "red"] }[ev.verdict];
  return (
    <div>
      <div className="card hi"><b>Dispatch mode: keep the family trucks rolling.</b> <span className="mut small">Set each driver's target, check any load in 10 seconds, and track your dispatch fee on every run.</span></div>
      <div className="grid g2" style={{ marginTop: 14 }}>
        <Metric label="Fees earned" value={fmtMoney(tot.earned)} /><Metric label="Fees collected" value={fmtMoney(tot.collected)} />
        <Metric label="Fees outstanding" value={fmtMoney(tot.outstanding)} /><Metric label="Booked, not yet delivered" value={fmtMoney(tot.pipeline)} />
      </div>
      <Section title="Trucks">
        <div className="row">
          {s.trucks.map((t) => <button key={t.id} className={`step${t.id === truck?.id ? " cur" : ""}`} onClick={() => setSel(t.id)}>{t.driver || "New truck"} · {t.equipment}</button>)}
          <button className="btn sm pri" onClick={addTruck}>Add truck</button>
        </div>
        {!truck ? <Empty>Add your first truck profile to start dispatching.</Empty> : (
          <div className="grid g2" style={{ marginTop: 10 }}>
            <Field label="Driver / truck" value={truck.driver} onChange={(v) => patchTruck(truck.id, { driver: v })} />
            <Field label="Equipment" value={truck.equipment} onChange={(v) => patchTruck(truck.id, { equipment: v })} placeholder="Flatbed, step deck, van" />
            <Field label="Preferred lanes" value={truck.lanes} onChange={(v) => patchTruck(truck.id, { lanes: v })} />
            <Field label="Home time" value={truck.homeTime} onChange={(v) => patchTruck(truck.id, { homeTime: v })} placeholder="Home every weekend" />
            <Field label="Target $/mile (all miles)" type="number" value={truck.targetPerMile} onChange={(v) => patchTruck(truck.id, { targetPerMile: v })} />
            <Field label="Dispatch fee %" type="number" value={truck.feePct} onChange={(v) => patchTruck(truck.id, { feePct: v })} help="Edit to whatever you agree with the driver." />
            <Field label="Truck MPG (estimate)" type="number" value={truck.mpg} onChange={(v) => patchTruck(truck.id, { mpg: v })} />
            <Field label="Notes" value={truck.notes} onChange={(v) => patchTruck(truck.id, { notes: v })} />
          </div>
        )}
        {truck && <button className="btn sm danger" style={{ marginTop: 10 }} onClick={() => { if (confirm("Delete this truck profile?")) { set((st) => ({ ...st, trucks: st.trucks.filter((t) => t.id !== truck.id) })); setSel(""); } }}>Delete truck</button>}
      </Section>
      <Section title="Is this load worth it?">
        <div className="grid g2">
          <Field label="Rate ($)" type="number" value={c.rate} onChange={(v) => setC({ ...c, rate: v })} />
          <Field label="Loaded miles" type="number" value={c.loaded} onChange={(v) => setC({ ...c, loaded: v })} />
          <Field label="Deadhead miles" type="number" value={c.dead} onChange={(v) => setC({ ...c, dead: v })} />
          <Field label="Diesel $/gal (estimate)" type="number" value={c.fuel} onChange={(v) => setC({ ...c, fuel: v })} />
          <Field label="Route (optional)" value={c.route} onChange={(v) => setC({ ...c, route: v })} />
        </div>
        {hasInput ? (
          <div className="card hi">
            <div className="row" style={{ justifyContent: "space-between" }}><b style={{ fontSize: 20 }}>{m(ev.perTotalMile)}/mile all-in</b><span className={`badge ${verdict[1]}`}>{verdict[0]}</span></div>
            <div className="small">Loaded {m(ev.perLoadedMile)}/mi · total miles {ev.totalMiles} · est. fuel {fmtMoney(ev.fuel)} · after fuel {fmtMoney(ev.netAfterFuel)} ({m(ev.netPerMile)}/mi)</div>
            <div className="small">Your fee: <b>{fmtMoney(ev.fee)}</b> ({truck?.feePct || 0}%)</div>
            {ev.verdict !== "take" && truck && <div className="small" style={{ color: "var(--amber)" }}>To hit your {m(num(truck.targetPerMile))}/mile target, ask for {fmtMoney(ev.rateNeeded)}.</div>}
            <button className="btn sm pri" style={{ marginTop: 8 }} disabled={!truck} onClick={saveRun}>Save as a run</button>
          </div>
        ) : <Empty>Enter a rate and miles to see $/mile, fuel and your fee.</Empty>}
      </Section>
      <Section title="Runs and dispatch fees">
        {s.dispatches.length === 0 ? <Empty>No runs yet.</Empty> : (
          <ul className="list">{s.dispatches.map((r) => {
            const t = s.trucks.find((x) => x.id === r.truckId);
            const fee = ((num(r.rate) ?? 0) * (num(r.feePct) ?? 0)) / 100;
            return (
              <li key={r.id} className="row" style={{ justifyContent: "space-between" }}>
                <div><b>{r.route || "Run"}</b> <span className="mut small">{r.date} · {t?.driver || "truck"} · {fmtMoney(num(r.rate) ?? 0)} · fee {fmtMoney(fee)}</span></div>
                <div className="row">
                  <select style={{ width: "auto" }} value={r.status} aria-label="Run status" onChange={(e) => set((st) => ({ ...st, dispatches: st.dispatches.map((x) => (x.id === r.id ? { ...x, status: e.target.value as DispatchRun["status"] } : x)) }))}>
                    <option>Booked</option><option>Delivered</option><option>Fee paid</option>
                  </select>
                  <button className="btn sm" onClick={() => set((st) => ({ ...st, dispatches: st.dispatches.filter((x) => x.id !== r.id) }))}>Delete</button>
                </div>
              </li>);
          })}</ul>
        )}
      </Section>
    </div>
  );
}
