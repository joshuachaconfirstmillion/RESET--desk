import { useEffect, useState } from "react";
import { formatBytes, listFiles, storageReport, subscribeFiles } from "../lib/files";
import { ATTACHMENT_LABELS, ATTACHMENT_TYPES, type AppState, type AttachmentMeta, type AttachmentType } from "../lib/types";

const FILTERS = ["all", ...ATTACHMENT_TYPES] as const;

export function Documents({ s, onOpenLoad, onOpenShipper }: {
  s: AppState; onOpenLoad: (id: string) => void; onOpenShipper: (id: string) => void;
}) {
  const [rows, setRows] = useState<AttachmentMeta[]>([]);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [used, setUsed] = useState("");
  const refresh = () => {
    void listFiles().then(setRows).catch(() => setRows([]));
    void storageReport().then((r) => {
      const quota = r.quota ? ` · device ${formatBytes(r.usage ?? 0)} of ${formatBytes(r.quota)}` : "";
      setUsed(`${r.count} file${r.count === 1 ? "" : "s"} · ${formatBytes(r.filesBytes)}${quota}`);
    });
  };
  useEffect(() => { refresh(); return subscribeFiles(refresh); }, []);
  const shown = filter === "all" ? rows : rows.filter((r) => r.type === filter);
  const ownerLabel = (r: AttachmentMeta) => {
    if (r.ownerType === "load") return s.loads.find((l) => l.id === r.ownerId)?.loadRef ?? "Load removed";
    return s.shippers.find((c) => c.id === r.ownerId)?.company ?? "Shipper removed";
  };
  return (
    <div className="dash">
      <section className="card hi">
        <h2>Documents</h2>
        <p className="mut small" style={{ marginTop: 0 }}>Every file saved on this device, across loads and shippers. Nothing is uploaded anywhere.</p>
        <p className="small" style={{ marginBottom: 0 }}>{used || "Checking storage…"}</p>
      </section>
      <div className="stepper">
        {FILTERS.map((f) => (
          <button key={f} className={`step${filter === f ? " cur" : ""}`} onClick={() => setFilter(f)}>{f === "all" ? "All" : ATTACHMENT_LABELS[f]}</button>
        ))}
      </div>
      {shown.length === 0 ? <p className="mut">No documents yet. Add a file on a load or a shipper.</p> : (
        <ul className="list">
          {shown.map((r) => (
            <li key={r.id}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <b>{r.name}</b>
                <span className="badge">{ATTACHMENT_LABELS[r.type]}</span>
              </div>
              <div className="mut small">{ownerLabel(r)} · {formatBytes(r.size)}{r.addedAt ? ` · ${new Date(r.addedAt).toLocaleDateString()}` : ""}</div>
              <button className="btn sm" style={{ marginTop: 6 }} onClick={() => (r.ownerType === "load" ? onOpenLoad(r.ownerId) : onOpenShipper(r.ownerId))}>Open card</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
