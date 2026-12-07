import type { ReactNode } from "react";

export function Section({ title, children, hi }: { title: string; children: ReactNode; hi?: boolean }) {
  return <section className={`card${hi ? " hi" : ""}`}><h2>{title}</h2>{children}</section>;
}
export function Metric({ label, value }: { label: string; value: ReactNode }) {
  return <div className="metric"><div className="l">{label}</div><div className="v">{value}</div></div>;
}
export function Bars({ rows }: { rows: { label: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="bars">
      {rows.map((r) => (
        <div className="row" key={r.label}><span>{r.label}</span><div className="bar"><i style={{ width: `${(r.value / max) * 100}%` }} /></div><b>{r.value}</b></div>
      ))}
    </div>
  );
}
export function Empty({ children }: { children: ReactNode }) { return <p className="mut" style={{ margin: "8px 0" }}>{children}</p>; }

export function Field({ label, value, onChange, type = "text", placeholder, help, area, options }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; help?: string; area?: boolean; options?: readonly string[];
}) {
  return (
    <label className="f">{label}
      {options ? (
        <select value={value} onChange={(e) => onChange(e.target.value)}>{options.map((o) => <option key={o}>{o}</option>)}</select>
      ) : area ? (
        <textarea value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input type={type} inputMode={type === "number" ? "decimal" : undefined} step={type === "number" ? "any" : undefined} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      )}
      {help && <span className="mut small" style={{ display: "block" }}>{help}</span>}
    </label>
  );
}

export function Drawer({ onClose, title, children }: { onClose: () => void; title: string; children: ReactNode }) {
  return (
    <>
      <div className="drawer-bg" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label={title}>
        <div className="row" style={{ justifyContent: "space-between" }}><h2 style={{ margin: 0 }}>{title}</h2><button className="btn" onClick={onClose}>Close</button></div>
        {children}
      </aside>
    </>
  );
}

export function download(name: string, text: string, mime = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select();
    const ok = document.execCommand("copy"); t.remove(); return ok;
  }
}
