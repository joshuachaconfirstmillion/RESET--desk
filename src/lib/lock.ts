// Screen lock: the passcode never leaves this device. Only a salted PBKDF2 hash is stored.
// This is a privacy screen for a phone/browser, not server-side authentication.
// Locking wipes the in-memory key and the unlocked session. Desk data and the passcode stay put.
// The desk also locks after 15 minutes without activity, and when it is opened again after
// staying in the background for 15 minutes.
const KEY = "reset-desk-lock-v1";
const SESSION = "reset-desk-unlocked";
const HIDDEN_AT = "reset-desk-hidden-at";
const LAST_ACTIVE = "reset-desk-last-active";

export const IDLE_LOCK_MS = 15 * 60 * 1000;
export const MIN_PASSCODE = 6;

const enc = new TextEncoder();
const toHex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => new Uint8Array((h.match(/../g) ?? []).map((x) => parseInt(x, 16)));

let memoryKey: Uint8Array | null = null;

function wipeKey() {
  if (!memoryKey) return;
  memoryKey.fill(0);
  memoryKey = null;
}

function holdKey(bits: ArrayBuffer) {
  wipeKey();
  memoryKey = new Uint8Array(bits);
}

/** True only while this page is holding the key derived from the passcode. */
export function sessionKeyHeld(): boolean {
  return !!memoryKey && memoryKey.some((b) => b !== 0);
}

async function deriveBits(pass: string, salt: Uint8Array): Promise<ArrayBuffer> {
  const base = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "PBKDF2", salt: salt as BufferSource, iterations: 150000, hash: "SHA-256" }, base, 256);
}

export const hasPasscode = () => !!localStorage.getItem(KEY);
export const isUnlocked = () => sessionStorage.getItem(SESSION) === "1";

function stamp(key: string): number {
  const n = Number(sessionStorage.getItem(key) || "");
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function hiddenTooLong(now = Date.now()): boolean {
  const hidden = stamp(HIDDEN_AT);
  return hidden > 0 && now - hidden >= IDLE_LOCK_MS;
}

export function idleTooLong(now = Date.now()): boolean {
  const active = stamp(LAST_ACTIVE);
  return active > 0 && now - active >= IDLE_LOCK_MS;
}

export function touchActivity(now = Date.now()) {
  sessionStorage.setItem(LAST_ACTIVE, String(now));
  sessionStorage.removeItem(HIDDEN_AT);
}

export function markHidden(now = Date.now()) {
  if (!sessionStorage.getItem(HIDDEN_AT)) sessionStorage.setItem(HIDDEN_AT, String(now));
}

export function msUntilIdleLock(now = Date.now()): number {
  const active = stamp(LAST_ACTIVE) || now;
  return Math.max(0, IDLE_LOCK_MS - (now - active));
}

export function lockNow() {
  sessionStorage.removeItem(SESSION);
  sessionStorage.removeItem(HIDDEN_AT);
  sessionStorage.removeItem(LAST_ACTIVE);
  wipeKey();
}

export async function setPasscode(pass: string): Promise<void> {
  if (pass.length < MIN_PASSCODE) throw new Error(`Use at least ${MIN_PASSCODE} characters`);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await deriveBits(pass, salt);
  localStorage.setItem(KEY, JSON.stringify({ salt: toHex(salt.buffer), hash: toHex(bits) }));
  sessionStorage.setItem(SESSION, "1");
  holdKey(bits);
  touchActivity();
}

export async function unlock(pass: string): Promise<boolean> {
  const raw = localStorage.getItem(KEY);
  if (!raw) return false;
  const { salt, hash } = JSON.parse(raw) as { salt: string; hash: string };
  const bits = await deriveBits(pass, fromHex(salt));
  const ok = toHex(bits) === hash;
  if (ok) {
    sessionStorage.setItem(SESSION, "1");
    holdKey(bits);
    touchActivity();
  }
  return ok;
}

export function removePasscode() {
  localStorage.removeItem(KEY);
  lockNow();
}

const ACTIVITY_EVENTS = ["pointerdown", "keydown", "touchstart", "scroll"] as const;

/** Lock when the desk sits idle, or when it comes back after a long time in the background. */
export function watchIdleLock(onLock: () => void): () => void {
  let timer = 0;
  let stopped = false;
  const fire = () => {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(timer);
    onLock();
  };
  const arm = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (stopped || document.visibilityState === "hidden") return;
      if (idleTooLong() || hiddenTooLong()) fire();
      else arm();
    }, msUntilIdleLock());
  };
  const onActivity = () => {
    if (stopped || document.visibilityState === "hidden") return;
    touchActivity();
    arm();
  };
  const onHide = () => {
    if (stopped) return;
    markHidden();
    window.clearTimeout(timer);
  };
  const onShow = () => {
    if (stopped) return;
    if (hiddenTooLong() || idleTooLong()) fire();
    else {
      sessionStorage.removeItem(HIDDEN_AT);
      arm();
    }
  };
  const onVis = () => (document.visibilityState === "hidden" ? onHide() : onShow());
  if (!stamp(LAST_ACTIVE)) touchActivity();
  arm();
  const opts: AddEventListenerOptions = { capture: true, passive: true };
  for (const ev of ACTIVITY_EVENTS) window.addEventListener(ev, onActivity, opts);
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("pagehide", onHide);
  window.addEventListener("pageshow", onShow);
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    for (const ev of ACTIVITY_EVENTS) window.removeEventListener(ev, onActivity, opts);
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("pagehide", onHide);
    window.removeEventListener("pageshow", onShow);
  };
}
