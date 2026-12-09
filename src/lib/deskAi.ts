import type { Load } from "./types";

export const DESK_AI_URL = "https://reset-fleet.pages.dev/api/desk-ai";
export const DESK_KEY = "reset-desk-ai-key-v1";
export const MAX_INPUT = 8000;
export const NO_KEY = "Add your Desk AI key in Settings";

export const AI_FIELDS = [
  "shipper", "contact", "email", "phone",
  "pickup_city", "pickup_state", "pickup_date", "pickup_time", "pickup_number",
  "delivery_city", "delivery_state", "delivery_date", "delivery_time", "delivery_number",
  "equipment", "commodity", "weight_lbs", "dims", "pieces",
  "hazmat", "cross_border", "accessorials", "rate", "notes",
] as const;
export type AiField = (typeof AI_FIELDS)[number];
export type AiFields = Partial<Record<AiField, string>>;
export type AiTask = "extract" | "check" | "paperwork";
export type AiResult = { ok: true; fields: AiFields; missing: string[]; draft: string };

export const FIELD_LABELS: Record<AiField, string> = {
  shipper: "Shipper", contact: "Contact", email: "Email", phone: "Phone",
  pickup_city: "Pickup city", pickup_state: "Pickup state", pickup_date: "Pickup date", pickup_time: "Pickup time", pickup_number: "Pickup number",
  delivery_city: "Delivery city", delivery_state: "Delivery state", delivery_date: "Delivery date", delivery_time: "Delivery time", delivery_number: "Delivery number",
  equipment: "Equipment", commodity: "Commodity", weight_lbs: "Weight (lbs)", dims: "Dims", pieces: "Pieces",
  hazmat: "Hazmat", cross_border: "Cross border", accessorials: "Accessorials", rate: "Rate", notes: "Notes",
};

export function getDeskKey(): string {
  try { return localStorage.getItem(DESK_KEY) ?? ""; } catch { return ""; }
}
export function setDeskKey(value: string): void {
  const v = value.trim();
  if (!v) localStorage.removeItem(DESK_KEY);
  else localStorage.setItem(DESK_KEY, v);
}
export function clearDeskKey(): void {
  localStorage.removeItem(DESK_KEY);
}

export class DeskAiError extends Error {}

function asText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "yes" : "no";
  return "";
}

export function readFields(raw: unknown): AiFields {
  if (!raw || typeof raw !== "object") return {};
  const src = raw as Record<string, unknown>;
  const out: AiFields = {};
  for (const key of AI_FIELDS) {
    const text = asText(src[key]);
    if (text) out[key] = text;
  }
  return out;
}

function splitPlace(value: string): [string, string] {
  const v = value.trim();
  if (!v) return ["", ""];
  const m = /^(.*?)(?:,\s*|\s+)([A-Za-z]{2})$/.exec(v);
  if (!m) return [v, ""];
  return [m[1].trim(), m[2].toUpperCase()];
}

function joinPlace(city: string, state: string): string {
  return [city.trim(), state.trim()].filter(Boolean).join(", ");
}

/** Values already on the load, in the same names the API uses. */
export function loadSnapshot(load: Load): Record<AiField, string> {
  const [pickupCity, pickupState] = splitPlace(load.origin);
  const [deliveryCity, deliveryState] = splitPlace(load.destination);
  const saved = load.ai?.fields ?? {};
  const pick = (field: AiField, column: string) => (column.trim() || saved[field] || "").trim();
  return {
    shipper: load.shipperName.trim(),
    contact: (saved.contact ?? "").trim(),
    email: (saved.email ?? "").trim(),
    phone: (saved.phone ?? "").trim(),
    pickup_city: pick("pickup_city", pickupCity),
    pickup_state: pick("pickup_state", pickupState),
    pickup_date: load.pickupDate.trim(),
    pickup_time: (saved.pickup_time ?? "").trim(),
    pickup_number: (saved.pickup_number ?? "").trim(),
    delivery_city: pick("delivery_city", deliveryCity),
    delivery_state: pick("delivery_state", deliveryState),
    delivery_date: load.deliveryDate.trim(),
    delivery_time: (saved.delivery_time ?? "").trim(),
    delivery_number: (saved.delivery_number ?? "").trim(),
    equipment: load.equipment.trim(),
    commodity: load.commodity.trim(),
    weight_lbs: load.weightLbs.trim(),
    dims: (saved.dims ?? "").trim(),
    pieces: (saved.pieces ?? "").trim(),
    hazmat: (saved.hazmat ?? "").trim(),
    cross_border: (saved.cross_border ?? "").trim(),
    accessorials: (saved.accessorials ?? "").trim(),
    rate: load.shipperRate.trim(),
    notes: load.notes.trim(),
  };
}

export function currentField(load: Load, field: AiField): string {
  return loadSnapshot(load)[field];
}

export type Proposal = { field: AiField; label: string; current: string; next: string };

export function proposals(load: Load, incoming: AiFields): Proposal[] {
  return AI_FIELDS.flatMap((field) => {
    const next = (incoming[field] ?? "").trim();
    if (!next) return [];
    return [{ field, label: FIELD_LABELS[field], current: currentField(load, field), next }];
  });
}

function keep(current: string, incoming: string, overwrite: boolean): string {
  const next = incoming.trim();
  if (!next) return current;
  if (!current.trim() || current.trim() === next || overwrite) return next;
  return current;
}

/** Fill empty load fields from an extract. Filled fields change only when overwrite is set. */
export function applyFields(load: Load, incoming: AiFields, overwrite: boolean): Load {
  const now = loadSnapshot(load);
  const fields: Record<string, string> = { ...(load.ai?.fields ?? {}) };
  const take = (field: AiField) => {
    const value = keep(now[field], incoming[field] ?? "", overwrite);
    if (value) fields[field] = value;
    else delete fields[field];
    return value;
  };
  for (const field of AI_FIELDS) {
    if (field === "pickup_city" || field === "pickup_state" || field === "delivery_city" || field === "delivery_state") continue;
    take(field);
  }
  const pickupCity = take("pickup_city");
  const pickupState = take("pickup_state");
  const deliveryCity = take("delivery_city");
  const deliveryState = take("delivery_state");
  const placeChanged = (built: string, existing: string) => built && (overwrite || !existing.trim());
  return {
    ...load,
    shipperName: fields.shipper ?? "",
    equipment: fields.equipment ?? "",
    commodity: fields.commodity ?? "",
    weightLbs: fields.weight_lbs ?? "",
    shipperRate: fields.rate ?? "",
    notes: fields.notes ?? "",
    pickupDate: fields.pickup_date ?? "",
    deliveryDate: fields.delivery_date ?? "",
    origin: placeChanged(joinPlace(pickupCity, pickupState), load.origin) ? joinPlace(pickupCity, pickupState) : load.origin,
    destination: placeChanged(joinPlace(deliveryCity, deliveryState), load.destination) ? joinPlace(deliveryCity, deliveryState) : load.destination,
    ai: { fields, missing: load.ai?.missing ?? [] },
  };
}

export function withMissing(load: Load, missing: string[]): Load {
  return { ...load, ai: { fields: { ...(load.ai?.fields ?? {}) }, missing } };
}

export function appendNote(notes: string, draft: string): string {
  const text = draft.trim();
  if (!text) return notes;
  if (notes.includes(text)) return notes;
  return notes.trim() ? `${notes.trim()}\n\n${text}` : text;
}

export async function askDeskAi(task: AiTask, input: string, load: Load, key = getDeskKey()): Promise<AiResult> {
  const secret = key.trim();
  if (!secret) throw new DeskAiError(NO_KEY);
  const text = input.trim();
  if (!text) throw new DeskAiError("Paste an email or RFQ first.");
  if (text.length > MAX_INPUT) throw new DeskAiError("That paste is over 8000 characters. Shorten it and try again.");
  let res: Response;
  try {
    res = await fetch(DESK_AI_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Desk-Key": secret },
      body: JSON.stringify({ task, input: text, load: loadSnapshot(load) }),
    });
  } catch {
    throw new DeskAiError("Could not reach Desk AI. Check your connection and try again.");
  }
  let body: unknown;
  try { body = await res.json(); } catch { throw new DeskAiError("Desk AI sent a response this desk could not read."); }
  if (!body || typeof body !== "object") throw new DeskAiError("Desk AI sent a response this desk could not read.");
  const row = body as { ok?: boolean; error?: unknown; fields?: unknown; missing?: unknown; draft?: unknown };
  if (row.ok !== true) {
    const message = asText(row.error);
    throw new DeskAiError(message || "Desk AI could not do that.");
  }
  if (!res.ok) throw new DeskAiError("Desk AI could not do that.");
  const missing = Array.isArray(row.missing) ? row.missing.map(asText).filter(Boolean) : [];
  return { ok: true, fields: readFields(row.fields), missing, draft: typeof row.draft === "string" ? row.draft : "" };
}
