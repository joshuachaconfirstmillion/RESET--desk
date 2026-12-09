import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import App from "../components/App";
import { hasCachedState, resetAll } from "../lib/store";
import { hasPasscode, IDLE_LOCK_MS, lockNow, markHidden, sessionKeyHeld, setPasscode, touchActivity, unlock } from "../lib/lock";

window.scrollTo = () => {};
beforeEach(() => { location.hash = ""; cleanup(); localStorage.clear(); lockNow(); resetAll(); });
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(document, "visibilityState");
});

function setVisibility(state: "hidden" | "visible") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
}

async function openDesk(pass = "abcdef") {
  await setPasscode(pass);
  render(<App />);
  expect(screen.getByRole("button", { name: "Log out" })).toBeTruthy();
  const data = localStorage.getItem("reset-desk-data-v1");
  const passcode = localStorage.getItem("reset-desk-lock-v1");
  expect(data).toBeTruthy();
  expect(passcode).toBeTruthy();
  expect(sessionKeyHeld()).toBe(true);
  expect(hasCachedState()).toBe(true);
  return { data: data!, passcode: passcode! };
}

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
    expect(screen.getByRole("link", { name: "Back to home" }).getAttribute("href")).toBe("https://reset-fleet.pages.dev");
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

describe("log out", () => {
  it("returns to the passcode screen and keeps the desk data and passcode", async () => {
    const { data, passcode } = await openDesk();
    fireEvent.click(screen.getByRole("button", { name: "Log out" }));
    expect(screen.getByText(/Enter your passcode/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to home" }).getAttribute("href")).toBe("https://reset-fleet.pages.dev");
    expect(screen.queryByText("Next best action")).toBeNull();
    expect(screen.getByRole("button", { name: /Forgot passcode/ })).toBeTruthy();
    expect(localStorage.getItem("reset-desk-data-v1")).toBe(data);
    expect(localStorage.getItem("reset-desk-lock-v1")).toBe(passcode);
    expect(sessionKeyHeld()).toBe(false);
    expect(hasCachedState()).toBe(false);
    expect(hasPasscode()).toBe(true);

    fireEvent.change(screen.getByLabelText("Passcode"), { target: { value: "wrong-pass" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    await waitFor(() => expect(screen.getByText("Wrong passcode")).toBeTruthy());
    expect(localStorage.getItem("reset-desk-data-v1")).toBe(data);
    expect(sessionKeyHeld()).toBe(false);

    fireEvent.change(screen.getByLabelText("Passcode"), { target: { value: "abcdef" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    await waitFor(() => expect(screen.getByText("Next best action")).toBeTruthy());
    expect(sessionKeyHeld()).toBe(true);
    expect(localStorage.getItem("reset-desk-data-v1")).toBe(data);
    expect(localStorage.getItem("reset-desk-lock-v1")).toBe(passcode);
  });

  it("locks after 15 minutes without activity and still accepts the same passcode", async () => {
    await setPasscode("abcdef");
    vi.useFakeTimers();
    touchActivity();
    render(<App />);
    const data = localStorage.getItem("reset-desk-data-v1");
    const passcode = localStorage.getItem("reset-desk-lock-v1");
    await act(async () => { vi.advanceTimersByTime(IDLE_LOCK_MS - 1000); });
    expect(screen.getByRole("button", { name: "Log out" })).toBeTruthy();
    fireEvent.pointerDown(window);
    await act(async () => { vi.advanceTimersByTime(IDLE_LOCK_MS - 1000); });
    expect(screen.getByRole("button", { name: "Log out" })).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(screen.getByText(/Enter your passcode/)).toBeTruthy();
    expect(localStorage.getItem("reset-desk-data-v1")).toBe(data);
    expect(localStorage.getItem("reset-desk-lock-v1")).toBe(passcode);
    expect(sessionKeyHeld()).toBe(false);
    expect(hasCachedState()).toBe(false);
    vi.useRealTimers();
    fireEvent.change(screen.getByLabelText("Passcode"), { target: { value: "abcdef" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    await waitFor(() => expect(screen.getByText("Next best action")).toBeTruthy());
  });

  it("locks when the app is shown again after being hidden for 15 minutes", async () => {
    await setPasscode("abcdef");
    vi.useFakeTimers();
    touchActivity();
    render(<App />);
    const data = localStorage.getItem("reset-desk-data-v1");
    const passcode = localStorage.getItem("reset-desk-lock-v1");
    setVisibility("hidden");
    await act(async () => { vi.advanceTimersByTime(IDLE_LOCK_MS - 1000); });
    setVisibility("visible");
    expect(screen.getByRole("button", { name: "Log out" })).toBeTruthy();
    setVisibility("hidden");
    await act(async () => { vi.advanceTimersByTime(IDLE_LOCK_MS); });
    expect(screen.getByRole("button", { name: "Log out" })).toBeTruthy();
    setVisibility("visible");
    expect(screen.getByText(/Enter your passcode/)).toBeTruthy();
    expect(localStorage.getItem("reset-desk-data-v1")).toBe(data);
    expect(localStorage.getItem("reset-desk-lock-v1")).toBe(passcode);
    expect(sessionKeyHeld()).toBe(false);
    expect(hasCachedState()).toBe(false);
  });

  it("locks on the next open when the app was hidden for more than 15 minutes", async () => {
    await setPasscode("abcdef");
    const view = render(<App />);
    const data = localStorage.getItem("reset-desk-data-v1");
    const passcode = localStorage.getItem("reset-desk-lock-v1");
    view.unmount();
    markHidden(Date.now() - IDLE_LOCK_MS - 1);
    render(<App />);
    expect(screen.getByText(/Enter your passcode/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Log out" })).toBeNull();
    expect(localStorage.getItem("reset-desk-data-v1")).toBe(data);
    expect(localStorage.getItem("reset-desk-lock-v1")).toBe(passcode);
    expect(sessionKeyHeld()).toBe(false);
    expect(hasCachedState()).toBe(false);
    expect(screen.getByRole("button", { name: /Forgot passcode/ })).toBeTruthy();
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
