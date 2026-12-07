import { uid } from "./logic";
import type { AttachmentBackup, AttachmentMeta, AttachmentOwner, AttachmentType } from "./types";

const DB_NAME = "reset-desk-files";
const STORE = "files";

export type FileRecord = AttachmentMeta & { blob: Blob };
type StoredFile = AttachmentMeta & { bytes: ArrayBuffer };

const listeners = new Set<() => void>();
export function subscribeFiles(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emit() { listeners.forEach((fn) => fn()); }

function idb(): IDBFactory | null {
  try { return typeof indexedDB === "undefined" ? null : indexedDB; } catch { return null; }
}

function openDb(): Promise<IDBDatabase> {
  const factory = idb();
  if (!factory) return Promise.reject(new Error("This browser cannot store documents."));
  return new Promise((resolve, reject) => {
    const req = factory.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("owner", ["ownerType", "ownerId"]);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Storage was interrupted."));
  });
}

export function storageErrorMessage(e: unknown): string {
  const name = (e as { name?: string })?.name ?? "";
  if (name === "QuotaExceededError") return "This device is out of room for documents. Delete a file or export a backup, then try a smaller photo.";
  return "Could not save that file. Try again, or use a smaller one.";
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "0 B";
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

const metaOf = (r: AttachmentMeta): AttachmentMeta => ({
  id: r.id, ownerType: r.ownerType, ownerId: r.ownerId, name: r.name, type: r.type, mime: r.mime, size: r.size, addedAt: r.addedAt,
});

function asBytes(value: ArrayBuffer | Uint8Array): Uint8Array {
  return value instanceof Uint8Array ? value : new Uint8Array(value);
}

function toRecord(row: StoredFile): FileRecord {
  const bytes = asBytes(row.bytes);
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return { ...metaOf(row), blob: new Blob([buf], { type: row.mime || "application/octet-stream" }) };
}

function readBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

async function getStored(): Promise<StoredFile[]> {
  const db = await openDb();
  const tx = db.transaction(STORE, "readonly");
  const req = tx.objectStore(STORE).getAll();
  const rows = await new Promise<StoredFile[]>((resolve, reject) => {
    req.onsuccess = () => resolve((req.result as StoredFile[]) ?? []);
    req.onerror = () => reject(req.error);
  });
  await txDone(tx);
  db.close();
  return rows;
}

async function getAll(): Promise<FileRecord[]> {
  return (await getStored()).map(toRecord);
}

export async function listFiles(owner?: { ownerType: AttachmentOwner; ownerId: string }): Promise<AttachmentMeta[]> {
  const rows = await getAll();
  return rows
    .filter((r) => !owner || (r.ownerType === owner.ownerType && r.ownerId === owner.ownerId))
    .map(metaOf)
    .sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}

async function getStoredOne(id: string): Promise<StoredFile | null> {
  const db = await openDb();
  const tx = db.transaction(STORE, "readonly");
  const req = tx.objectStore(STORE).get(id);
  const row = await new Promise<StoredFile | undefined>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result as StoredFile | undefined);
    req.onerror = () => reject(req.error);
  });
  await txDone(tx);
  db.close();
  return row ?? null;
}

export async function getFile(id: string): Promise<FileRecord | null> {
  const row = await getStoredOne(id);
  return row ? toRecord(row) : null;
}

export async function addFile(input: { ownerType: AttachmentOwner; ownerId: string; type: AttachmentType; file: Blob; name: string }): Promise<AttachmentMeta> {
  const bytes = await readBytes(input.file);
  const rec: StoredFile = {
    id: uid(), ownerType: input.ownerType, ownerId: input.ownerId, name: input.name.trim() || "Untitled",
    type: input.type, mime: input.file.type || "application/octet-stream", size: bytes.byteLength,
    addedAt: new Date().toISOString(), bytes: bytes.buffer as ArrayBuffer,
  };
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(rec);
    await txDone(tx);
    db.close();
  } catch (e) {
    throw new Error(storageErrorMessage(e));
  }
  emit();
  return metaOf(rec);
}

export async function updateFile(id: string, patch: Partial<Pick<AttachmentMeta, "name" | "type">>): Promise<void> {
  const cur = await getStoredOne(id);
  if (!cur) return;
  const next: StoredFile = {
    ...cur,
    name: patch.name !== undefined ? (patch.name.trim() || cur.name) : cur.name,
    type: patch.type ?? cur.type,
  };
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).put(next);
  await txDone(tx);
  db.close();
  emit();
}

export async function deleteFile(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).delete(id);
  await txDone(tx);
  db.close();
  emit();
}

export async function deleteFilesFor(ownerType: AttachmentOwner, ownerId: string): Promise<void> {
  const rows = (await getStored()).filter((r) => r.ownerType === ownerType && r.ownerId === ownerId);
  if (rows.length === 0) return;
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  for (const r of rows) tx.objectStore(STORE).delete(r.id);
  await txDone(tx);
  db.close();
  emit();
}

export async function clearAllFiles(): Promise<void> {
  if (!idb()) return;
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).clear();
  await txDone(tx);
  db.close();
  emit();
}

export async function storageReport(): Promise<{ filesBytes: number; count: number; usage: number | null; quota: number | null }> {
  let filesBytes = 0;
  let count = 0;
  try {
    const rows = await listFiles();
    count = rows.length;
    filesBytes = rows.reduce((a, r) => a + (r.size || 0), 0);
  } catch { /* ignore */ }
  let usage: number | null = null;
  let quota: number | null = null;
  try {
    const est = await navigator.storage?.estimate?.();
    if (est) { usage = est.usage ?? null; quota = est.quota ?? null; }
  } catch { /* ignore */ }
  return { filesBytes, count, usage, quota };
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) binary += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(binary);
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return bytesToBase64(await readBytes(blob));
}

export function base64ToBlob(data: string, mime: string): Blob {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime || "application/octet-stream" });
}

export async function exportAttachmentBackups(): Promise<AttachmentBackup[]> {
  const rows = await getStored();
  return rows.map((r) => ({ ...metaOf(r), data: bytesToBase64(asBytes(r.bytes)) }));
}

export async function replaceAllFiles(items: AttachmentBackup[]): Promise<void> {
  const prepared: StoredFile[] = [];
  for (const item of items) {
    const bytes = asBytes(await readBytes(base64ToBlob(item.data, item.mime)));
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    prepared.push({
      id: item.id, ownerType: item.ownerType, ownerId: item.ownerId, name: item.name, type: item.type,
      mime: item.mime, size: copy.byteLength, addedAt: item.addedAt, bytes: copy.buffer,
    });
  }
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  const store = tx.objectStore(STORE);
  store.clear();
  for (const rec of prepared) store.put(rec);
  try {
    await txDone(tx);
  } catch (e) {
    db.close();
    throw new Error(storageErrorMessage(e));
  }
  db.close();
  emit();
}

export function openFile(rec: FileRecord): void {
  const url = URL.createObjectURL(rec.blob);
  const opened = window.open(url, "_blank", "noopener");
  if (!opened) {
    const a = document.createElement("a");
    a.href = url; a.download = rec.name; document.body.appendChild(a); a.click(); a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function downloadFile(rec: FileRecord): void {
  const url = URL.createObjectURL(rec.blob);
  const a = document.createElement("a");
  a.href = url; a.download = rec.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
