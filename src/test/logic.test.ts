import { describe, expect, it } from "vitest";
import { computeMetrics, importMissingSeed, loadMath, needsAttention, newLoad, seededState, nextLoadRef, emptyState, atLeastStage, loadsCSV, parseBackup } from "../lib/logic";
import { fillTemplate, renderTemplate, TEMPLATES } from "../lib/templates";
import { SEED_CONTRACTS, SEED_SHIPPERS } from "../lib/seed";
import type { Load } from "../lib/types";

const mk = (p: Partial<Load>) => newLoad([], { shipperName: "Acme", ...p });

describe("seed", () => {
  it("seeds 32 shippers as Prospect and all contracts", () => {
    const s = seededState();
    expect(s.shippers).toHaveLength(32);
    expect(s.shippers.every((x) => x.stage === "Prospect")).toBe(true);
    expect(s.contracts).toHaveLength(SEED_CONTRACTS.length);
    expect(SEED_SHIPPERS).toHaveLength(32);
  });
  it("is idempotent and never deletes or edits user data", () => {
    const s = seededState();
    s.shippers[0] = { ...s.shippers[0], stage: "Emailed", userNotes: "mine" };
    const removed = s.shippers.pop()!;
    const r1 = importMissingSeed(s);
    expect(r1.addedShippers).toBe(1);
    expect(r1.state.shippers).toHaveLength(32);
    expect(r1.state.shippers[0].userNotes).toBe("mine");
    expect(r1.state.shippers.some((x) => x.seedId === removed.seedId)).toBe(true);
    const r2 = importMissingSeed(r1.state);
    expect(r2.addedShippers + r2.addedContracts).toBe(0);
    expect(r2.state.shippers).toHaveLength(32);
  });
});

describe("load math", () => {
  it("computes margin, margin % and commission", () => {
    const m = loadMath({ shipperRate: "1000", carrierPay: "800", splitPct: "70" });
    expect(m.margin).toBe(200); expect(m.marginPct).toBeCloseTo(0.2); expect(m.commission).toBeCloseTo(140);
  });
  it("commission is null until split is set; margin null until both rates", () => {
    expect(loadMath({ shipperRate: "1000", carrierPay: "800", splitPct: "" }).commission).toBeNull();
    expect(loadMath({ shipperRate: "1000", carrierPay: "", splitPct: "70" }).margin).toBeNull();
    expect(loadMath({ shipperRate: "$1,000", carrierPay: "900", splitPct: "50" }).commission).toBe(50);
  });
});

describe("metrics", () => {
  it("start at zero with Prospect = 32", () => {
    const s = seededState(); const m = computeMetrics(s.shippers, s.loads);
    expect(m.emailsSent).toBe(0); expect(m.loads).toBe(0); expect(m.commissionEarned).toBe(0); expect(m.commissionPending).toBe(0);
    expect(m.avgMargin).toBeNull(); expect(m.avgCommission).toBeNull(); expect(m.replyRate).toBeNull();
  });
  it("earned = Paid with split; pending = Delivered..Invoiced", () => {
    const base = { shipperRate: "1000", carrierPay: "800", splitPct: "50" };
    const loads = [mk({ ...base, status: "Paid" }), mk({ ...base, status: "Delivered" }), mk({ ...base, status: "Invoiced" }), mk({ ...base, status: "POD received" }), mk({ ...base, status: "Booked" }), mk({ shipperRate: "500", carrierPay: "400", status: "Paid" })];
    const m = computeMetrics([], loads);
    expect(m.loads).toBe(6); expect(m.commissionEarned).toBe(100); expect(m.commissionPending).toBe(300);
    expect(m.avgMargin).toBeCloseTo(1100 / 6 > 0 ? (200 * 5 + 100) / 6 : 0);
    expect(m.avgCommission).toBe(100);
  });
  it("atLeastStage never moves backwards", () => {
    expect(atLeastStage("Paid", "Load Booked")).toBe("Paid");
    expect(atLeastStage("Prospect", "Load Booked")).toBe("Load Booked");
  });
});

describe("needs attention", () => {
  const now = new Date(2026, 11, 2, 12, 0, 0);
  const reasons = (l: Load) => needsAttention([l], now).map((a) => a.reason);
  it("flags past pickup still Booked/Dispatched", () => {
    expect(reasons(mk({ pickupDate: "2026-12-01", status: "Booked" }))).toHaveLength(1);
    expect(reasons(mk({ pickupDate: "2026-12-01", status: "Dispatched" }))).toHaveLength(1);
    expect(reasons(mk({ pickupDate: "2026-12-02", status: "Booked" }))).toHaveLength(0);
    expect(reasons(mk({ pickupDate: "2026-12-01", status: "Picked up" }))).toHaveLength(0);
  });
  it("flags Delivered with no POD, POD received with no invoice date", () => {
    expect(reasons(mk({ status: "Delivered" }))).toHaveLength(1);
    const l = mk({ status: "Delivered" }); l.docs.pod.received = true;
    expect(reasons(l)).toHaveLength(0);
    expect(reasons(mk({ status: "POD received" }))).toHaveLength(1);
    expect(reasons(mk({ status: "POD received", invoicedDate: "2026-12-01" }))).toHaveLength(0);
  });
  it("flags Invoiced > 30 days and unpaid", () => {
    expect(reasons(mk({ status: "Invoiced", invoicedDate: "2026-10-30" }))).toHaveLength(1);
    expect(reasons(mk({ status: "Invoiced", invoicedDate: "2026-11-10" }))).toHaveLength(0);
  });
  it("flags In transit with no check call in 24h", () => {
    expect(reasons(mk({ status: "In transit" }))).toHaveLength(1);
    const recent = mk({ status: "In transit", checkCalls: [{ id: "1", calledAt: new Date(now.getTime() - 3600e3).toISOString(), location: "x", statusNote: "", eta: "", contact: "" }] });
    expect(reasons(recent)).toHaveLength(0);
    const old = mk({ status: "In transit", checkCalls: [{ id: "1", calledAt: new Date(now.getTime() - 30 * 3600e3).toISOString(), location: "x", statusNote: "", eta: "", contact: "" }] });
    expect(reasons(old)).toHaveLength(1);
  });
  it("is empty when there are no loads", () => expect(needsAttention([], now)).toEqual([]));
});

describe("load refs, csv, backup", () => {
  it("auto-increments L-0001", () => {
    expect(nextLoadRef([])).toBe("L-0001");
    expect(nextLoadRef([mk({ loadRef: "L-0007" }), mk({ loadRef: "custom" })])).toBe("L-0008");
  });
  it("csv escapes quotes", () => expect(loadsCSV([mk({ shipperName: 'A "B"' })])).toContain('"A ""B"""'));
  it("backup validation", () => {
    expect(() => parseBackup("{}")).toThrow();
    expect(parseBackup(JSON.stringify(emptyState())).version).toBe(1);
  });
});

describe("templates", () => {
  const load = mk({ loadRef: "L-0001", origin: "Taylor, MI", destination: "Chicago, IL", shipperRate: "1500", pickupDate: "2026-12-10" });
  it("has 8 templates, all copy-only text with the signature", () => {
    expect(TEMPLATES).toHaveLength(8);
    for (const t of TEMPLATES) {
      const out = renderTemplate(t, load);
      expect(out).toContain("Joshua Chacon\nFreight Agent, [BROKER NAME]\n[PHONE] | joshuachacon22@gmail.com\n[POSTAL ADDRESS]");
      expect(out).not.toMatch(/\{\{/);
      expect(out).not.toMatch(/mailto:/i);
    }
  });
  it("fills known values and brackets the unknown ones", () => {
    const out = fillTemplate("{{load_ref}} {{origin}} {{delivery_date}} {{carrier_name}} {{shipper_rate}}", load);
    expect(out).toBe("L-0001 Taylor, MI [DELIVERY DATE] [CARRIER NAME] $1,500.00");
  });
  it("invoice template has required placeholders", () => {
    const inv = renderTemplate(TEMPLATES[6], load);
    for (const k of ["[NET TERMS]", "[REMIT-TO DETAILS]", "[BROKER NAME]", "L-0001", "Chicago, IL", "$1,500.00"]) expect(inv).toContain(k);
  });
});
