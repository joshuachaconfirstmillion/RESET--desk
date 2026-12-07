// The Speedee System for freight: every load runs the same stations, AI preps every
// non-relationship step, Joshua only makes short calls and closes. All rules are local
// and learn from the outcomes logged in this browser. No network, no paid APIs.
import {
  CALL_OUTCOMES, LEAD_STATIONS, LOAD_STATIONS, STAGES,
  type AppState, type CallKind, type CallLog, type CallOutcome, type Load, type LeadStation, type LogStation, type Shipper, type Station, type Stage, type Touch,
} from "./types";
import { atLeastStage, daysUntil, loadMath, moveStage, needsAttention, newLoad, stageIndex, statusIndex, todayISO, uid } from "./logic";

/* ======================= stations ======================= */
export type Owner = "AI-prep" | "Joshua";
export type StationInfo = { owner: Owner; blurb: string; checklist: string[] };

export const STATION_INFO: Record<Station, StationInfo> = {
  "Prospect": { owner: "AI-prep", blurb: "Shippers worth winning. The bench.", checklist: ["Shipper fits our lanes (steel, metals, manufacturing)", "Public contact route found (page or main line)"] },
  "Researched": { owner: "AI-prep", blurb: "AI has the homework done.", checklist: ["What they ship + where it goes noted", "Likely equipment noted (flatbed, step deck, van)", "Intro email drafted and ready to copy"] },
  "Emailed": { owner: "AI-prep", blurb: "Intro is out the door (sent from your Gmail).", checklist: ["Intro email sent from Gmail", "Day 3 follow-up scheduled"] },
  "Follow-up": { owner: "AI-prep", blurb: "The cadence keeps showing up for you.", checklist: ["Follow-up sent on schedule", "Reply logged the moment it lands"] },
  "Call (Joshua)": { owner: "Joshua", blurb: "A real voice. Short call, clear next step.", checklist: ["Call script open", "Outcome logged with one tap", "Lane, volume and equipment captured"] },
  "Quote": { owner: "Joshua", blurb: "Numbers on the table. Close it.", checklist: ["Lane, weight, equipment confirmed", "Carrier cost estimated and margin set", "Quote sent", "Close call made"] },
  "Carrier sourced": { owner: "AI-prep", blurb: "Trucks lined up for the lane.", checklist: ["2+ carrier options found (family trucks first)", "Carrier MC / DOT entered"] },
  "Carrier vetted": { owner: "AI-prep", blurb: "Safe to hand them freight.", checklist: ["SAFER snapshot checked", "Vetting checklist green, no red flags"] },
  "Booked": { owner: "Joshua", blurb: "Carrier confirmed, shipper confirmed.", checklist: ["Rate con signed by carrier", "Booking confirmation sent to shipper", "Pickup details confirmed with driver"] },
  "In transit": { owner: "AI-prep", blurb: "Tracking and check calls until it's delivered.", checklist: ["Pickup confirmed", "Check calls logged on schedule", "Shipper updated"] },
  "Delivered": { owner: "AI-prep", blurb: "Freight is there. Paperwork next.", checklist: ["POD received", "Shipper told it landed"] },
  "Invoiced": { owner: "AI-prep", blurb: "Invoice is out. Money is on the way.", checklist: ["Invoice sent with POD", "Reminder set for day 30"] },
  "Paid": { owner: "AI-prep", blurb: "Cash in. Carrier settled.", checklist: ["Payment received", "Carrier paid", "Ask the shipper for the next lane"] },
};
export const stationOwner = (s: LogStation): Owner => (s === "Won" ? "AI-prep" : STATION_INFO[s].owner);

/* ======================= station of a lead / load ======================= */
export const stationForStage = (st: Stage): LeadStation => derivedFromStage(st);
const derivedFromStage = (st: Stage): LeadStation =>
  st === "Prospect" ? "Prospect" : st === "Emailed" ? "Emailed" : st === "Replied" ? "Call (Joshua)" : "Quote";

export function leadStation(s: Shipper): LeadStation | "Won" {
  if (stageIndex(s.stage) >= stageIndex("Load Booked")) return "Won";
  const d = derivedFromStage(s.stage);
  if (!s.station) return d;
  return LEAD_STATIONS.indexOf(s.station) >= LEAD_STATIONS.indexOf(d) ? s.station : d;
}

export function loadStation(l: Load): Station {
  if (l.prebook) return l.prebook;
  switch (l.status) {
    case "Booked": case "Dispatched": return "Booked";
    case "Picked up": case "In transit": return "In transit";
    case "Delivered": case "POD received": return "Delivered";
    case "Invoiced": return "Invoiced";
    default: return "Paid";
  }
}

const stageForStation = (st: LeadStation, hasReply: boolean): Stage =>
  st === "Prospect" || st === "Researched" ? "Prospect" : st === "Emailed" || st === "Follow-up" ? "Emailed" : st === "Call (Joshua)" ? (hasReply ? "Replied" : "Emailed") : "Quote Sent";

/** Move a lead to a station, keeping the older Pipeline stage in step. */
export function moveLead(s: Shipper, station: LeadStation, today = todayISO()): Shipper {
  const hasReply = s.reply.trim() !== "";
  let next: Shipper = { ...s, station };
  if (LEAD_STATIONS.indexOf(station) >= LEAD_STATIONS.indexOf("Emailed") && !next.dateEmailed) next = moveStage(next, "Emailed", today);
  return { ...next, station, stage: stageForStation(station, hasReply) };
}

/** Move a load to a station; keeps the 8-step status in step. */
export function moveLoad(l: Load, station: Station): Load {
  const to = (status: Load["status"], prebook: Load["prebook"] = null): Load => ({ ...l, status, prebook });
  switch (station) {
    case "Carrier sourced": case "Carrier vetted": return to("Booked", station);
    case "Booked": return to(statusIndex(l.status) <= statusIndex("Dispatched") ? l.status : "Booked");
    case "In transit": return to("In transit");
    case "Delivered": return to("Delivered");
    case "Invoiced": return to("Invoiced");
    case "Paid": return to("Paid");
    default: return l;
  }
}

export const nextStation = (cur: Station): Station | null => {
  const all = [...LEAD_STATIONS, ...LOAD_STATIONS] as Station[];
  const i = all.indexOf(cur);
  return i >= 0 && i < all.length - 1 && cur !== "Quote" ? all[i + 1] : null;
};

/** Stamps a timestamp whenever a lead or load enters a new station. Pure; same object back when nothing changed. */
export function normalizeState(state: AppState, now = new Date()): AppState {
  const at = now.toISOString();
  let changed = false;
  const shippers = state.shippers.map((s) => {
    const cur = leadStation(s);
    let n = s;
    if (n.reply.trim() !== "" && !n.repliedAt) n = { ...n, repliedAt: at };
    const log = n.stationLog ?? [];
    if (log.length === 0 || log[log.length - 1].station !== cur) n = { ...n, stationLog: [...log, { station: cur, at }] };
    if (n !== s) changed = true;
    return n;
  });
  const loads = state.loads.map((l) => {
    const cur = loadStation(l);
    const log = l.stationLog ?? [];
    if (log.length && log[log.length - 1].station === cur) return l;
    changed = true;
    return { ...l, stationLog: [...log, { station: cur, at: log.length ? at : l.createdAt || at }] };
  });
  return changed ? { ...state, shippers, loads } : state;
}

export const checkKey = (station: Station, i: number) => `${station}:${i}`;
export function toggleCheck<T extends { checks?: Record<string, boolean> }>(item: T, station: Station, i: number): T {
  const k = checkKey(station, i);
  return { ...item, checks: { ...(item.checks ?? {}), [k]: !item.checks?.[k] } };
}
export const checklistProgress = (item: { checks?: Record<string, boolean> }, station: Station) => {
  const list = STATION_INFO[station].checklist;
  return { done: list.filter((_, i) => item.checks?.[checkKey(station, i)]).length, total: list.length };
};

/* ======================= time per station ======================= */
export type StationStat = { n: number; avgMs: number; open: number };
export function stationStats(state: AppState, now = new Date()): Partial<Record<LogStation, StationStat>> {
  const acc: Partial<Record<LogStation, { total: number; n: number; open: number }>> = {};
  const logs = [...state.shippers.map((s) => s.stationLog ?? []), ...state.loads.map((l) => l.stationLog ?? [])];
  for (const log of logs) {
    log.forEach((e, i) => {
      const next = log[i + 1];
      const end = next ? Date.parse(next.at) : now.getTime();
      if (!next && (e.station === "Paid" || e.station === "Won")) return;
      const ms = Math.max(0, end - Date.parse(e.at));
      const a = (acc[e.station] ??= { total: 0, n: 0, open: 0 });
      a.total += ms; a.n += 1; if (!next) a.open += 1;
    });
  }
  const out: Partial<Record<LogStation, StationStat>> = {};
  for (const k of Object.keys(acc) as LogStation[]) out[k] = { n: acc[k]!.n, avgMs: acc[k]!.total / acc[k]!.n, open: acc[k]!.open };
  return out;
}

const NOT_RANKED: LogStation[] = ["Prospect", "Paid", "Won"]; // Prospect is the bench, not a slow step
export function slowestStation(state: AppState, now = new Date(), minMs = 60_000): { station: Station; avgMs: number; n: number } | null {
  const st = stationStats(state, now);
  let best: { station: Station; avgMs: number; n: number } | null = null;
  for (const k of Object.keys(st) as LogStation[]) {
    if (NOT_RANKED.includes(k)) continue;
    const s = st[k]!;
    if (s.avgMs >= minMs && (!best || s.avgMs > best.avgMs)) best = { station: k as Station, avgMs: s.avgMs, n: s.n };
  }
  return best;
}
export function fmtDuration(ms: number): string {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m}m`;
  const h = m / 60;
  return h < 48 ? `${h.toFixed(h < 10 ? 1 : 0)}h` : `${(h / 24).toFixed(1)}d`;
}

/* ======================= follow-up cadence ======================= */
export const CADENCE_DAYS = [0, 3, 7, 14] as const;
export const CADENCE_TEMPLATE: Record<number, string> = { 0: "intro", 3: "followup", 7: "value", 14: "breakup" };

const addDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split("-").map(Number);
  return todayISO(new Date(y, m - 1, d + n));
};
export { addDays };

/** The date the day-0 intro went out (touch log first, then the older Date-emailed field). */
export function cadenceAnchor(s: Shipper): string {
  const t0 = (s.touchLog ?? []).find((t) => t.day === 0);
  return t0 ? todayISO(new Date(t0.at)) : s.dateEmailed;
}
export const touchesSent = (s: Shipper): Touch[] => s.touchLog ?? [];
export const cadenceActive = (s: Shipper) => !s.doNotContact && s.reply.trim() === "" && leadStation(s) !== "Won" && !["Call (Joshua)", "Quote"].includes(leadStation(s));

export type DueTouch = { shipper: Shipper; day: number; templateId: string; dueDate: string; overdueDays: number };

export function touchesDue(shippers: Shipper[], today: string): DueTouch[] {
  const out: DueTouch[] = [];
  for (const s of shippers) {
    if (!cadenceActive(s)) continue;
    if (s.snoozeUntil && s.snoozeUntil > today) continue;
    const st = leadStation(s);
    const done = new Set(touchesSent(s).map((t) => t.day));
    const anchor = cadenceAnchor(s);
    if (st === "Researched" && !done.has(0)) { out.push({ shipper: s, day: 0, templateId: "intro", dueDate: today, overdueDays: 0 }); continue; }
    if (!anchor || (st !== "Emailed" && st !== "Follow-up")) continue;
    if (!done.has(0) && s.dateEmailed) done.add(0); // older emailed leads: intro already went out
    const next = CADENCE_DAYS.find((d) => !done.has(d));
    if (next === undefined) continue;
    const dueDate = addDays(anchor, next);
    if (dueDate <= today) out.push({ shipper: s, day: next, templateId: CADENCE_TEMPLATE[next], dueDate, overdueDays: -daysUntil(dueDate, today) });
  }
  return out.sort((a, b) => b.overdueDays - a.overdueDays || a.shipper.company.localeCompare(b.shipper.company));
}

export function upcomingTouches(shippers: Shipper[], today: string, horizon = 7): { shipper: Shipper; day: number; dueDate: string }[] {
  const out: { shipper: Shipper; day: number; dueDate: string }[] = [];
  for (const s of shippers) {
    if (!cadenceActive(s) || !["Emailed", "Follow-up"].includes(leadStation(s))) continue;
    const anchor = cadenceAnchor(s); if (!anchor) continue;
    const done = new Set(touchesSent(s).map((t) => t.day)); done.add(0);
    const next = CADENCE_DAYS.find((d) => !done.has(d)); if (next === undefined) continue;
    const dueDate = addDays(anchor, next), d = daysUntil(dueDate, today);
    if (d > 0 && d <= horizon) out.push({ shipper: s, day: next, dueDate });
  }
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

/** Records that a cadence email went out (you sent it from Gmail) and moves the lead along. */
export function markTouchSent(s: Shipper, day: number, templateId: string, now = new Date()): Shipper {
  const today = todayISO(now);
  const touch: Touch = { day, templateId, at: now.toISOString() };
  const withLog = { ...s, touchLog: [...(s.touchLog ?? []), touch], snoozeUntil: "" };
  return moveLead(withLog, day === 0 ? "Emailed" : "Follow-up", today);
}
export const snoozeLead = (s: Shipper, days: number, today: string): Shipper => ({ ...s, snoozeUntil: addDays(today, days) });

/* ======================= call blocks ======================= */
export const KIND_LABEL: Record<CallKind, string> = { shipper_intro: "Shipper intro", followup: "Follow-up", quote_close: "Quote close", carrier_booking: "Carrier booking" };
export const KIND_MINUTES: Record<CallKind, number> = { shipper_intro: 8, followup: 5, quote_close: 10, carrier_booking: 6 };
export const BLOCK_MINUTES = 45;
export const CONNECTED: CallOutcome[] = ["Connected", "Interested", "Quote requested", "Booked"];

export type CallItem = { key: string; kind: CallKind; shipperId: string | null; loadId: string | null; name: string; contact: string; phone: string; score: number; minutes: number; reason: string };
export type CallBlock = { label: string; start: string; minutes: number; used: number; items: CallItem[] };

export function shipperPhone(s: Shipper): string {
  if (s.phone) return s.phone;
  const m = /\(?(\d{3})\)?[-.\s]?(\d{3})[-.\s](\d{4})/.exec(s.notes);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
}

export function callCandidates(state: AppState, today: string, now = new Date()): CallItem[] {
  const doneToday = new Set(state.calls.filter((c) => todayISO(new Date(c.at)) === today).map((c) => `${c.kind}:${c.shipperId ?? c.loadId}`));
  const days = (iso?: string) => (iso ? Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / 86400000)) : 0);
  const lastEntry = (log?: { station: LogStation; at: string }[]) => log?.[log.length - 1]?.at;
  const out: CallItem[] = [];
  const add = (c: Omit<CallItem, "key" | "minutes">) => { const key = `${c.kind}:${c.shipperId ?? c.loadId}`; if (!doneToday.has(key)) out.push({ ...c, key, minutes: KIND_MINUTES[c.kind] }); };
  for (const s of state.shippers) {
    if (s.doNotContact || (s.snoozeUntil && s.snoozeUntil > today)) continue;
    const st = leadStation(s);
    const base = { shipperId: s.id, loadId: null, name: s.company, contact: s.contactName ?? "", phone: shipperPhone(s) };
    if (st === "Quote") add({ ...base, kind: "quote_close", score: 100 + days(lastEntry(s.stationLog)), reason: `Quote is out${s.rateQuoted ? ` at $${s.rateQuoted}` : ""}. Close it.` });
    else if (st === "Call (Joshua)") add({ ...base, kind: "shipper_intro", score: 80 + (s.reply.trim() ? 10 : 0) + days(lastEntry(s.stationLog)), reason: s.reply.trim() ? "They replied. Strike while it's warm." : "Warm lead ready for a first call." });
    else if (st === "Follow-up" && touchesSent(s).some((t) => t.day >= 3)) add({ ...base, kind: "followup", score: 50 + days(touchesSent(s).slice(-1)[0]?.at), reason: `${touchesSent(s).length} emails out, no reply yet. A voice breaks the tie.` });
  }
  for (const l of state.loads) {
    if (loadStation(l) === "Carrier vetted") add({ kind: "carrier_booking", shipperId: null, loadId: l.id, name: `${l.carrierName || "Carrier"} · ${l.loadRef}`, contact: l.carrierContact, phone: "", score: 95, reason: `Vetted and ready to book for ${l.shipperName}.` });
  }
  return out.sort((a, b) => b.score - a.score);
}

export function bestCallHours(calls: CallLog[], minCalls = 3): { hour: number; calls: number; rate: number }[] {
  const by = new Map<number, { n: number; c: number }>();
  for (const c of calls) { const h = new Date(c.at).getHours(); const a = by.get(h) ?? { n: 0, c: 0 }; a.n++; if (CONNECTED.includes(c.outcome)) a.c++; by.set(h, a); }
  return [...by.entries()].filter(([, a]) => a.n >= minCalls).map(([hour, a]) => ({ hour, calls: a.n, rate: a.c / a.n })).sort((a, b) => b.rate - a.rate || b.calls - a.calls);
}
export const fmtHour = (h: number) => `${((h + 11) % 12) + 1}:00 ${h < 12 ? "AM" : "PM"}`;

export function buildCallBlocks(state: AppState, now = new Date(), per = BLOCK_MINUTES): { blocks: CallBlock[]; overflow: number } {
  const today = todayISO(now);
  const cands = callCandidates(state, today, now);
  const best = bestCallHours(state.calls);
  const starts = best.length >= 2 ? [best[0].hour, best[1].hour].sort((a, b) => a - b).map(fmtHour) : best.length === 1 ? ["12:15 PM", fmtHour(best[0].hour)] : ["12:15 PM", "5:45 PM"];
  const blocks: CallBlock[] = [0, 1].map((i) => ({ label: `Call block ${i + 1}`, start: starts[i], minutes: per, used: 0, items: [] }));
  let overflow = 0;
  for (const c of cands) {
    const b = blocks.find((x) => x.used + c.minutes <= x.minutes);
    if (b) { b.items.push(c); b.used += c.minutes; } else overflow++;
  }
  return { blocks, overflow };
}

export type Script = { opener: string; lines: string[]; ask: string; voicemail: string };
export function callScript(kind: CallKind, c: { name: string; contact?: string; ships?: string; lane?: string; rate?: string }): Script {
  const hi = c.contact ? `Hi ${c.contact}` : "Hi there";
  const me = "this is Joshua with RESET Fleet";
  switch (kind) {
    case "shipper_intro": return {
      opener: `${hi}, ${me}. I sent you a note about ${c.name}'s freight. Do you have two minutes?`,
      lines: [`We move ${c.ships ? c.ships.split(/[;,]/)[0].toLowerCase() : "steel and heavy freight"} out of southeast Michigan: flatbed, step deck and van, with real trucks behind the call.`, "Most shippers I talk to want two things: a truck that actually shows up, and someone who answers when it doesn't. That's the job.", "What lanes are giving you the most headaches right now?"],
      ask: "Can I quote your next load? Send me one lane and I'll come back with a number today.",
      voicemail: `Hi, Joshua with RESET Fleet. I help ${c.name} cover loads out of Michigan with trucks that show up. I'll send a short note too. My number is 747-310-6014. Talk soon.`,
    };
    case "followup": return {
      opener: `${hi}, Joshua with RESET Fleet. I emailed a couple of times and wanted to put a voice to the name.`,
      lines: ["No pitch deck. I just want to know where freight is hardest to cover for you.", "Even one lane works. I'd rather earn your trust on a single load than talk about everything."],
      ask: `Is there one load coming up where a backup carrier would help ${c.name}?`,
      voicemail: `Hi, Joshua with RESET Fleet, following up on my emails to ${c.name}. If a lane ever needs coverage, I'm at 747-310-6014. Thanks.`,
    };
    case "quote_close": return {
      opener: `${hi}, Joshua with RESET Fleet. I sent your quote${c.lane ? ` for ${c.lane}` : ""}${c.rate ? ` at $${c.rate}` : ""}. Wanted to walk it through with you.`,
      lines: ["Price includes the truck, tracking and check calls from pickup to delivery.", "I'll send you pickup confirmation, driver updates and the POD, so you never have to chase me."],
      ask: "Can I put this one on a truck today? What time does the dock open for pickup?",
      voicemail: `Hi, Joshua with RESET Fleet. Quick one on the quote I sent ${c.name}. I can lock a truck today if you want it. 747-310-6014.`,
    };
    default: return {
      opener: `${hi}, Joshua with RESET Fleet. I have a load${c.lane ? ` on ${c.lane}` : ""} I'd like to put with you.`,
      lines: ["Pickup, delivery and rate are in the rate con I'm sending now.", "I need the driver's name and cell, truck number, and an ETA to pickup. I'll check in at pickup and again in transit."],
      ask: "Can you confirm it at that rate and send the signed rate con back?",
      voicemail: "Hi, Joshua with RESET Fleet. I have a load for you. Call me back at 747-310-6014 and I'll get you the details.",
    };
  }
}

/** One-tap outcome logging with the follow-through built in. */
export function applyCallOutcome(state: AppState, item: CallItem, outcome: CallOutcome, now = new Date()): AppState {
  const today = todayISO(now);
  const log: CallLog = { id: uid(), at: now.toISOString(), kind: item.kind, shipperId: item.shipperId, loadId: item.loadId, name: item.name, outcome, minutes: item.minutes };
  let { shippers, loads } = state;
  const upShip = (f: (s: Shipper) => Shipper) => { shippers = shippers.map((s) => (s.id === item.shipperId ? f(s) : s)); };
  if (item.shipperId) {
    if (outcome === "Not interested") upShip((s) => ({ ...s, doNotContact: true }));
    else if (outcome === "Not now") upShip((s) => ({ ...s, snoozeUntil: addDays(today, 14) }));
    else if (outcome === "Voicemail" || outcome === "No answer") upShip((s) => ({ ...s, snoozeUntil: addDays(today, 2) }));
    else if (outcome === "Quote requested") upShip((s) => moveLead(s, "Quote", today));
    else if (outcome === "Interested" || outcome === "Connected") upShip((s) => (item.kind === "followup" ? moveLead(s, "Call (Joshua)", today) : s));
    else if (outcome === "Booked") {
      const sh = shippers.find((s) => s.id === item.shipperId);
      if (sh) {
        const load = newLoad(loads, { shipperId: sh.id, shipperName: sh.company, equipment: sh.equipment, prebook: "Carrier sourced", origin: "", destination: "", shipperRate: sh.rateQuoted });
        loads = [load, ...loads];
        upShip((s) => ({ ...s, stage: atLeastStage(s.stage, "Load Booked") }));
      }
    }
  } else if (item.loadId) {
    if (outcome === "Booked") loads = loads.map((l) => (l.id === item.loadId ? moveLoad(l, "Booked") : l));
    else if (outcome === "Voicemail" || outcome === "No answer") { /* stays in the next block */ }
  }
  return normalizeState({ ...state, shippers, loads, calls: [log, ...state.calls] }, now);
}

/* ======================= carrier vetting ======================= */
export const VET_CHECKS = [
  { id: "authority", label: "Authority is ACTIVE on SAFER (not 'Not authorized' or revoked)", hint: "Look at 'Operating Authority Status' and 'MC/MX number'." },
  { id: "match", label: "Legal name, address and MC / DOT match the paperwork", hint: "The name on the rate con must be the name on SAFER." },
  { id: "insurance", label: "Cargo and auto liability insurance on file and current", hint: "Ask for the certificate (COI). Call the agent on the COI to confirm." },
  { id: "safety", label: "No 'Unsatisfactory' safety rating, out-of-service rates are sane", hint: "Out-of-service rates far above the national average are a pass." },
  { id: "paperwork", label: "W-9 and signed carrier packet received", hint: "Packet comes from the carrier's own email domain." },
  { id: "callback", label: "I called them back on the phone number listed on SAFER", hint: "Never trust a number that only appears in an email." },
  { id: "driver", label: "Driver name, cell, truck and trailer numbers confirmed for this load", hint: "Match the pickup driver to what the carrier told you." },
] as const;
export const VET_FLAGS = [
  { id: "double_brokering", label: "Double brokering: someone else is dispatching or the load was re-posted", hint: "Different company at pickup than on the rate con." },
  { id: "new_authority", label: "New authority (a few months old, or just reinstated)", hint: "Auto-checked when you enter the authority start date." },
  { id: "mismatch", label: "Mismatched contact info (free email, phone or address that doesn't match SAFER)", hint: "Gmail or Outlook address on a 'company' is a yellow-red flag." },
  { id: "remit", label: "Asked to change payment or remit-to details", hint: "Call a known number before touching payment details." },
  { id: "too_good", label: "Rate far below market or in a rush to book", hint: "Pressure plus a cheap rate is how freight gets stolen." },
] as const;

export const NEW_AUTHORITY_DAYS = 180;
export function saferUrl(mc: string, dot: string): string {
  const d = dot.replace(/\D/g, ""), m = mc.replace(/\D/g, "");
  if (d) return `https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=${d}`;
  if (m) return `https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=MC_MX&query_string=${m}`;
  return "https://safer.fmcsa.dot.gov/CompanySnapshot.aspx";
}
export type VetVerdict = { status: "clear" | "hold" | "vetting"; done: number; total: number; flags: string[] };
export function vetVerdict(l: Load, today = todayISO()): VetVerdict {
  const v = l.vet ?? { checks: {}, flags: {} };
  const flags: string[] = VET_FLAGS.filter((f) => v.flags[f.id] && f.id !== "new_authority").map((f) => f.label.split(":")[0].split(" (")[0]);
  const age = l.authorityStart ? -daysUntil(l.authorityStart, today) : null;
  if (v.flags.new_authority || (age !== null && age < NEW_AUTHORITY_DAYS)) flags.unshift(age !== null && age >= 0 ? `New authority (${age} days old)` : "New authority");
  const done = VET_CHECKS.filter((c) => v.checks[c.id]).length;
  const status = flags.length ? "hold" : done === VET_CHECKS.length && (l.carrierMc || l.carrierDot) ? "clear" : "vetting";
  return { status, done, total: VET_CHECKS.length, flags };
}

/* ======================= dispatch mode ======================= */
export type RunInput = { rate: number; loadedMiles: number; deadheadMiles: number; fuelPrice: number; mpg: number; targetPerMile: number; feePct: number };
export type RunEval = { totalMiles: number; perLoadedMile: number | null; perTotalMile: number | null; fuel: number; netAfterFuel: number; netPerMile: number | null; fee: number; rateNeeded: number; verdict: "take" | "counter" | "pass" };
export function evaluateRun(i: RunInput): RunEval {
  const totalMiles = i.loadedMiles + i.deadheadMiles;
  const perLoadedMile = i.loadedMiles > 0 ? i.rate / i.loadedMiles : null;
  const perTotalMile = totalMiles > 0 ? i.rate / totalMiles : null;
  const fuel = i.mpg > 0 ? (totalMiles / i.mpg) * i.fuelPrice : 0;
  const rateNeeded = i.targetPerMile * totalMiles;
  const verdict = perTotalMile === null ? "pass" : perTotalMile >= i.targetPerMile ? "take" : perTotalMile >= i.targetPerMile * 0.9 ? "counter" : "pass";
  return { totalMiles, perLoadedMile, perTotalMile, fuel, netAfterFuel: i.rate - fuel, netPerMile: totalMiles > 0 ? (i.rate - fuel) / totalMiles : null, fee: (i.rate * i.feePct) / 100, rateNeeded, verdict };
}
export function dispatchTotals(runs: { rate: string; feePct: string; status: string }[]) {
  const n = (s: string) => { const v = parseFloat(s); return Number.isFinite(v) ? v : 0; };
  let earned = 0, collected = 0;
  for (const r of runs) { const fee = (n(r.rate) * n(r.feePct)) / 100; if (r.status !== "Booked") earned += fee; if (r.status === "Fee paid") collected += fee; }
  const booked = runs.filter((r) => r.status === "Booked").reduce((a, r) => a + (n(r.rate) * n(r.feePct)) / 100, 0);
  return { earned, collected, outstanding: earned - collected, pipeline: booked };
}

/* ======================= smarter layer ======================= */
const ago = (iso: string | undefined, now: Date, ms: number) => !!iso && now.getTime() - Date.parse(iso) <= ms;

export function templateStats(shippers: Shipper[]): { templateId: string; sent: number; replies: number; rate: number }[] {
  const acc = new Map<string, { sent: number; replies: number }>();
  for (const s of shippers) {
    const log = s.touchLog ?? [];
    for (const t of log) { const a = acc.get(t.templateId) ?? { sent: 0, replies: 0 }; a.sent++; acc.set(t.templateId, a); }
    if (s.repliedAt && log.length) {
      const before = log.filter((t) => Date.parse(t.at) <= Date.parse(s.repliedAt!));
      const last = before[before.length - 1];
      if (last) acc.get(last.templateId)!.replies++;
    }
  }
  return [...acc.entries()].map(([templateId, a]) => ({ templateId, ...a, rate: a.sent ? a.replies / a.sent : 0 })).sort((a, b) => b.rate - a.rate || b.sent - a.sent);
}

export function conversionBy(shippers: Shipper[], key: "category" | "lane"): { key: string; quoted: number; booked: number; rate: number }[] {
  const acc = new Map<string, { quoted: number; booked: number }>();
  for (const s of shippers) {
    const k = (s[key] || "").trim(); if (!k) continue;
    const quoted = stageIndex(s.stage) >= stageIndex("Quote Sent") || leadStation(s) === "Quote";
    if (!quoted) continue;
    const a = acc.get(k) ?? { quoted: 0, booked: 0 };
    a.quoted++; if (stageIndex(s.stage) >= stageIndex("Load Booked")) a.booked++;
    acc.set(k, a);
  }
  return [...acc.entries()].map(([k, a]) => ({ key: k, ...a, rate: a.quoted ? a.booked / a.quoted : 0 })).sort((a, b) => b.rate - a.rate || b.quoted - a.quoted);
}

export function medianReplyDay(shippers: Shipper[]): number | null {
  const ds = shippers.filter((s) => s.repliedAt && cadenceAnchor(s)).map((s) => -daysUntil(cadenceAnchor(s), todayISO(new Date(s.repliedAt!)))).filter((d) => d >= 0).sort((a, b) => a - b);
  return ds.length < 3 ? null : ds[Math.floor(ds.length / 2)];
}

export type Action = { id: string; title: string; detail: string; tab: string; priority: number };
export function nextBestActions(state: AppState, now = new Date(), limit = 5): Action[] {
  const today = todayISO(now);
  const out: Action[] = [];
  const due = touchesDue(state.shippers, today);
  const intros = due.filter((d) => d.day === 0).length;
  const fups = due.length - intros;
  const calls = callCandidates(state, today, now);
  const close = calls.find((c) => c.kind === "quote_close");
  if (close) out.push({ id: "close", title: `Close ${close.name}`, detail: close.reason, tab: "Calls", priority: 100 });
  const book = calls.find((c) => c.kind === "carrier_booking");
  if (book) out.push({ id: "book", title: `Book the carrier: ${book.name}`, detail: book.reason, tab: "Calls", priority: 95 });
  const hold = state.loads.find((l) => ["Carrier sourced", "Carrier vetted"].includes(loadStation(l)) && vetVerdict(l, today).status === "hold");
  if (hold) out.push({ id: "hold", title: `Resolve the red flag on ${hold.loadRef}`, detail: vetVerdict(hold, today).flags.join(", "), tab: "Loads", priority: 92 });
  const warm = calls.filter((c) => c.kind === "shipper_intro").length;
  if (warm) out.push({ id: "warm", title: `${warm} warm lead${warm === 1 ? "" : "s"} waiting for your voice`, detail: "Open the call block. Two short blocks cover them.", tab: "Calls", priority: 90 });
  const attention = needsAttentionCount(state, now);
  if (attention) out.push({ id: "attn", title: `${attention} load${attention === 1 ? "" : "s"} need attention`, detail: "Missing POD, invoices to send or check calls overdue.", tab: "Loads", priority: 88 });
  if (fups) out.push({ id: "fups", title: `${fups} follow-up${fups === 1 ? "" : "s"} due`, detail: "Copy each one into a Gmail draft and send. Takes about a minute each.", tab: "Follow-ups", priority: 70 });
  if (intros) out.push({ id: "intros", title: `${intros} intro email${intros === 1 ? "" : "s"} ready to send`, detail: "Researched and drafted. Copy, paste, send from Gmail.", tab: "Follow-ups", priority: 60 });
  const researched = state.shippers.filter((s) => leadStation(s) === "Researched").length;
  const prospects = state.shippers.filter((s) => leadStation(s) === "Prospect" && !s.doNotContact).length;
  if (researched < 5 && prospects) out.push({ id: "research", title: "Fill the Load Line: research the next 10 prospects", detail: `${prospects} prospects are waiting. Move 10 to Researched so tomorrow's intros are ready.`, tab: "Load Line", priority: 50 });
  const best = bestCallHours(state.calls)[0];
  if (best) out.push({ id: "hour", title: `Your best call hour is ${fmtHour(best.hour)}`, detail: `${Math.round(best.rate * 100)}% connect over ${best.calls} calls. Put block 1 there.`, tab: "Calls", priority: 40 });
  const tmpl = templateStats(state.shippers).filter((t) => t.sent >= 5);
  if (tmpl.length >= 2) out.push({ id: "tmpl", title: `Lead with the "${tmpl[0].templateId}" email`, detail: `${Math.round(tmpl[0].rate * 100)}% reply rate vs ${Math.round(tmpl[tmpl.length - 1].rate * 100)}% for "${tmpl[tmpl.length - 1].templateId}".`, tab: "Dashboard", priority: 45 });
  if (out.length === 0) out.push({ id: "start", title: "Start the Load Line", detail: "Move your first lead to Researched. Everything else flows from there.", tab: "Load Line", priority: 1 });
  return out.sort((a, b) => b.priority - a.priority).slice(0, limit);
}

function needsAttentionCount(state: AppState, now: Date) { return needsAttention(state.loads, now).length; }

const FIXES: Partial<Record<Station, string>> = {
  "Researched": "Batch your research: do 10 leads in one sitting so intros are always drafted a day ahead.",
  "Emailed": "Send intros the same day they're drafted. Aim for 10 a day, mornings first.",
  "Follow-up": "Run the cadence every morning with the Follow-ups tab. Copy, paste, send, done in under 15 minutes.",
  "Call (Joshua)": "Move warm leads into a call block within a day. Replies go cold fast.",
  "Quote": "Quote within an hour of the call and book the close call before you hang up.",
  "Carrier sourced": "Keep a bench of 3 vetted carriers per lane, starting with the family trucks, so sourcing is a lookup, not a hunt.",
  "Carrier vetted": "Collect the carrier packet up front and run SAFER the moment an MC lands.",
  "Booked": "Send the rate con and shipper confirmation in the same sitting as the booking call.",
  "In transit": "Schedule check calls at pickup, mid-route and delivery so none slip.",
  "Delivered": "Ask for the POD the day of delivery. Chase it before the driver leaves the dock.",
  "Invoiced": "Invoice the day the POD lands. Set the day-30 reminder immediately.",
};

export type WeeklyReview = { headline: string; slowest: { station: Station; avgMs: number; n: number } | null; fix: string; stats: { label: string; value: string }[] };
export function weeklyReview(state: AppState, now = new Date()): WeeklyReview {
  const wk = 7 * 86400000;
  const sends = state.shippers.reduce((a, s) => a + (s.touchLog ?? []).filter((t) => ago(t.at, now, wk)).length, 0);
  const replies = state.shippers.filter((s) => ago(s.repliedAt, now, wk)).length;
  const calls = state.calls.filter((c) => ago(c.at, now, wk));
  const connects = calls.filter((c) => CONNECTED.includes(c.outcome)).length;
  const booked = state.loads.filter((l) => ago(l.createdAt, now, wk)).length;
  const slowest = slowestStation(state, now);
  const stats = [
    { label: "Emails sent", value: String(sends) }, { label: "Replies", value: String(replies) },
    { label: "Calls", value: `${calls.length} (${connects} connected)` }, { label: "Loads booked", value: String(booked) },
  ];
  let fix: string, headline: string;
  if (slowest) {
    headline = `Slowest step: ${slowest.station} (${fmtDuration(slowest.avgMs)} on average)`;
    fix = FIXES[slowest.station] ?? "Move the oldest card in that station today.";
  } else if (sends === 0) {
    headline = "No emails went out this week";
    fix = "Send 10 intros today. Volume is the whole game right now.";
  } else {
    headline = "Not enough movement yet to name a slow step";
    fix = "Move cards along the Load Line as things happen. The clock does the rest.";
  }
  if (sends >= 20 && replies / sends < 0.03) fix += " Replies are under 3 per 100 emails: test a shorter subject line and open with their lane.";
  return { headline, slowest, fix, stats };
}

/* ======================= dashboard ======================= */
export function dashboardMetrics(state: AppState) {
  const touchSends = state.shippers.reduce((a, s) => a + (s.touchLog ?? []).length, 0);
  const emailed = state.shippers.filter((s) => s.dateEmailed !== "").length;
  const sends = Math.max(touchSends, emailed);
  const replies = state.shippers.filter((s) => s.reply.trim() !== "" || s.repliedAt || stageIndex(s.stage) >= stageIndex("Replied")).length;
  const quotes = state.shippers.filter((s) => stageIndex(s.stage) >= stageIndex("Quote Sent") || leadStation(s) === "Quote").length;
  const bookings = state.loads.length;
  const margins = state.loads.map((l) => loadMath(l).margin).filter((m): m is number => m !== null);
  const joshuaMinutes = state.calls.reduce((a, c) => a + c.minutes, 0);
  const fees = dispatchTotals(state.dispatches);
  return {
    sends, replies, repliesPer100: sends ? (replies / sends) * 100 : null, quotes, bookings,
    marginPerLoad: margins.length ? margins.reduce((a, b) => a + b, 0) / margins.length : null,
    joshuaMinutes, minutesPerLoad: bookings ? joshuaMinutes / bookings : null, calls: state.calls.length,
    dispatchEarned: fees.earned, dispatchCollected: fees.collected, dispatchPipeline: fees.pipeline,
  };
}
export { STAGES, CALL_OUTCOMES };
