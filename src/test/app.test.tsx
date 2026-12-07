import { describe, expect, it, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import App from "../components/App";
import { resetAll } from "../lib/store";
import { hasPasscode, lockNow, setPasscode, unlock } from "../lib/lock";

window.scrollTo = () => {};
beforeEach(() => { location.hash = ""; cleanup(); localStorage.clear(); sessionStorage.clear(); resetAll(); });

describe("lock", () => {
  it("hashes the passcode, rejects wrong ones", async () => {
    await setPasscode("correct horse");
    expect(hasPasscode()).toBe(true);
    expect(localStorage.getItem("reset-desk-lock-v1")).not.toContain("correct horse");
    lockNow();
    expect(await unlock("wrong")).toBe(false);
    expect(await unlock("correct horse")).toBe(true);
  });
  it("rejects short passcodes", async () => { await expect(setPasscode("123")).rejects.toThrow(); });
});

describe("app", () => {
  it("shows the lock screen, then the desk with 32 prospects and 0 loads", async () => {
    render(<App />);
    expect(screen.getByText(/Set a passcode/)).toBeTruthy();
    expect(screen.queryByText("Loads")).toBeNull();
    const [a, b] = screen.getAllByLabelText(/passcode/i);
    fireEvent.change(a, { target: { value: "abcdef" } });
    fireEvent.change(b, { target: { value: "abcdef" } });
    fireEvent.click(screen.getByText("Create passcode"));
    await waitFor(() => expect(screen.getByText("Next best action")).toBeTruthy());
    fireEvent.click(screen.getByText("More", { selector: "button.tab" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Overview" }));
    expect(screen.getByText("Prospect").parentElement?.textContent).toContain("32");
    fireEvent.click(screen.getByText("Loads", { selector: "button.tab" }));
    expect(screen.getByText("Nothing needs attention.")).toBeTruthy();
    expect(screen.getByText(/No loads yet/)).toBeTruthy();
  });
});

describe("speedee tabs", () => {
  it("every tab renders on a fresh desk without crashing and shows empty guidance", async () => {
    render(<App />);
    const [a, b] = screen.getAllByLabelText(/passcode/i);
    fireEvent.change(a, { target: { value: "abcdef" } }); fireEvent.change(b, { target: { value: "abcdef" } });
    fireEvent.click(screen.getByText("Create passcode"));
    await waitFor(() => expect(screen.getByText("Next best action")).toBeTruthy());
    for (const tab of ["Load Line", "Calls", "Loads", "Documents", "Dashboard"]) {
      fireEvent.click(screen.getByText(tab, { selector: "button.tab" }));
    }
    for (const tab of ["Follow-ups", "Dispatch", "Overview", "Pipeline", "Shippers", "Batches", "Contracts", "Analytics"]) {
      fireEvent.click(screen.getByText("More", { selector: "button.tab" }));
      fireEvent.click(screen.getByRole("menuitem", { name: tab }));
    }
    fireEvent.click(screen.getByText("Calls", { selector: "button.tab" }));
    expect(screen.getAllByText(/No one queued for this block/).length).toBe(2);
    fireEvent.click(screen.getByText("Load Line", { selector: "button.tab" }));
    expect(screen.getByText(/Every load, same 13 stations/)).toBeTruthy();
    fireEvent.click(screen.getByText("More", { selector: "button.tab" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Dispatch" }));
    expect(screen.getByText(/Add your first truck profile/)).toBeTruthy();
    fireEvent.click(screen.getByText("Dashboard", { selector: "button.tab" }));
    expect(screen.getByText("Next best action")).toBeTruthy();
    expect(screen.getByText(/No emails went out this week/)).toBeTruthy();
  });
});
