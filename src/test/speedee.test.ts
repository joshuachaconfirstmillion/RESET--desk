import { describe, expect, it } from "vitest";
import { emptyState, importMissingSeed, newLoad, seededState, parseBackup } from "../lib/logic";
import {
  applyCallOutcome, bestCallHours, buildCallBlocks, callScript, conversionBy, dashboardMetrics, dispatchTotals, evaluateRun, fmtDuration,
  leadStation, loadStation, markTouchSent, moveLead, moveLoad, nextBestActions, normalizeState, saferUrl, slowestStation, stationStats,
  templateStats, touchesDue, upcomingTouches, vetVerdict, weeklyReview, snoozeLead, shipperPhone, checklistProgress, toggleCheck, medianReplyDay, CONNECTED, KIND_MINUTES,
} from "../lib/speedee";
import { fillOutreach, OUTREACH } from "../lib/templates";
import type { AppState, Load, Shipper } from "../lib/types";

const T0 = new Date(2026, 11, 7, 9, 0, 0);
const plus = (d: Date, ms: number) => new Date(d.getTime() + ms);
const H = 3600e3, D = 86400e3;
const state = (f?: (s: AppState) => void): AppState => { const s = normalizeState(seededState(), T0); f?.(s); return s; };
const sh = (s: AppState, i = 0) => s.shippers[i];
const withShipper = (s: AppState, i: number, p: Partial<Shipper>): AppState => ({ ...s, shippers: s.shippers.map((x, k) => (k === i ? { ...x, ...p } : x)) });

describe("stations", () => {
  it("existing data maps onto the line and moving keeps the older stage in step", () => {
    const s = state();
    expect(leadStation(sh(s))).toBe("Prospect");
    const m = moveLead(sh(s), "Emailed", "2026-12-07");
    expect(m.stage).toBe("Emailed"); expect(m.dateEmailed).toBe("2026-12-07");
    expect(leadStation({ ...sh(s), stage: "Replied" })).toBe("Call (Joshua)");
    expect(leadStation({ ...sh(s), stage: "Quote Sent" })).toBe("Quote");
    expect(leadStation({ ...sh(s), stage: "Load Booked" })).toBe("Won");
    expect(moveLead(sh(s), "Call (Joshua)").stage).toBe("Emailed"); // not a reply until one is logged
    expect(moveLead({ ...sh(s), reply: "yes" }, "Call (Joshua)").stage).toBe("Replied");
  });
  it("moving back works", () => {
    const q = moveLead(sh(state()), "Quote");
    expect(leadStation(moveLead(q, "Researched"))).toBe("Researched");
  });
  it("load station follows status and prebook; moveLoad keeps status in step", () => {
    const l = newLoad([], { shipperName: "A", prebook: "Carrier sourced" });
    expect(loadStation(l)).toBe("Carrier sourced");
    expect(loadStation({ ...l, prebook: null })).toBe("Booked");
    expect(loadStation({ ...l, prebook: null, status: "Picked up" })).toBe("In transit");
    expect(loadStation({ ...l, prebook: null, status: "POD received" })).toBe("Delivered");
    const v = moveLoad(l, "Carrier vetted"); expect(v.prebook).toBe("Carrier vetted");
    const b = moveLoad(v, "Booked"); expect(b.prebook).toBeNull(); expect(b.status).toBe("Booked");
    expect(moveLoad(b, "In transit").status).toBe("In transit");
    expect(moveLoad(b, "Paid").status).toBe("Paid");
  });
  it("timestamps stations once per change and is stable otherwise", () => {
    const s = state();
    expect(sh(s).stationLog).toHaveLength(1);
    expect(normalizeState(s, plus(T0, H))).toBe(s);
    const moved = normalizeState({ ...s, shippers: s.shippers.map((x, i) => (i === 0 ? moveLead(x, "Researched") : x)) }, plus(T0, 2 * H));
    expect(sh(moved).stationLog!.map((e) => e.station)).toEqual(["Prospect", "Researched"]);
  });
  it("tracks time per station and finds the slowest, never ranking the Prospect bench", () => {
    let s = state();
    s = normalizeState({ ...s, shippers: s.shippers.map((x, i) => (i === 0 ? moveLead(x, "Researched") : x)) }, plus(T0, 1 * H));
    s = normalizeState({ ...s, shippers: s.shippers.map((x, i) => (i === 0 ? moveLead(x, "Emailed") : x)) }, plus(T0, 6 * H));
    const st = stationStats(s, plus(T0, 7 * H));
    expect(st.Researched!.avgMs).toBeCloseTo(5 * H, -3);
    const slow = slowestStation(s, plus(T0, 7 * H));
    expect(slow?.station).toBe("Researched");
    expect(fmtDuration(90 * 60000)).toBe("1.5h"); expect(fmtDuration(30 * 60000)).toBe("30m"); expect(fmtDuration(3 * D)).toBe("3.0d");
    expect(slowestStation(state(), plus(T0, 30 * D))).toBeNull(); // only Prospect time exists
  });
  it("checklists track progress", () => {
    const s = sh(state());
    expect(checklistProgress(s, "Researched")).toEqual({ done: 0, total: 3 });
    const t = toggleCheck(toggleCheck(s, "Researched", 0), "Researched", 2);
    expect(checklistProgress(t, "Researched").done).toBe(2);
    expect(checklistProgress(toggleCheck(t, "Researched", 0), "Researched").done).toBe(1);
  });
  it("old stored data without new fields still works", () => {
    const old = JSON.parse(JSON.stringify({ ...emptyState(), calls: undefined, trucks: undefined, dispatches: undefined, shippers: seededState().shippers.map(({ station, stationLog, ...r }) => r) }));
    const p = parseBackup(JSON.stringify(old));
    expect(p.calls).toEqual([]); expect(p.trucks).toEqual([]);
    expect(normalizeState(p, T0).shippers[0].stationLog).toHaveLength(1);
    expect(importMissingSeed(p).addedShippers).toBe(0);
  });
});

describe("follow-up cadence", () => {
  const researched = (s: AppState) => ({ ...s, shippers: s.shippers.map((x, i) => (i === 0 ? moveLead(x, "Researched") : x)) });
  it("intro is due for Researched leads only", () => {
    const s = researched(state());
    const due = touchesDue(s.shippers, "2026-12-07");
    expect(due).toHaveLength(1); expect(due[0]).toMatchObject({ day: 0, templateId: "intro" });
  });
  it("schedules day 3, 7, 14 from the day the intro went out and stops when done", () => {
    let x = markTouchSent(researched(state()).shippers[0], 0, "intro", new Date(2026, 11, 7, 10));
    expect(leadStation(x)).toBe("Emailed"); expect(x.dateEmailed).toBe("2026-12-07");
    const due = (d: string) => touchesDue([x], d).map((t) => t.day);
    expect(due("2026-12-09")).toEqual([]);
    expect(due("2026-12-10")).toEqual([3]);
    expect(upcomingTouches([x], "2026-12-07", 7).map((u) => u.day)).toEqual([3]);
    x = markTouchSent(x, 3, "followup", new Date(2026, 11, 10, 10));
    expect(leadStation(x)).toBe("Follow-up");
    expect(due("2026-12-10")).toEqual([]);
    expect(due("2026-12-14")).toEqual([7]);
    expect(touchesDue([x], "2026-12-14")[0].templateId).toBe("value");
    x = markTouchSent(x, 7, "value", new Date(2026, 11, 14, 10));
    expect(due("2026-12-21")).toEqual([14]);
    x = markTouchSent(x, 14, "breakup", new Date(2026, 11, 21, 10));
    expect(due("2027-02-01")).toEqual([]);
  });
  it("reports overdue days and respects snooze, replies and do-not-contact", () => {
    const x = markTouchSent(researched(state()).shippers[0], 0, "intro", new Date(2026, 11, 7, 10));
    expect(touchesDue([x], "2026-12-12")[0].overdueDays).toBe(2);
    expect(touchesDue([snoozeLead(x, 3, "2026-12-12")], "2026-12-12")).toHaveLength(0);
    expect(touchesDue([snoozeLead(x, 3, "2026-12-12")], "2026-12-15")).toHaveLength(1);
    expect(touchesDue([{ ...x, reply: "interested" }], "2026-12-12")).toHaveLength(0);
    expect(touchesDue([{ ...x, doNotContact: true }], "2026-12-12")).toHaveLength(0);
  });
  it("older emailed leads count their intro as sent", () => {
    const x = { ...sh(state()), stage: "Emailed" as const, dateEmailed: "2026-12-01" };
    expect(touchesDue([x], "2026-12-07").map((t) => t.day)).toEqual([3]);
  });
  it("outreach emails fill in lead details with no leftover placeholders", () => {
    expect(OUTREACH).toHaveLength(4);
    const lead = { ...sh(state()), contactName: "Dana" };
    for (const t of OUTREACH) {
      const m = fillOutreach(t, lead);
      expect(m.text).not.toMatch(/\{\{/); expect(m.body).toContain("Dana"); expect(m.body).toContain("joshuachacon22@gmail.com"); expect(m.text).not.toMatch(/mailto:/);
    }
    expect(fillOutreach(OUTREACH[0], sh(state())).body).toContain("Hi there,");
  });
});

describe("call blocks", () => {
  const ready = () => {
    let s = state();
    s = { ...s, shippers: s.shippers.map((x, i) => (i === 0 ? { ...moveLead(x, "Quote"), rateQuoted: "1800" } : i === 1 ? moveLead({ ...x, reply: "call me" }, "Call (Joshua)") : i === 2 ? { ...moveLead(x, "Follow-up"), touchLog: [{ day: 0, templateId: "intro", at: T0.toISOString() }, { day: 3, templateId: "followup", at: T0.toISOString() }] } : x)) };
    s = { ...s, loads: [newLoad([], { shipperName: "Acme", carrierName: "Big Rig LLC", prebook: "Carrier vetted" })] };
    return normalizeState(s, T0);
  };
  it("orders by priority and fits two ~90 minute blocks", () => {
    const { blocks, overflow } = buildCallBlocks(ready(), T0);
    expect(blocks).toHaveLength(2);
    const all = blocks.flatMap((b) => b.items);
    expect(all.map((i) => i.kind)).toEqual(["quote_close", "carrier_booking", "shipper_intro", "followup"]);
    expect(blocks[0].used).toBeLessThanOrEqual(45); expect(blocks[1].used).toBeLessThanOrEqual(45);
    expect(overflow).toBe(0);
    expect(blocks[0].used + blocks[1].used).toBe(all.reduce((a, i) => a + i.minutes, 0));
  });
  it("overflows leftovers instead of overloading a block", () => {
    let s = state();
    s = { ...s, shippers: s.shippers.map((x, i) => (i < 12 ? moveLead({ ...x, reply: "hi" }, "Call (Joshua)") : x)) };
    const { blocks, overflow } = buildCallBlocks(normalizeState(s, T0), T0);
    expect(blocks.every((b) => b.used <= 45)).toBe(true);
    expect(overflow).toBeGreaterThan(0);
    expect(blocks.flatMap((b) => b.items).length + overflow).toBe(12);
  });
  it("skips do-not-contact and snoozed leads, and anyone already called today", () => {
    let s = ready();
    s = withShipper(s, 0, { doNotContact: true }); s = withShipper(s, 1, { snoozeUntil: "2026-12-09" });
    const kinds = buildCallBlocks(s, T0).blocks.flatMap((b) => b.items.map((i) => i.kind));
    expect(kinds).not.toContain("quote_close"); expect(kinds).not.toContain("shipper_intro");
    const s2 = ready(); const item = buildCallBlocks(s2, T0).blocks[0].items[0];
    const after = applyCallOutcome(s2, item, "No answer", T0);
    expect(buildCallBlocks(after, plus(T0, H)).blocks.flatMap((b) => b.items).find((i) => i.key === item.key)).toBeUndefined();
  });
  it("one-tap outcomes drive the pipeline", () => {
    const s = ready(); const items = buildCallBlocks(s, T0).blocks.flatMap((b) => b.items);
    const quote = items.find((i) => i.kind === "quote_close")!, intro = items.find((i) => i.kind === "shipper_intro")!, book = items.find((i) => i.kind === "carrier_booking")!;
    const bk = applyCallOutcome(s, quote, "Booked", T0);
    expect(bk.loads).toHaveLength(2); expect(bk.loads[0]).toMatchObject({ shipperName: sh(s).company, prebook: "Carrier sourced", shipperRate: "1800" });
    expect(leadStation(bk.shippers[0])).toBe("Won"); expect(bk.calls[0]).toMatchObject({ outcome: "Booked", kind: "quote_close" });
    expect(applyCallOutcome(s, intro, "Not interested", T0).shippers[1].doNotContact).toBe(true);
    expect(applyCallOutcome(s, intro, "Not now", T0).shippers[1].snoozeUntil).toBe("2026-12-21");
    expect(applyCallOutcome(s, intro, "Voicemail", T0).shippers[1].snoozeUntil).toBe("2026-12-09");
    expect(leadStation(applyCallOutcome(s, intro, "Quote requested", T0).shippers[1])).toBe("Quote");
    const booked = applyCallOutcome(s, book, "Booked", T0);
    expect(loadStation(booked.loads.find((l) => l.id === book.loadId)!)).toBe("Booked");
    expect(CONNECTED).toContain("Booked");
  });
  it("scripts are short, per call type, and fill the lead name", () => {
    for (const k of ["shipper_intro", "followup", "quote_close", "carrier_booking"] as const) {
      const sc = callScript(k, { name: "Acme Steel", contact: "Dana", ships: "Coil steel; blanks", rate: "1800", lane: "Taylor to Chicago" });
      expect(sc.opener).toContain("Dana"); expect(sc.lines.length).toBeLessThanOrEqual(3); expect(sc.ask).toContain("?"); expect(sc.voicemail.length).toBeGreaterThan(20);
      expect(KIND_MINUTES[k]).toBeGreaterThan(0);
    }
    expect(callScript("quote_close", { name: "Acme", rate: "1800", lane: "A to B" }).opener).toContain("$1800");
  });
  it("finds phone numbers in notes", () => { expect(shipperPhone({ ...sh(state()), notes: "Phone on site: 734-896-4200" })).toBe("734-896-4200"); expect(shipperPhone({ ...sh(state()), phone: "313-555-0100" })).toBe("313-555-0100"); });
  it("learns best call hours only from enough calls", () => {
    const mk = (h: number, o: "Connected" | "No answer") => ({ id: Math.random().toString(), at: new Date(2026, 11, 3, h, 15).toISOString(), kind: "followup" as const, shipperId: null, loadId: null, name: "x", outcome: o, minutes: 5 });
    const calls = [mk(10, "Connected"), mk(10, "Connected"), mk(10, "No answer"), mk(17, "No answer"), mk(17, "No answer"), mk(17, "Connected"), mk(6, "Connected")];
    const best = bestCallHours(calls);
    expect(best.map((b) => b.hour)).toEqual([10, 17]); expect(best[0].rate).toBeCloseTo(2 / 3);
    const next = buildCallBlocks({ ...emptyState(), calls }, T0).blocks.map((b) => b.start);
    expect(next).toEqual(["10:00 AM", "5:00 PM"]);
  });
});

describe("carrier vetting", () => {
  const l = (p: Partial<Load> = {}) => newLoad([], { shipperName: "A", carrierMc: "MC-123456", ...p });
  it("builds the SAFER link from DOT first, then MC, else the search page", () => {
    expect(saferUrl("MC-123456", "")).toContain("query_param=MC_MX&query_string=123456");
    expect(saferUrl("MC-123456", "US DOT 987654")).toContain("query_param=USDOT&query_string=987654");
    expect(saferUrl("", "")).toBe("https://safer.fmcsa.dot.gov/CompanySnapshot.aspx");
    expect(saferUrl("123", "")).toMatch(/^https:\/\/safer\.fmcsa\.dot\.gov\//);
  });
  it("is clear only with every check done, an MC or DOT and no flags", () => {
    const all = Object.fromEntries(["authority", "match", "insurance", "safety", "paperwork", "callback", "driver"].map((k) => [k, true]));
    expect(vetVerdict(l()).status).toBe("vetting");
    expect(vetVerdict(l({ vet: { checks: all, flags: {} } })).status).toBe("clear");
    expect(vetVerdict(l({ carrierMc: "", vet: { checks: all, flags: {} } })).status).toBe("vetting");
  });
  it("any red flag holds the load, even if all checks are done", () => {
    const all = Object.fromEntries(["authority", "match", "insurance", "safety", "paperwork", "callback", "driver"].map((k) => [k, true]));
    const v = vetVerdict(l({ vet: { checks: all, flags: { double_brokering: true, mismatch: true } } }));
    expect(v.status).toBe("hold"); expect(v.flags).toHaveLength(2);
  });
  it("flags new authority from the start date", () => {
    expect(vetVerdict(l({ authorityStart: "2026-10-01" }), "2026-12-07")).toMatchObject({ status: "hold", flags: ["New authority (67 days old)"] });
    expect(vetVerdict(l({ authorityStart: "2020-01-01" }), "2026-12-07").status).toBe("vetting");
  });
});

describe("dispatch mode", () => {
  const base = { fuelPrice: 4, mpg: 6, targetPerMile: 2.5, feePct: 8 };
  it("computes $/mile, fuel, fee and the rate needed", () => {
    const e = evaluateRun({ ...base, rate: 2000, loadedMiles: 700, deadheadMiles: 100 });
    expect(e.totalMiles).toBe(800); expect(e.perTotalMile).toBeCloseTo(2.5); expect(e.perLoadedMile).toBeCloseTo(2.857, 2);
    expect(e.fuel).toBeCloseTo((800 / 6) * 4); expect(e.netAfterFuel).toBeCloseTo(2000 - (800 / 6) * 4); expect(e.fee).toBeCloseTo(160); expect(e.rateNeeded).toBe(2000);
    expect(e.verdict).toBe("take");
  });
  it("says take, counter or pass against the target", () => {
    expect(evaluateRun({ ...base, rate: 1900, loadedMiles: 700, deadheadMiles: 100 }).verdict).toBe("counter");
    expect(evaluateRun({ ...base, rate: 1200, loadedMiles: 700, deadheadMiles: 100 }).verdict).toBe("pass");
    expect(evaluateRun({ ...base, rate: 1200, loadedMiles: 0, deadheadMiles: 0 }).verdict).toBe("pass");
  });
  it("tracks dispatch fees: booked is pipeline, delivered is earned, paid is collected", () => {
    const t = dispatchTotals([{ rate: "2000", feePct: "8", status: "Booked" }, { rate: "1000", feePct: "10", status: "Delivered" }, { rate: "1500", feePct: "8", status: "Fee paid" }]);
    expect(t).toEqual({ earned: 220, collected: 120, outstanding: 100, pipeline: 160 });
  });
});

describe("smarter layer", () => {
  const touched = (at: Date, id: string, replyAt?: Date): Partial<Shipper> => ({ touchLog: [{ day: 0, templateId: id, at: at.toISOString() }], ...(replyAt ? { reply: "yes", repliedAt: replyAt.toISOString() } : {}) });
  it("learns reply rate per template", () => {
    let s = state();
    s = { ...s, shippers: s.shippers.map((x, i) => (i < 4 ? { ...x, ...touched(T0, "intro", i < 2 ? plus(T0, D) : undefined) } : i < 6 ? { ...x, ...touched(T0, "value", i === 4 ? plus(T0, D) : undefined) } : x)) };
    const t = templateStats(s.shippers);
    expect(t.find((x) => x.templateId === "intro")).toMatchObject({ sent: 4, replies: 2, rate: 0.5 });
    expect(t.find((x) => x.templateId === "value")).toMatchObject({ sent: 2, replies: 1 });
  });
  it("logging a reply stamps repliedAt once", () => {
    let s = state(); s = withShipper(s, 0, { reply: "yes please" });
    const n = normalizeState(s, plus(T0, H)); expect(sh(n).repliedAt).toBe(plus(T0, H).toISOString());
    expect(normalizeState(n, plus(T0, 5 * H)).shippers[0].repliedAt).toBe(plus(T0, H).toISOString());
  });
  it("quote to book rate by shipper type and lane", () => {
    let s = state();
    s = { ...s, shippers: s.shippers.map((x, i) => (i < 3 ? { ...x, category: "Steel", lane: "MI-OH", stage: i === 0 ? ("Load Booked" as const) : ("Quote Sent" as const) } : i === 3 ? { ...x, category: "Auto", stage: "Quote Sent" as const } : x)) };
    const c = conversionBy(s.shippers, "category");
    expect(c[0]).toEqual({ key: "Steel", quoted: 3, booked: 1, rate: 1 / 3 });
    expect(conversionBy(s.shippers, "lane")).toEqual([{ key: "MI-OH", quoted: 3, booked: 1, rate: 1 / 3 }]);
  });
  it("median reply day", () => {
    let s = state();
    s = { ...s, shippers: s.shippers.map((x, i) => (i < 3 ? { ...x, dateEmailed: "2026-12-01", repliedAt: new Date(2026, 11, 1 + [2, 3, 9][i], 12).toISOString(), reply: "y" } : x)) };
    expect(medianReplyDay(s.shippers)).toBe(3);
    expect(medianReplyDay(state().shippers)).toBeNull();
  });
  it("next best action puts closing and booking above admin, and always has something", () => {
    expect(nextBestActions(state(), T0)[0].id).toBe("research");
    expect(nextBestActions(emptyState(), T0)[0].id).toBe("start");
    let s = state(); s = { ...s, shippers: s.shippers.map((x, i) => (i === 0 ? moveLead(x, "Quote") : i === 1 ? moveLead(x, "Researched") : x)) };
    const a = nextBestActions(normalizeState(s, T0), T0);
    expect(a[0].id).toBe("close"); expect(a.map((x) => x.id)).toContain("intros"); expect(a.length).toBeLessThanOrEqual(5);
  });
  it("weekly review names the slowest step and one fix", () => {
    let s = state();
    s = normalizeState({ ...s, shippers: s.shippers.map((x, i) => (i === 0 ? moveLead(x, "Quote") : x)) }, plus(T0, 1 * H));
    s = normalizeState({ ...s, shippers: s.shippers.map((x, i) => (i === 0 ? moveLead(x, "Call (Joshua)") : x)) }, plus(T0, 30 * H));
    const r = weeklyReview(s, plus(T0, 31 * H));
    expect(r.slowest?.station).toBe("Quote"); expect(r.headline).toContain("Quote"); expect(r.fix).toMatch(/Quote within an hour/);
    expect(weeklyReview(state(), T0).headline).toBe("No emails went out this week");
  });
  it("weekly review warns when replies per 100 emails are low", () => {
    let s = state();
    s = { ...s, shippers: s.shippers.map((x, i) => (i < 25 ? { ...x, touchLog: [{ day: 0, templateId: "intro", at: T0.toISOString() }] } : x)) };
    expect(weeklyReview(s, plus(T0, D)).fix).toContain("subject line");
  });
  it("dashboard metrics start empty and compute from outcomes", () => {
    const e = dashboardMetrics(state());
    expect(e).toMatchObject({ sends: 0, replies: 0, repliesPer100: null, quotes: 0, bookings: 0, marginPerLoad: null, minutesPerLoad: null, dispatchEarned: 0 });
    let s = state();
    s = { ...s, shippers: s.shippers.map((x, i) => (i < 10 ? { ...x, dateEmailed: "2026-12-01" } : x)).map((x, i) => (i < 2 ? { ...x, reply: "y", stage: "Replied" as const } : i === 2 ? { ...x, stage: "Quote Sent" as const } : x)) };
    s = { ...s, loads: [newLoad([], { shipperName: "A", shipperRate: "1000", carrierPay: "800" }), newLoad([], { shipperName: "B", shipperRate: "1000", carrierPay: "900" })] };
    s = { ...s, calls: [{ id: "1", at: T0.toISOString(), kind: "quote_close", shipperId: null, loadId: null, name: "A", outcome: "Booked", minutes: 10 }, { id: "2", at: T0.toISOString(), kind: "followup", shipperId: null, loadId: null, name: "B", outcome: "No answer", minutes: 5 }] };
    s = { ...s, dispatches: [{ id: "d", truckId: "t", date: "2026-12-07", route: "r", rate: "1000", loadedMiles: "300", deadheadMiles: "0", feePct: "8", status: "Delivered", notes: "" }] };
    const m = dashboardMetrics(s);
    expect(m.sends).toBe(10); expect(m.repliesPer100).toBeCloseTo(30); expect(m.quotes).toBe(1); expect(m.bookings).toBe(2);
    expect(m.marginPerLoad).toBe(150); expect(m.joshuaMinutes).toBe(15); expect(m.minutesPerLoad).toBe(7.5); expect(m.dispatchEarned).toBe(80);
  });
});
