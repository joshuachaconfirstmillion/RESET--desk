// Screen lock: the passcode never leaves this device. Only a salted PBKDF2 hash is stored.
// This is a privacy screen for a phone/browser, not server-side authentication.
const KEY = "reset-desk-lock-v1";
const SESSION = "reset-desk-unlocked";
const enc = new TextEncoder();
const toHex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => new Uint8Array((h.match(/../g) ?? []).map((x) => parseInt(x, 16)));

async function derive(pass: string, salt: Uint8Array): Promise<string> {
  const base = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: salt as BufferSource, iterations: 150000, hash: "SHA-256" }, base, 256);
  return toHex(bits);
}

export const MIN_PASSCODE = 6;
export const hasPasscode = () => !!localStorage.getItem(KEY);
export const isUnlocked = () => sessionStorage.getItem(SESSION) === "1";
export const lockNow = () => sessionStorage.removeItem(SESSION);

export async function setPasscode(pass: string): Promise<void> {
  if (pass.length < MIN_PASSCODE) throw new Error(`Use at least ${MIN_PASSCODE} characters`);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  localStorage.setItem(KEY, JSON.stringify({ salt: toHex(salt.buffer), hash: await derive(pass, salt) }));
  sessionStorage.setItem(SESSION, "1");
}

export async function unlock(pass: string): Promise<boolean> {
  const raw = localStorage.getItem(KEY);
  if (!raw) return false;
  const { salt, hash } = JSON.parse(raw) as { salt: string; hash: string };
  const ok = (await derive(pass, fromHex(salt))) === hash;
  if (ok) sessionStorage.setItem(SESSION, "1");
  return ok;
}
export function removePasscode() { localStorage.removeItem(KEY); sessionStorage.removeItem(SESSION); }
