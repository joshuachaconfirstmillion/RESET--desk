import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { addFile, clearAllFiles, deleteFile, exportAttachmentBackups, getFile, listFiles, replaceAllFiles, storageErrorMessage, updateFile } from "../lib/files";
import { emptyState, isLargeBackup, LARGE_BACKUP_BYTES, newLoad, readBackup, receiveDoc } from "../lib/logic";

beforeEach(async () => { await clearAllFiles(); });

describe("document storage", () => {
  it("saves, lists, renames, and deletes a file on this device", async () => {
    const meta = await addFile({ ownerType: "load", ownerId: "load-1", type: "bol", file: new Blob(["signed"], { type: "image/jpeg" }), name: "bol.jpg" });
    expect((await listFiles({ ownerType: "load", ownerId: "load-1" })).map((r) => r.name)).toEqual(["bol.jpg"]);
    expect(await listFiles({ ownerType: "shipper", ownerId: "s1" })).toEqual([]);
    await updateFile(meta.id, { name: "dock-bol.jpg" });
    expect((await listFiles())[0].name).toBe("dock-bol.jpg");
    await deleteFile(meta.id);
    expect(await listFiles()).toEqual([]);
  });

  it("round-trips files through a backup and still reads an old backup", async () => {
    await addFile({ ownerType: "shipper", ownerId: "ship-1", type: "other", file: new Blob(["hello pdf"], { type: "application/pdf" }), name: "note.pdf" });
    const exported = await exportAttachmentBackups();
    const json = JSON.stringify({ ...emptyState(), attachments: exported });
    await deleteFile(exported[0].id);
    expect(await listFiles()).toEqual([]);
    const read = readBackup(json);
    expect(read.attachments).toHaveLength(1);
    expect(read.state.version).toBe(1);
    expect("attachments" in read.state).toBe(false);
    await replaceAllFiles(read.attachments ?? []);
    const back = await getFile(exported[0].id);
    expect(back?.name).toBe("note.pdf");
    expect(await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(back!.blob);
    })).toBe("hello pdf");
    const old = readBackup(JSON.stringify(emptyState()));
    expect(old.attachments).toBeNull();
    const junk = readBackup(JSON.stringify({ ...emptyState(), attachments: [{ nope: true }, exported[0]] }));
    expect(junk.attachments).toHaveLength(1);
  });

  it("checks the matching document box and flags a large backup", () => {
    const load = newLoad([]);
    const pod = receiveDoc(load, "pod", "2026-12-07");
    expect(pod.docs.pod.received).toBe(true);
    expect(pod.docs.pod.receivedAt).toBe("2026-12-07");
    expect(receiveDoc(pod, "pod", "2026-12-08").docs.pod.receivedAt).toBe("2026-12-07");
    expect(receiveDoc(load, "other")).toBe(load);
    expect(receiveDoc(load, "rate_con").docs.rate_con.received).toBe(true);
    expect(isLargeBackup(LARGE_BACKUP_BYTES)).toBe(true);
    expect(isLargeBackup(LARGE_BACKUP_BYTES - 1)).toBe(false);
    expect(storageErrorMessage({ name: "QuotaExceededError" })).toMatch(/out of room/);
  });
});
