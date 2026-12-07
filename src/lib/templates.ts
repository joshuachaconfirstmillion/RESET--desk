import type { Load } from "./types";
import { loadMath, fmtMoney } from "./logic";

export type Template = { id: string; title: string; subject: string; body: string };

export const SIGNATURE = "Joshua Chacon\nFreight Agent, [BROKER NAME]\n[PHONE] | joshuachacon22@gmail.com\n[POSTAL ADDRESS]";

const T = (id: string, title: string, subject: string, body: string): Template => ({ id, title, subject, body: `${body}\n\nThank you,\n${SIGNATURE}` });

export const TEMPLATES: Template[] = [
  T("booked", "Shipper: load booked confirmation", "Load {{load_ref}} confirmed: {{origin}} to {{destination}}",
    "Hi {{shipper_name}},\n\nThis confirms load {{load_ref}}.\n\nPickup: {{origin}} on {{pickup_date}}\nDelivery: {{destination}} on {{delivery_date}}\nEquipment: {{equipment}}\nRate: {{shipper_rate}}\n\nI will update you when a carrier is dispatched."),
  T("dispatched", "Shipper: carrier dispatched", "Load {{load_ref}}: carrier dispatched",
    "Hi {{shipper_name}},\n\nLoad {{load_ref}} ({{origin}} to {{destination}}) has a carrier assigned: {{carrier_name}}.\n\nScheduled pickup: {{pickup_date}}\nScheduled delivery: {{delivery_date}}\n\nI will let you know once the load is picked up."),
  T("pickedup", "Shipper: picked up", "Load {{load_ref}}: picked up",
    "Hi {{shipper_name}},\n\nLoad {{load_ref}} has been picked up at {{origin}} by {{carrier_name}}.\n\nScheduled delivery to {{destination}}: {{delivery_date}}\n\nI will send updates as it moves."),
  T("intransit", "Shipper: in transit / ETA update", "Load {{load_ref}}: in transit update",
    "Hi {{shipper_name}},\n\nQuick update on load {{load_ref}} ({{origin}} to {{destination}}) with {{carrier_name}}.\n\nCurrent status: [STATUS / LOCATION]\nETA: [ETA]\nScheduled delivery: {{delivery_date}}\n\nI will update you again if anything changes."),
  T("delivered", "Shipper: delivered + POD attached", "Load {{load_ref}}: delivered, POD attached",
    "Hi {{shipper_name}},\n\nLoad {{load_ref}} was delivered to {{destination}}. The signed proof of delivery is attached.\n\nI will send the invoice separately. Please let me know if you need anything else."),
  T("delay", "Shipper: delay notice", "Load {{load_ref}}: delay notice",
    "Hi {{shipper_name}},\n\nI want to let you know about a delay on load {{load_ref}} ({{origin}} to {{destination}}).\n\nReason: [REASON]\nNew ETA: [NEW ETA]\nOriginal delivery date: {{delivery_date}}\n\nI am staying on it with {{carrier_name}} and will update you as soon as I have more."),
  T("invoice", "Invoice email", "Invoice for load {{load_ref}}: {{origin}} to {{destination}}",
    "Hi {{shipper_name}},\n\nPlease find the invoice for load {{load_ref}} attached.\n\nLoad: {{load_ref}}\nLane: {{origin}} to {{destination}}\nPickup: {{pickup_date}}   Delivery: {{delivery_date}}\nAmount due: {{shipper_rate}}\nPayment terms: [NET TERMS]\nRemit to: [REMIT-TO DETAILS]\nBilled by: [BROKER NAME]\n\nThe signed POD is attached for your records."),
  T("reminder", "Payment reminder (30 days)", "Friendly reminder: invoice for load {{load_ref}}",
    "Hi {{shipper_name}},\n\nA friendly reminder that the invoice for load {{load_ref}} ({{origin}} to {{destination}}, {{shipper_rate}}) is now past 30 days. Could you let me know when we can expect payment?\n\nPayment terms: [NET TERMS]\nRemit to: [REMIT-TO DETAILS]\n\nIf it has already been sent, please disregard this note."),
];

function valuesFor(l: Load | null): Record<string, string> {
  const rate = l ? loadMath(l).rate : null;
  return {
    shipper_name: l?.shipperName ?? "", load_ref: l?.loadRef ?? "", origin: l?.origin ?? "", destination: l?.destination ?? "",
    pickup_date: l?.pickupDate ?? "", delivery_date: l?.deliveryDate ?? "", carrier_name: l?.carrierName ?? "",
    equipment: l?.equipment ?? "", shipper_rate: rate === null ? "" : fmtMoney(rate),
  };
}

/** Fills {{placeholders}}; anything missing stays visible as [BRACKETED PLACEHOLDER]. */
export function fillTemplate(text: string, load: Load | null): string {
  const v = valuesFor(load);
  return text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => (v[k] ? v[k] : `[${k.replace(/_/g, " ").toUpperCase()}]`));
}
export const renderTemplate = (t: Template, load: Load | null) => `Subject: ${fillTemplate(t.subject, load)}\n\n${fillTemplate(t.body, load)}`;

/* ---------- outreach cadence emails (copy-only; you send them from Gmail) ---------- */
import type { Shipper } from "./types";

const OUT = (id: string, title: string, subject: string, body: string): Template => ({ id, title, subject, body: `${body}\n\n${SIGNATURE}` });

export const OUTREACH: Template[] = [
  OUT("intro", "Day 0 · Intro", "Trucks for {{company}}'s freight out of Michigan",
    "Hi {{contact}},\n\nI'm Joshua, a freight agent here in Taylor. I help Michigan shippers like {{company}} get {{ships}} moved on flatbed, step deck and van, with a truck that shows up and a person who answers the phone when plans change.\n\nI can build you a quote on one lane in under an hour. Send me a pickup, a drop and a weight, and I'll come back with a firm number.\n\nWorth a quick call this week?"),
  OUT("followup", "Day 3 · Follow-up", "Re: Trucks for {{company}}'s freight out of Michigan",
    "Hi {{contact}},\n\nQuick follow-up on my note. Most shippers I talk to have one lane that's always a scramble. If {{company}} has one, give me the details and I'll turn it around today.\n\nI'm based in Taylor, right in the Downriver steel corridor, and I check in on every load from pickup to delivery so you never have to chase anyone."),
  OUT("value", "Day 7 · Value add", "A backup truck for {{company}}",
    "Hi {{contact}},\n\nOne thing that helps shippers sleep better: a backup carrier who's already vetted and ready. I work with owner-operators across southeast Michigan, so when your regular carrier falls through, you have a call to make.\n\nWant me to be your backup on the next tight load? No commitment, just a number and a truck."),
  OUT("breakup", "Day 14 · Last note", "Should I close the loop on {{company}}?",
    "Hi {{contact}},\n\nI don't want to clutter your inbox, so this is my last note for now. If freight coverage ever gets tight, I'm one call away and I'll treat your first load like it's my biggest account.\n\nIf now isn't the time, just say so and I'll check back later in the year."),
];

export function fillOutreach(t: Template, s: Shipper): { subject: string; body: string; text: string } {
  const ships = (s.ships.split(/[;,]/)[0] || "freight").trim().toLowerCase();
  const sub = (x: string) => x.replace(/\{\{company\}\}/g, s.company.replace(/\s*\(.*\)$/, "")).replace(/\{\{contact\}\}/g, s.contactName?.trim() || "there").replace(/\{\{ships\}\}/g, ships);
  const subject = sub(t.subject), body = sub(t.body);
  return { subject, body, text: `Subject: ${subject}\n\n${body}` };
}
