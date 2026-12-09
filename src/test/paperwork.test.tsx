import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DeskKeySettings, PaperworkPanel } from "../components/Paperwork";
import { Loads, LoadDrawer } from "../components/Loads";
import { clearDeskKey, DESK_KEY, setDeskKey } from "../lib/deskAi";
import { emptyState, newLoad } from "../lib/logic";
import type { AppState } from "../lib/types";
import { useState } from "react";

beforeEach(() => {
  localStorage.clear();
  clearDeskKey();
  vi.unstubAllGlobals();
  vi.spyOn(window, "confirm").mockReturnValue(false);
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
});

function ok(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

function Desk({ initial }: { initial: AppState }) {
  const [s, setS] = useState(initial);
  return <Loads s={s} set={(f) => setS((cur) => f(cur))} onOpen={() => {}} onTemplates={() => {}} />;
}

const sample = () => newLoad([], { id: "l1", loadRef: "L-0001", shipperName: "Acme", origin: "Taylor, MI", notes: "keep" });

describe("Desk AI settings", () => {
  it("saves and clears the key on this device", () => {
    render(<DeskKeySettings />);
    fireEvent.change(screen.getByLabelText("Desk AI key"), { target: { value: "desk-test-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Save key" }));
    expect(localStorage.getItem(DESK_KEY)).toBe("desk-test-key");
    expect(screen.getByText("Saved on this device only.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(localStorage.getItem(DESK_KEY)).toBeNull();
    expect(screen.getByLabelText("Desk AI key")).toHaveProperty("value", "");
  });
});

describe("AI paperwork panel", () => {
  it("asks for a key instead of calling the API", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<Desk initial={{ ...emptyState(), loads: [sample()] }} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Load for paperwork" }), { target: { value: "l1" } });
    fireEvent.change(screen.getByLabelText("RFQ or email"), { target: { value: "Need a truck tomorrow" } });
    fireEvent.click(screen.getByRole("button", { name: "Fill details" }));
    expect(await screen.findByText("Add your Desk AI key in Settings")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows a review and fills only empty fields until overwrite is confirmed", async () => {
    setDeskKey("desk-test-key");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(ok({
        ok: true,
        fields: { shipper: "Other Co", equipment: "Flatbed", pickup_city: "Detroit", pickup_state: "MI" },
        missing: ["Weight"],
        draft: "",
      }))
      .mockResolvedValueOnce(ok({ ok: true, fields: { shipper: "Other Co" }, missing: ["Weight"], draft: "" }));
    vi.stubGlobal("fetch", fetchMock);
    let latest = emptyState();
    function Harness() {
      const [s, setS] = useState<AppState>({ ...emptyState(), loads: [sample()] });
      latest = s;
      return <Loads s={s} set={(f) => setS((cur) => f(cur))} onOpen={() => {}} onTemplates={() => {}} />;
    }
    render(<Harness />);
    fireEvent.change(screen.getByRole("combobox", { name: "Load for paperwork" }), { target: { value: "l1" } });
    fireEvent.change(screen.getByLabelText("RFQ or email"), { target: { value: "Flatbed from Detroit" } });
    fireEvent.click(screen.getByRole("button", { name: "Fill details" }));
    expect(await screen.findByText(/Now: Acme/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(latest.loads[0].shipperName).toBe("Acme");
    expect(latest.loads[0].origin).toBe("Taylor, MI");
    expect(latest.loads[0].equipment).toBe("Flatbed");
    expect(latest.loads[0].notes).toBe("keep");
    expect(screen.getAllByLabelText("Missing on L-0001")[0].textContent).toContain("Weight");
    vi.mocked(window.confirm).mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Fill details" }));
    await screen.findByText(/Now: Acme/);
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(latest.loads[0].shipperName).toBe("Other Co");
    expect(latest.loads[0].equipment).toBe("Flatbed");
  });

  it("lists what is missing and saves a paperwork draft onto the load", async () => {
    setDeskKey("desk-test-key");
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(ok({ ok: true, fields: {}, missing: ["BOL number", "Weight"], draft: "" }))
      .mockResolvedValueOnce(ok({ ok: true, fields: {}, missing: ["BOL number"], draft: "RATE CON\nAcme to Chicago" })));
    let latest = emptyState();
    function Harness() {
      const [s, setS] = useState<AppState>({ ...emptyState(), loads: [sample()] });
      latest = s;
      return (
        <>
          <Loads s={s} set={(f) => setS((cur) => f(cur))} onOpen={() => {}} onTemplates={() => {}} />
          <LoadDrawer id="l1" s={s} set={(f) => setS((cur) => f(cur))} onClose={() => {}} onTemplates={() => {}} />
        </>
      );
    }
    render(<Harness />);
    expect(screen.getAllByRole("button", { name: "Prepare paperwork" })).toHaveLength(2);
    fireEvent.change(screen.getByRole("combobox", { name: "Load for paperwork" }), { target: { value: "l1" } });
    fireEvent.change(screen.getAllByLabelText("RFQ or email")[0], { target: { value: "Pickup tomorrow, no weight" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Check what's missing" })[0]);
    expect((await screen.findAllByLabelText("Missing on L-0001")).length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText("Missing on L-0001")[0].textContent).toContain("BOL number");
    fireEvent.change(screen.getAllByLabelText("RFQ or email")[0], { target: { value: "Send the rate con" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Prepare paperwork" })[0]);
    expect(await screen.findByText(/Saved to this load's notes and documents/)).toBeTruthy();
    expect(latest.loads[0].notes).toContain("RATE CON");
    expect(latest.loads[0].notes).toContain("keep");
    fireEvent.click(screen.getAllByRole("button", { name: "Copy" })[0]);
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith("RATE CON\nAcme to Chicago"));
  });
});
