import { useCallback, useSyncExternalStore } from "react";
import { migrate, seededState } from "./logic";
import { clearAllFiles } from "./files";
import { normalizeState } from "./speedee";
import type { AppState } from "./types";

const KEY = "reset-desk-data-v1";
let state: AppState | null = null;
const listeners = new Set<() => void>();

function load(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (d && d.version === 1) return normalizeState(migrate(d));
    }
  } catch { /* fall through to seed */ }
  // First open on this device: seed once. Never re-seeds over existing data.
  const s = normalizeState(seededState());
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
  return s;
}

export function getState(): AppState { return (state ??= load()); }

export function setState(f: (s: AppState) => AppState): void {
  state = normalizeState(f(getState()));
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { alert("Could not save: browser storage is full or blocked. Use Backup > Export now."); }
  listeners.forEach((l) => l());
}
export function replaceState(s: AppState) { setState(() => s); }
export function resetAll() {
  localStorage.removeItem(KEY);
  state = null;
  void clearAllFiles().catch(() => {});
  listeners.forEach((l) => l());
}

/** Drop the in-memory copy of the desk. localStorage is left as-is so a later unlock can read it. */
export function releaseCachedState(): void {
  state = null;
}

export function hasCachedState(): boolean {
  return state !== null;
}

export function useAppState(): [AppState, (f: (s: AppState) => AppState) => void] {
  const s = useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, getState);
  const set = useCallback((f: (s: AppState) => AppState) => setState(f), []);
  return [s, set];
}

export function requestPersistence() {
  try { void navigator.storage?.persist?.(); } catch { /* ignore */ }
}
