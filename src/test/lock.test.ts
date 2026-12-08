import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE_LOCK_MS, hiddenTooLong, idleTooLong, lockNow, markHidden, sessionKeyHeld, setPasscode, touchActivity, unlock, watchIdleLock } from "../lib/lock";

beforeEach(() => { localStorage.clear(); lockNow(); });
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(document, "visibilityState");
  lockNow();
});

describe("lock session", () => {
  it("holds a key only while unlocked, and locking leaves the passcode hash in place", async () => {
    await setPasscode("correct horse");
    const stored = localStorage.getItem("reset-desk-lock-v1");
    expect(stored).toBeTruthy();
    expect(stored).not.toContain("correct horse");
    expect(sessionKeyHeld()).toBe(true);
    lockNow();
    expect(sessionKeyHeld()).toBe(false);
    expect(localStorage.getItem("reset-desk-lock-v1")).toBe(stored);
    expect(await unlock("nope")).toBe(false);
    expect(sessionKeyHeld()).toBe(false);
    expect(await unlock("correct horse")).toBe(true);
    expect(sessionKeyHeld()).toBe(true);
  });

  it("treats 15 minutes as the idle and hidden boundaries", () => {
    touchActivity(5_000);
    expect(idleTooLong(5_000 + IDLE_LOCK_MS - 1)).toBe(false);
    expect(idleTooLong(5_000 + IDLE_LOCK_MS)).toBe(true);
    touchActivity(1_000_000);
    markHidden(1_000_000);
    expect(hiddenTooLong(1_000_000 + IDLE_LOCK_MS - 1)).toBe(false);
    expect(hiddenTooLong(1_000_000 + IDLE_LOCK_MS)).toBe(true);
  });

  it("fires after 15 idle minutes, and activity postpones it", () => {
    vi.useFakeTimers();
    touchActivity();
    const onLock = vi.fn();
    const stop = watchIdleLock(onLock);
    vi.advanceTimersByTime(IDLE_LOCK_MS - 1);
    expect(onLock).not.toHaveBeenCalled();
    window.dispatchEvent(new Event("keydown"));
    vi.advanceTimersByTime(IDLE_LOCK_MS - 1);
    expect(onLock).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onLock).toHaveBeenCalledOnce();
    stop();
  });

  it("does not fire while hidden, then locks on restore after 15 minutes", () => {
    vi.useFakeTimers();
    touchActivity();
    const onLock = vi.fn();
    const stop = watchIdleLock(onLock);
    window.dispatchEvent(new Event("pagehide"));
    vi.advanceTimersByTime(IDLE_LOCK_MS - 1);
    window.dispatchEvent(new Event("pageshow"));
    expect(onLock).not.toHaveBeenCalled();
    window.dispatchEvent(new Event("pagehide"));
    vi.advanceTimersByTime(IDLE_LOCK_MS);
    expect(onLock).not.toHaveBeenCalled();
    window.dispatchEvent(new Event("pageshow"));
    expect(onLock).toHaveBeenCalledOnce();
    stop();
  });
});
