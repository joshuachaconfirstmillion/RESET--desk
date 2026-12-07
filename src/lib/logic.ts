import { SEED_CONTRACTS, SEED_SHIPPERS } from "./seed";
import {
  ATTACHMENT_TYPES, DOC_TYPES, LOAD_STATUSES, STAGES,
  type AppState, type AttachmentBackup, type AttachmentType, type Contract, type DocType, type Load, type LoadDoc, type LoadStatus, type Shipper, type Stage,
} from "./types";

export const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export const stageIndex = (s: Stage) => STAGES.indexOf(s);
export const statusIndex = (s: LoadStatus) => LOAD_STATUSES.indexOf(s);

export function todayISO(d = new Date()): string {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"), day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addBusinessDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y || 1970, (m || 1) - 1, d || 1);
  let added = 0;
  while (added < n) {
    date.setDate(date.getDate() + 1);
    const wd = date.getDay();
    if (wd !== 0 && wd !== 6) added++;
  }
  return todayISO(date);
}

export function suggestFollowUps(dateEmailed: string) {
  const followUp1 = addBusinessDays(dateEmailed, 4);
  return { followUp1, followUp2: addBusinessDays(followUp1, 7) };
}

/** Days from today to due (both YYYY-MM-DD). Negative = past. */
export function daysUntil(due: string, today: string): number {
  const toUTC = (s: string) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y || 1970, (m || 1) - 1, d || 1); };
  return Math.round((toUTC(due) - toUTC(today)) / 86400000);
}

export const num = (s: string | number | null | undefined): number | null => {
  if (s === null || s === undefined || s === "") return null;
  const v = typeof s === "number" ? s : parseFloat(String(s).replace(/[$,]/g, ""));
  return Number.isFinite(v) ? v : null;
};

/* ---------- seed (idempotent) ---------- */
export function newShipperFromSeed(s: (typeof SEED_SHIPPERS)[number]): Shipper {
  return {
    id: uid(), seedId: s.seedId, company: s.company, city: s.city, category: s.category, ships: s.ships,
    website: s.website, contactPage: s.contactPage, email: s.email, notes: s.notes,
    stage: "Prospect", dateEmailed: "", followUp1: "", followUp2: "", reply: "", lane: "", volume: "", equipment: "",
    rateQuoted: "", margin: "", commission: "", userNotes: "", doNotContact: false,
  };
}
export function newContractFromSeed(c: (typeof SEED_CONTRACTS)[number]): Contract {
  return { id: uid(), seedId: c.seedId, group: c.group, title: c.title, buyer: c.buyer, location: c.location, due: c.due, dueNote: c.dueNote, link: c.link, eligibility: c.eligibility, fit: c.fit, status: "New", userNotes: "" };
}
export function emptyState(): AppState {
  return { version: 1, shippers: [], contracts: [], batches: [], loads: [], calls: [], trucks: [], dispatches: [] };
}
/** Inserts only seed rows whose seedId is missing. Never deletes or edits existing rows. */
export function importMissingSeed(state: AppState): { state: AppState; addedShippers: number; addedContracts: number } {
  const haveS = new Set(state.shippers.map((s) => s.seedId).filter((x) => x !== null));
  const haveC = new Set(state.contracts.map((c) => c.seedId).filter((x) => x !== null));
  const newS = SEED_SHIPPERS.filter((s) => !haveS.has(s.seedId)).map(newShipperFromSeed);
  const newC = SEED_CONTRACTS.filter((c) => !haveC.has(c.seedId)).map(newContractFromSeed);
  return {
    state: { ...state, shippers: [...state.shippers, ...newS], contracts: [...state.contracts, ...newC] },
    addedShippers: newS.length, addedContracts: newC.length,
  };
}
export function seededState(): AppState { return importMissingSeed(emptyState()).state; }

/* ---------- pipeline ---------- */
export function moveStage(card: Shipper, stage: Stage, today: string): Shipper {
  const next = { ...card, stage };
  if (stage === "Emailed" && !next.dateEmailed) {
    next.dateEmailed = today;
    if (!next.followUp1 && !next.followUp2) Object.assign(next, suggestFollowUps(today));
  }
  return next;
}
export const atLeastStage = (cur: Stage, min: Stage): Stage => (stageIndex(cur) >= stageIndex(min) ? cur : min);

export function followUpsDue(cards: Shipper[], today: string) {
  const out: { card: Shipper; which: string; date: string; overdue: boolean }[] = [];
  for (const c of cards) {
    if (c.doNotContact || c.stage !== "Emailed" || c.reply.trim() !== "") continue;
    const fu = [["Follow-up 1", c.followUp1], ["Follow-up 2", c.followUp2]] as const;
    for (const [which, date] of fu) if (date && date <= today) out.push({ card: c, which, date, overdue: date < today });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/* ---------- loads math ---------- */
export function loadMath(l: Pick<Load, "shipperRate" | "carrierPay" | "splitPct">) {
  const rate = num(l.shipperRate), pay = num(l.carrierPay), split = num(l.splitPct);
  const margin = rate !== null && pay !== null ? rate - pay : null;
  const marginPct = margin !== null && rate ? margin / rate : null;
  const commission = margin !== null && split !== null ? margin * (split / 100) : null;
  return { rate, pay, split, margin, marginPct, commission };
}

export function emptyDocs(): Record<DocType, LoadDoc> {
  return Object.fromEntries(DOC_TYPES.map((d) => [d, { received: false, receivedAt: "", note: "" }])) as Record<DocType, LoadDoc>;
}

export function nextLoadRef(loads: Load[]): string {
  let max = 0;
  for (const l of loads) { const m = /^L-(\d+)$/.exec(l.loadRef); if (m) max = Math.max(max, Number(m[1])); }
  return `L-${String(max + 1).padStart(4, "0")}`;
}

export function newLoad(loads: Load[], init: Partial<Load> = {}): Load {
  return {
    id: uid(), loadRef: nextLoadRef(loads), shipperId: null, shipperName: "", carrierName: "", carrierContact: "", carrierMc: "",
    origin: "", destination: "", pickupDate: "", deliveryDate: "", equipment: "", commodity: "", weightLbs: "",
    shipperRate: "", carrierPay: "", splitPct: "", status: "Booked", invoicedDate: "", paidDate: "", notes: "",
    checkCalls: [], docs: emptyDocs(), createdAt: new Date().toISOString(), ...init,
  };
}

export type Attention = { load: Load; reason: string };
export function needsAttention(loads: Load[], now = new Date()): Attention[] {
  const today = todayISO(now);
  const out: Attention[] = [];
  for (const l of loads) {
    if (l.pickupDate && l.pickupDate < today && (l.status === "Booked" || l.status === "Dispatched"))
      out.push({ load: l, reason: `Pickup date ${l.pickupDate} has passed and status is still ${l.status}` });
    if (l.status === "Delivered" && !l.docs.pod.received)
      out.push({ load: l, reason: "Delivered but POD not checked off" });
    if (l.status === "POD received" && !l.invoicedDate)
      out.push({ load: l, reason: "POD received but no invoice date" });
    if (l.status === "Invoiced" && l.invoicedDate && daysUntil(l.invoicedDate, today) < -30)
      out.push({ load: l, reason: `Invoiced ${-daysUntil(l.invoicedDate, today)} days ago and not paid` });
    if (l.status === "In transit") {
      const last = l.checkCalls.reduce((a, c) => Math.max(a, Date.parse(c.calledAt) || 0), 0);
      if (!last || now.getTime() - last > 24 * 3600 * 1000) out.push({ load: l, reason: "In transit with no check call in the last 24 hours" });
    }
  }
  return out;
}

/* ---------- metrics ---------- */
export function computeMetrics(shippers: Shipper[], loads: Load[]) {
  const atLeast = (s: Stage) => shippers.filter((c) => stageIndex(c.stage) >= stageIndex(s));
  const emailsSent = shippers.filter((c) => c.dateEmailed !== "").length;
  const replies = shippers.filter((c) => c.reply.trim() !== "" || stageIndex(c.stage) >= stageIndex("Replied")).length;
  const quotes = atLeast("Quote Sent").length;
  const bookedShippers = atLeast("Load Booked").length;
  const paidShippers = atLeast("Paid").length;
  const ratio = (a: number, b: number) => (b === 0 ? null : a / b);
  const math = loads.map((l) => ({ l, ...loadMath(l) }));
  const commissionEarned = math.filter((x) => x.l.status === "Paid" && x.commission !== null).reduce((a, x) => a + (x.commission ?? 0), 0);
  const pendingFrom = statusIndex("Delivered"), pendingTo = statusIndex("Invoiced");
  const commissionPending = math
    .filter((x) => statusIndex(x.l.status) >= pendingFrom && statusIndex(x.l.status) <= pendingTo && x.commission !== null)
    .reduce((a, x) => a + (x.commission ?? 0), 0);
  const margins = math.filter((x) => x.margin !== null);
  const comms = math.filter((x) => x.commission !== null);
  return {
    emailsSent, replies, quotes, loads: loads.length, commissionEarned, commissionPending,
    replyRate: ratio(replies, emailsSent),
    conversions: [
      { label: "Emailed → Replied", value: ratio(replies, emailsSent) },
      { label: "Replied → Quote Sent", value: ratio(quotes, replies) },
      { label: "Quote Sent → Load Booked", value: ratio(bookedShippers, quotes) },
      { label: "Load Booked → Paid", value: ratio(paidShippers, bookedShippers) },
    ],
    avgMargin: margins.length === 0 ? null : margins.reduce((a, x) => a + (x.margin ?? 0), 0) / margins.length,
    avgCommission: comms.length === 0 ? null : comms.reduce((a, x) => a + (x.commission ?? 0), 0) / comms.length,
  };
}

/* ---------- csv ---------- */
const csvEsc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
export function pipelineCSV(cards: Shipper[]): string {
  const cols: (keyof Shipper)[] = ["seedId", "company", "city", "category", "stage", "dateEmailed", "followUp1", "followUp2", "reply", "lane", "volume", "equipment", "rateQuoted", "margin", "commission", "userNotes", "doNotContact"];
  return [cols.join(","), ...cards.map((c) => cols.map((k) => csvEsc(c[k])).join(","))].join("\n");
}
export function loadsCSV(loads: Load[]): string {
  const head = ["load_ref", "shipper", "carrier", "origin", "destination", "pickup", "delivery", "status", "shipper_rate", "carrier_pay", "margin", "margin_pct", "split_pct", "commission", "invoiced", "paid"];
  const rows = loads.map((l) => {
    const m = loadMath(l);
    return [l.loadRef, l.shipperName, l.carrierName, l.origin, l.destination, l.pickupDate, l.deliveryDate, l.status, l.shipperRate, l.carrierPay,
      m.margin ?? "", m.marginPct === null ? "" : (m.marginPct * 100).toFixed(1), l.splitPct, m.commission ?? "", l.invoicedDate, l.paidDate].map(csvEsc).join(",");
  });
  return [head.join(","), ...rows].join("\n");
}

export const fmtMoney = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const fmtPct = (n: number | null) => (n === null ? "-" : `${(n * 100).toFixed(0)}%`);

/* ---------- backup validation ---------- */
export const LARGE_BACKUP_BYTES = 8 * 1024 * 1024;

const ATTACHMENT_TYPE_SET = new Set<string>(ATTACHMENT_TYPES);

function sanitizeAttachment(raw: unknown): AttachmentBackup | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Partial<AttachmentBackup>;
  if (typeof a.id !== "string" || typeof a.ownerId !== "string" || typeof a.name !== "string" || typeof a.data !== "string") return null;
  if (a.ownerType !== "load" && a.ownerType !== "shipper") return null;
  if (typeof a.type !== "string" || !ATTACHMENT_TYPE_SET.has(a.type)) return null;
  return {
    id: a.id, ownerType: a.ownerType, ownerId: a.ownerId, name: a.name,
    type: a.type as AttachmentType, mime: typeof a.mime === "string" ? a.mime : "application/octet-stream",
    size: typeof a.size === "number" ? a.size : 0, addedAt: typeof a.addedAt === "string" ? a.addedAt : "",
    data: a.data,
  };
}

/** `attachments === null` means an older backup that did not mention files. */
export function readBackup(text: string): { state: AppState; attachments: AttachmentBackup[] | null } {
  const d = JSON.parse(text);
  if (!d || d.version !== 1 || !Array.isArray(d.shippers) || !Array.isArray(d.contracts) || !Array.isArray(d.batches) || !Array.isArray(d.loads))
    throw new Error("Not a RESET Fleet backup file");
  const hasFiles = Object.prototype.hasOwnProperty.call(d, "attachments");
  const attachments = hasFiles ? (Array.isArray(d.attachments) ? (d.attachments as unknown[]).map(sanitizeAttachment).filter((x): x is AttachmentBackup => !!x) : []) : null;
  delete d.attachments;
  return { state: migrate(d), attachments };
}

export function parseBackup(text: string): AppState {
  return readBackup(text).state;
}

export function isLargeBackup(bytes: number): boolean {
  return bytes >= LARGE_BACKUP_BYTES;
}

/** Checking off Rate con / BOL / POD / Invoice when a matching file is saved. */
export function receiveDoc(load: Load, kind: string, today = todayISO()): Load {
  if (kind !== "rate_con" && kind !== "bol" && kind !== "pod" && kind !== "invoice") return load;
  const cur = load.docs?.[kind];
  if (!cur || cur.received) return load;
  return { ...load, docs: { ...load.docs, [kind]: { ...cur, received: true, receivedAt: cur.receivedAt || today } } };
}

/** Fills fields added after v1 so older backups and stored data keep loading. */
export function migrate(d: Partial<AppState> & { version: 1 }): AppState {
  return { ...(d as AppState), calls: d.calls ?? [], trucks: d.trucks ?? [], dispatches: d.dispatches ?? [] };
}
