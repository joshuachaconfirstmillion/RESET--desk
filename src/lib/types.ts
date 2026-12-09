export const STAGES = ["Prospect", "Emailed", "Replied", "Quote Sent", "Load Booked", "Paid"] as const;
export type Stage = (typeof STAGES)[number];

export const LOAD_STATUSES = ["Booked", "Dispatched", "Picked up", "In transit", "Delivered", "POD received", "Invoiced", "Paid"] as const;
export type LoadStatus = (typeof LOAD_STATUSES)[number];

export const DOC_TYPES = ["rate_con", "bol", "pod", "invoice"] as const;
export type DocType = (typeof DOC_TYPES)[number];
export const DOC_LABELS: Record<DocType, string> = { rate_con: "Rate con", bol: "BOL", pod: "POD", invoice: "Invoice" };

export const CONTRACT_STATUSES = ["New", "Reviewed", "Watching", "Ignored"] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export type Shipper = {
  id: string; seedId: number | null;
  company: string; city: string; category: string; ships: string; website: string; contactPage: string; email: string; notes: string;
  stage: Stage; dateEmailed: string; followUp1: string; followUp2: string; reply: string;
  lane: string; volume: string; equipment: string;
  rateQuoted: string; margin: string; commission: string; userNotes: string; doNotContact: boolean;
  // Load Line / Speedee fields (optional so older backups still load)
  station?: LeadStation; stationLog?: StationEntry[]; checks?: Record<string, boolean>;
  touchLog?: Touch[]; snoozeUntil?: string; repliedAt?: string; contactName?: string; phone?: string;
};

export type Contract = {
  id: string; seedId: string | null;
  group: string; title: string; buyer: string; location: string; due: string; dueNote: string; link: string; eligibility: string; fit: string;
  status: ContractStatus; userNotes: string;
};

export type Batch = { id: string; date: string; approved: number; sent: number; notes: string };

export type CheckCall = { id: string; calledAt: string; location: string; statusNote: string; eta: string; contact: string };
export type LoadDoc = { received: boolean; receivedAt: string; note: string };

export type Load = {
  id: string; loadRef: string; shipperId: string | null; shipperName: string;
  carrierName: string; carrierContact: string; carrierMc: string;
  origin: string; destination: string; pickupDate: string; deliveryDate: string;
  equipment: string; commodity: string; weightLbs: string;
  shipperRate: string; carrierPay: string; splitPct: string;
  status: LoadStatus; invoicedDate: string; paidDate: string; notes: string;
  checkCalls: CheckCall[]; docs: Record<DocType, LoadDoc>;
  createdAt: string;
  // Load Line / Speedee fields
  carrierDot?: string; authorityStart?: string; prebook?: "Carrier sourced" | "Carrier vetted" | null;
  stationLog?: StationEntry[]; checks?: Record<string, boolean>;
  vet?: { checks: Record<string, boolean>; flags: Record<string, boolean> };
  /** Last Desk AI result for this load. Optional so older backups still open. */
  ai?: { fields?: Record<string, string>; missing?: string[] };
};


export const LEAD_STATIONS = ["Prospect", "Researched", "Emailed", "Follow-up", "Call (Joshua)", "Quote"] as const;
export type LeadStation = (typeof LEAD_STATIONS)[number];
export const LOAD_STATIONS = ["Carrier sourced", "Carrier vetted", "Booked", "In transit", "Delivered", "Invoiced", "Paid"] as const;
export type LoadStation = (typeof LOAD_STATIONS)[number];
export const STATIONS = [...LEAD_STATIONS, ...LOAD_STATIONS] as const;
export type Station = LeadStation | LoadStation;
/** "Won" marks a lead whose load has been booked; the load takes over from there. */
export type LogStation = Station | "Won";
export type StationEntry = { station: LogStation; at: string };
export type Touch = { day: number; templateId: string; at: string };

export type CallKind = "shipper_intro" | "followup" | "quote_close" | "carrier_booking";
export const CALL_OUTCOMES = ["Connected", "Interested", "Quote requested", "Booked", "Voicemail", "No answer", "Not now", "Not interested"] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];
export type CallLog = { id: string; at: string; kind: CallKind; shipperId: string | null; loadId: string | null; name: string; outcome: CallOutcome; minutes: number };

export type Truck = { id: string; driver: string; equipment: string; lanes: string; homeTime: string; targetPerMile: string; feePct: string; mpg: string; notes: string };
export type DispatchRun = { id: string; truckId: string; date: string; route: string; rate: string; loadedMiles: string; deadheadMiles: string; feePct: string; status: "Booked" | "Delivered" | "Fee paid"; notes: string };

export type AppState = {
  version: 1; shippers: Shipper[]; contracts: Contract[]; batches: Batch[]; loads: Load[];
  calls: CallLog[]; trucks: Truck[]; dispatches: DispatchRun[];
};

/** On-device files. The bytes live in IndexedDB; backups carry them as base64. */
export const ATTACHMENT_TYPES = ["rate_con", "bol", "pod", "invoice", "other"] as const;
export type AttachmentType = (typeof ATTACHMENT_TYPES)[number];
export const ATTACHMENT_LABELS: Record<AttachmentType, string> = {
  rate_con: "Rate con", bol: "BOL", pod: "POD", invoice: "Invoice", other: "Other",
};
export type AttachmentOwner = "load" | "shipper";
export type AttachmentMeta = {
  id: string; ownerType: AttachmentOwner; ownerId: string;
  name: string; type: AttachmentType; mime: string; size: number; addedAt: string;
};
/** Backup copy of a file. Absent on older backups, which still load. */
export type AttachmentBackup = AttachmentMeta & { data: string };
