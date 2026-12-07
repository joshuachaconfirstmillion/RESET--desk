import { useState } from "react";
import type { AppState } from "../lib/types";
import { LEAD_STATIONS, LOAD_STATIONS } from "../lib/types";
import { fmtMoney } from "../lib/logic";
import { bestCallHours, conversionBy, dashboardMetrics, fmtHour, medianReplyDay, stationStats, templateStats } from "../lib/speedee";
import { OUTREACH } from "../lib/templates";
import { Bars, Empty, Metric } from "./ui";
import { NextBestActions, WeeklyReviewCard } from "./Insights";

const pct = (n: number) => `${Math.round(n * 100)}%`;

export function Dashboard({ s, onGo }: { s: AppState; onGo: (tab: string) => void }) {
  const m = dashboardMetrics(s);
  const st = stationStats(s);
  const tmpl = templateStats(s.shippers);
  const hours = bestCallHours(s.calls);
  const cats = conversionBy(s.shippers, "category");
  const lanes = conversionBy(s.shippers, "lane");
  const reply = medianReplyDay(s.shippers);
  const stationRows = [...LEAD_STATIONS, ...LOAD_STATIONS].filter((k) => k !== "Prospect" && k !== "Paid" && st[k]).map((k) => ({ label: k, value: Math.round(st[k]!.avgMs / 60000) }));
  const [open, setOpen] = useState(false);
  return (
    <div className="dash">
      <NextBestActions s={s} onGo={onGo} />
      <div className="grid g2">
        <Metric label="Bookings" value={m.bookings} />
        <Metric label="Quotes" value={m.quotes} />
        <Metric label="Replies per 100 emails" value={m.repliesPer100 === null ? "-" : m.repliesPer100.toFixed(1)} />
        <Metric label="Dispatch fees earned" value={fmtMoney(m.dispatchEarned)} />
      </div>
      <WeeklyReviewCard s={s} />
      <details className="fold" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
        <summary>Details</summary>
        <div className="grid g2" style={{ marginTop: 8 }}>
          <Metric label="Joshua minutes per load" value={m.minutesPerLoad === null ? "-" : Math.round(m.minutesPerLoad)} />
          <Metric label="Gross margin per load" value={m.marginPerLoad === null ? "-" : fmtMoney(m.marginPerLoad)} />
        </div>
        <p className="mut small">{m.calls} calls logged · {m.joshuaMinutes} min on the phone · {m.sends} emails out · {fmtMoney(m.dispatchCollected)} of dispatch fees collected</p>
        <h3 className="fold-h">What the desk has learned</h3>
        <b>Email reply rate by template</b>
        {tmpl.length === 0 ? <Empty>Mark follow-ups as sent and log replies. The best email floats to the top.</Empty> : (
          <ul className="list small">{tmpl.map((t) => <li key={t.templateId}>{OUTREACH.find((o) => o.id === t.templateId)?.title ?? t.templateId}: <b>{pct(t.rate)}</b> <span className="mut">({t.replies} of {t.sent})</span></li>)}</ul>
        )}
        <b>Best call hours</b>
        {hours.length === 0 ? <Empty>Needs 3+ calls in the same hour. Keep logging outcomes.</Empty> : (
          <ul className="list small">{hours.slice(0, 3).map((h) => <li key={h.hour}>{fmtHour(h.hour)}: <b>{pct(h.rate)}</b> connected <span className="mut">({h.calls} calls)</span></li>)}</ul>
        )}
        <b>Quote to booking by shipper type</b>
        {cats.length === 0 ? <Empty>Fill in a shipper's category and send a quote to see this.</Empty> : (
          <ul className="list small">{cats.map((c) => <li key={c.key}>{c.key}: <b>{pct(c.rate)}</b> <span className="mut">({c.booked} of {c.quoted})</span></li>)}</ul>
        )}
        <b>Quote to booking by lane</b>
        {lanes.length === 0 ? <Empty>Add a lane on a shipper to start tracking.</Empty> : (
          <ul className="list small">{lanes.map((c) => <li key={c.key}>{c.key}: <b>{pct(c.rate)}</b> <span className="mut">({c.booked} of {c.quoted})</span></li>)}</ul>
        )}
        <b>Reply timing</b>
        <p className="small" style={{ margin: "4px 0 12px" }}>{reply === null ? "Needs 3+ replies." : `Median reply lands on day ${reply} after the intro.`}</p>
        <h3 className="fold-h">Average time at each station (minutes)</h3>
        {stationRows.length === 0 ? <Empty>Move cards along the Load Line. Timestamps fill this in.</Empty> : <Bars rows={stationRows} />}
        {stationRows.length > 0 && <p className="mut small">Slowest bar is where loads wait longest. The weekly review names it.</p>}
      </details>
    </div>
  );
}
