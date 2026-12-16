import type { PosLayout } from "./posConnectorApi";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "./supportEmail";

interface Props {
  layout: PosLayout;
  money: (amount: number) => string;
  busy: "yes" | "no" | null;
  onYes: () => void;
  onNo: () => void;
}

const DATE_ORDER = {
  dmy: "day first (28.11.2026)",
  mdy: "month first (11/28/2026)",
  ymd: "year first (2026-11-28)",
} as const;

const NUMBER_FORMAT = { eu: "1.234,50", us: "1,234.50" } as const;

function day(iso?: string) {
  if (!iso) return "";
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

// Settings > Integrations > Sales files: SAWIS read a new kind of sales file by itself (the columns were picked once
// by the AI, or copied from a layout another restaurant confirmed). Nothing is loaded until a person says it looks right.
export default function SalesLayoutCheck({ layout, money, busy, onYes, onNo }: Props) {
  const p = layout.preview;
  const waiting = layout.held_files;
  const where = layout.connections.join(", ");

  if (layout.status === "needs_review") {
    return (
      <div className="card sq-card">
        <div className="sq-head">
          <div className="sq-who">
            <span className="sq-logo" aria-hidden="true">▣</span>
            <div>
              <h2 style={{ margin: 0 }}>A new kind of sales file</h2>
              <p className="hint" style={{ margin: "2px 0 0" }}>{where ? `From ${where}.` : "Sent by your POS."}</p>
            </div>
          </div>
          <span className="sq-pill warn">SAWIS is looking at it</span>
        </div>
        <p className="sq-text">
          SAWIS could not read this file by itself, so nothing from it has been loaded. The SAWIS team has been told and
          will set it up. {waiting > 0 && `${waiting === 1 ? "The file is" : `${waiting} files are`} kept safely meanwhile (for up to 14 days).`}
          {" "}Questions? Email <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>.
        </p>
        {layout.note && <p className="lnote">Reason: {layout.note}</p>}
      </div>
    );
  }

  return (
    <div className="card sq-card">
      <div className="sq-head">
        <div className="sq-who">
          <span className="sq-logo" aria-hidden="true">▣</span>
          <div>
            <h2 style={{ margin: 0 }}>Check how SAWIS read your file</h2>
            <p className="hint" style={{ margin: "2px 0 0" }}>
              {where ? `From ${where}. ` : ""}SAWIS read the column headings and a few rows by itself. Nothing is loaded until you say it looks right.
            </p>
          </div>
        </div>
        <span className="sq-pill warn">Waiting for you</span>
      </div>

      <div className="sq-table-wrap">
        <table className="sq-table">
          <thead>
            <tr>
              <th>Column in the file</th>
              <th>First rows look like</th>
              <th>SAWIS read it as</th>
            </tr>
          </thead>
          <tbody>
            {layout.file_columns.map((c, i) => (
              <tr key={`${c.heading}-${i}`}>
                <td data-label="Column in the file"><code>{c.heading}</code></td>
                <td data-label="First rows look like"><code>{c.samples.filter(Boolean).join(", ") || "—"}</code></td>
                <td data-label="SAWIS read it as">{c.role || <span className="hint">Ignored</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="hint" style={{ marginTop: 8 }}>
        Dates are read {layout.date_order ? DATE_ORDER[layout.date_order] : "as written"}; numbers like{" "}
        {layout.number_format ? NUMBER_FORMAT[layout.number_format] : "they are written"}.
      </p>

      {p.lines !== undefined && (
        <div className="sq-notice ok">
          <b>Checks passed:</b> all {p.lines.toLocaleString("en-GB")} lines read cleanly; dates run from {day(p.first_day)} to{" "}
          {day(p.last_day)}; quantities and amounts are numbers.
        </div>
      )}

      {p.last_days && p.last_days.length > 0 && (
        <div className="sq-sec">
          <h3>Does this match your POS report?</h3>
          <ul className="sq-unmatched">
            {p.last_days.map((d) => (
              <li key={d.date}>
                <div className="sq-u-info">
                  <b>{day(d.date)}</b>
                  <span>SAWIS reads {money(Number(d.amount))} for the day ({Number(d.qty)} items)</span>
                </div>
              </li>
            ))}
          </ul>
          <p className="hint">Look at the same day in your POS. If the total is the same, press Yes.</p>
        </div>
      )}

      <div className="sq-btns" style={{ marginTop: 14 }}>
        <button type="button" className="btn-primary" onClick={onYes} disabled={busy !== null}>
          {busy === "yes" ? "Loading…" : "Yes, looks right"}
        </button>
        <button type="button" className="btn-ghost" onClick={onNo} disabled={busy !== null}>
          {busy === "no" ? "Saving…" : "Not right. Ask SAWIS to look"}
        </button>
      </div>
      <p className="lnote" style={{ marginTop: 8 }}>
        {waiting > 0 && `${waiting === 1 ? "1 file is" : `${waiting} files are`} waiting and will load when you press Yes. `}
        Same headings next time: read straight away, no check. Different headings: held, and SAWIS reads the new layout
        and asks you again.
      </p>
    </div>
  );
}
