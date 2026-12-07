import { useEffect, useRef, useState } from "react";
import { addFile, deleteFile, downloadFile, formatBytes, getFile, listFiles, openFile, storageReport, subscribeFiles, updateFile } from "../lib/files";
import { ATTACHMENT_LABELS, ATTACHMENT_TYPES, type AttachmentMeta, type AttachmentOwner, type AttachmentType } from "../lib/types";

const ACCEPT = "image/*,application/pdf,.pdf,.png,.jpg,.jpeg,.heic,.heif,.webp,.gif,.doc,.docx,.xls,.xlsx,.csv,.txt,.rtf";

export function Attachments({ ownerType, ownerId, onTagged }: {
  ownerType: AttachmentOwner; ownerId: string; onTagged?: (type: AttachmentType) => void;
}) {
  const [rows, setRows] = useState<AttachmentMeta[]>([]);
  const [type, setType] = useState<AttachmentType>("other");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [rename, setRename] = useState<{ id: string; name: string } | null>(null);
  const [used, setUsed] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);

  const refresh = () => {
    void listFiles({ ownerType, ownerId }).then(setRows).catch(() => setErr("Could not read saved files."));
    void storageReport().then((r) => setUsed(`${r.count} file${r.count === 1 ? "" : "s"} · ${formatBytes(r.filesBytes)} on this device`));
  };
  useEffect(() => { refresh(); return subscribeFiles(refresh); }, [ownerType, ownerId]);

  const take = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setErr(""); setBusy(true);
    try {
      for (const file of Array.from(list)) {
        await addFile({ ownerType, ownerId, type, file, name: file.name || "Photo" });
        onTagged?.(type);
      }
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); if (fileRef.current) fileRef.current.value = ""; if (camRef.current) camRef.current.value = ""; }
  };

  const changeType = async (row: AttachmentMeta, next: AttachmentType) => {
    setErr("");
    try {
      await updateFile(row.id, { type: next });
      onTagged?.(next);
    } catch (e) { setErr((e as Error).message); }
  };

  const saveName = async () => {
    if (!rename) return;
    setErr("");
    try { await updateFile(rename.id, { name: rename.name }); setRename(null); }
    catch (e) { setErr((e as Error).message); }
  };

  const remove = async (row: AttachmentMeta) => {
    if (!confirm(`Delete ${row.name}? This removes the file from this device.`)) return;
    setErr("");
    try { await deleteFile(row.id); }
    catch (e) { setErr((e as Error).message); }
  };

  const view = async (id: string) => {
    const rec = await getFile(id);
    if (rec) openFile(rec);
  };
  const save = async (id: string) => {
    const rec = await getFile(id);
    if (rec) downloadFile(rec);
  };

  return (
    <div className="attach">
      <p className="mut small">{ownerType === "load" ? "Add a PDF, a photo, or another file. Tagging it Rate con, BOL, POD, or Invoice checks that box." : "Add a PDF, a photo, or another file from this shipper."}</p>
      <label className="f">File type
        <select aria-label="File type" value={type} onChange={(e) => setType(e.target.value as AttachmentType)}>
          {ATTACHMENT_TYPES.map((t) => <option key={t} value={t}>{ATTACHMENT_LABELS[t]}</option>)}
        </select>
      </label>
      <div className="row" style={{ marginTop: 8 }}>
        <button type="button" className="btn sm" disabled={busy} onClick={() => fileRef.current?.click()}>Add file</button>
        <button type="button" className="btn sm" disabled={busy} onClick={() => camRef.current?.click()}>Take photo</button>
        <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { void take(e.target.files); }} />
        <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void take(e.target.files); }} />
      </div>
      {err && <p className="err">{err}</p>}
      {rows.length === 0 ? <p className="mut small">No files yet.</p> : (
        <ul className="list attach-list">
          {rows.map((row) => (
            <li key={row.id}>
              {rename?.id === row.id ? (
                <div className="row">
                  <input aria-label="File name" value={rename.name} onChange={(e) => setRename({ id: row.id, name: e.target.value })} />
                  <button type="button" className="btn sm pri" onClick={() => { void saveName(); }}>Save</button>
                  <button type="button" className="btn sm" onClick={() => setRename(null)}>Cancel</button>
                </div>
              ) : (
                <>
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <b>{row.name}</b>
                    <span className="mut small">{formatBytes(row.size)}</span>
                  </div>
                  <div className="row">
                    <select aria-label={`Type for ${row.name}`} value={row.type} onChange={(e) => { void changeType(row, e.target.value as AttachmentType); }}>
                      {ATTACHMENT_TYPES.map((t) => <option key={t} value={t}>{ATTACHMENT_LABELS[t]}</option>)}
                    </select>
                    <button type="button" className="btn sm" onClick={() => { void view(row.id); }}>Open</button>
                    <button type="button" className="btn sm" onClick={() => { void save(row.id); }}>Download</button>
                    <button type="button" className="btn sm" onClick={() => setRename({ id: row.id, name: row.name })}>Rename</button>
                    <button type="button" className="btn sm danger" onClick={() => { void remove(row); }}>Delete</button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {used && <p className="mut small" style={{ marginBottom: 0 }}>{used}</p>}
    </div>
  );
}
