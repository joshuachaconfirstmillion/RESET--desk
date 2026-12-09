import { beforeEach, describe, expect, it, vi } from "vitest";
import { appendNote, applyFields, askDeskAi, clearDeskKey, DESK_AI_URL, DESK_KEY, getDeskKey, loadSnapshot, NO_KEY, proposals, setDeskKey } from "../lib/deskAi";
import { emptyState, newLoad } from "../lib/logic";

const load = () => newLoad([], { id: "l1", shipperName: "Acme", origin: "Taylor, MI", notes: "keep", equipment: "" });

beforeEach(() => { localStorage.clear(); vi.unstubAllGlobals(); });

describe("desk AI key", () => {
  it("stays on this device and out of the desk backup", () => {
    setDeskKey("  desk-test-key  ");
    expect(getDeskKey()).toBe("desk-test-key");
    expect(localStorage.getItem(DESK_KEY)).toBe("desk-test-key");
    expect(JSON.stringify(emptyState())).not.toContain("desk-test-key");
    clearDeskKey();
    expect(getDeskKey()).toBe("");
    expect(localStorage.getItem(DESK_KEY)).toBeNull();
  });
});

describe("askDeskAi", () => {
  it("stops when there is no key, an empty paste, or a paste over 8000 characters", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(askDeskAi("extract", "hello", load(), "")).rejects.toThrow(NO_KEY);
    setDeskKey("desk-test-key");
    await expect(askDeskAi("extract", "   ", load())).rejects.toThrow(/Paste an email/);
    await expect(askDeskAi("check", "a".repeat(8001), load())).rejects.toThrow(/8000/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("posts the task, the paste, and the load, with the key only in the header", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true, fields: { equipment: "Flatbed" }, missing: ["Weight"], draft: "" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await askDeskAi("extract", "Need a flatbed", load(), "desk-test-key");
    expect(result.fields.equipment).toBe("Flatbed");
    expect(result.missing).toEqual(["Weight"]);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(DESK_AI_URL);
    expect(new Headers(init.headers).get("X-Desk-Key")).toBe("desk-test-key");
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ task: "extract", input: "Need a flatbed" });
    expect(body.load.shipper).toBe("Acme");
    expect(JSON.stringify(body)).not.toContain("desk-test-key");
  });

  it("surfaces a refusal and a dead connection", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: false, error: "Key not accepted" }), { status: 401 })));
    await expect(askDeskAi("check", "hello", load(), "desk-test-key")).rejects.toThrow("Key not accepted");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await expect(askDeskAi("check", "hello", load(), "desk-test-key")).rejects.toThrow(/Could not reach Desk AI/);
  });
});

describe("apply fields", () => {
  it("fills empty fields and leaves filled ones unless overwrite is confirmed", () => {
    const incoming = { shipper: "Other Co", equipment: "Flatbed", pickup_city: "Detroit", pickup_state: "MI", contact: "Dana" };
    const kept = applyFields(load(), incoming, false);
    expect(kept.shipperName).toBe("Acme");
    expect(kept.origin).toBe("Taylor, MI");
    expect(kept.equipment).toBe("Flatbed");
    expect(kept.ai?.fields?.contact).toBe("Dana");
    expect(kept.notes).toBe("keep");
    const replaced = applyFields(load(), incoming, true);
    expect(replaced.shipperName).toBe("Other Co");
    expect(replaced.origin).toBe("Detroit, MI");
    expect(proposals(load(), incoming).some((row) => row.field === "shipper" && row.current === "Acme")).toBe(true);
  });

  it("builds an origin only when the load does not have one yet", () => {
    const blank = newLoad([], { origin: "", destination: "" });
    const next = applyFields(blank, { pickup_city: "Detroit", pickup_state: "MI", delivery_city: "Chicago", delivery_state: "IL" }, false);
    expect(next.origin).toBe("Detroit, MI");
    expect(next.destination).toBe("Chicago, IL");
  });

  it("appends a draft once", () => {
    expect(appendNote("", "Rate con draft")).toBe("Rate con draft");
    expect(appendNote("keep", "Rate con draft")).toBe("keep\n\nRate con draft");
    expect(appendNote("keep\n\nRate con draft", "Rate con draft")).toBe("keep\n\nRate con draft");
  });

  it("sends saved extra fields back with the load", () => {
    const next = applyFields(load(), { phone: "313-555-0100" }, false);
    expect(loadSnapshot(next).phone).toBe("313-555-0100");
  });
});
