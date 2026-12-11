// Settings > Import > "Your data": who may take the whole catalogue out of SAWIS, and how.
//
// Customers do not download the whole catalogue themselves: any Admin asks the SAWIS team (free, within a stated
// number of working days), and the team follows up. A SAWIS team login can download the filled template for
// set-up, bulk edits and to prepare a requested export; that asks for the password again and is logged. The server
// decides all of this (apps/tenancy/dataexport.py); this screen only shows the answer.
//
// The Excel file itself is still built here in the browser, but only after the server has said yes and written
// its log line (requestExportPermit).

import { useCallback, useEffect, useState } from "react";
import { createExportRequest, fetchDataExport, requestExportPermit } from "./api";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "./supportEmail";
import type { Allergen, CatalogItem, DataExportState, ExportRequestRow, Location, Recipe } from "./api";
import PasswordConfirmModal from "./PasswordConfirmModal";
import { downloadRecipeImportTemplate } from "./recipeImportTemplate";

function fmtWhen(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
function fmtDay(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

// The small window used both for "Ask SAWIS for an export" and "Ask SAWIS to set it up".
export function AskSawisModal({
  accessToken,
  kind,
  promiseDays,
  onDone,
  onClose,
}: {
  accessToken: string;
  kind: "export" | "setup";
  promiseDays: number;
  onDone: () => void;
  onClose: () => void;
}) {
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const isExport = kind === "export";

  async function send() {
    setSending(true);
    setErr(null);
    try {
      await createExportRequest(accessToken, kind, note.trim());
      setSent(true);
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not send the request.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={() => !sending && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h2>{isExport ? "Ask SAWIS for an export" : "Ask SAWIS to set it up"}</h2>
        {sent ? (
          <>
            <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
              Sent. The SAWIS team has been told and will get back to you within {promiseDays} working days. Questions
              in the meantime? Email <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn-primary" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
              {isExport
                ? `We will prepare your full catalogue as an Excel file and send it to you within ${promiseDays} working days, free of charge.`
                : `The SAWIS team can load your first menu, items and prices for you. We will get back to you within ${promiseDays} working days.`}
            </p>
            <div className="field">
              <label>{isExport ? "What do you need it for? (optional)" : "Anything we should know? (optional)"}</label>
              <textarea
                value={note}
                maxLength={1000}
                rows={3}
                onChange={(e) => setNote(e.target.value)}
                placeholder={isExport ? "For example: moving to another system" : "For example: our menu is in a PDF"}
              />
            </div>
            {err && <p className="error">{err}</p>}
            <div className="modal-actions">
              <button type="button" className="btn-ghost" onClick={onClose} disabled={sending}>
                Cancel
              </button>
              <button type="button" className="btn-primary" onClick={send} disabled={sending}>
                {sending ? "Sending…" : "Send request"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function statusTone(r: ExportRequestRow): string {
  return r.status === "sent" ? "good" : r.status === "preparing" ? "warn" : "bad";
}

export default function YourDataPanel({
  accessToken,
  items,
  recipes,
  allergens,
  locations,
}: {
  accessToken: string;
  items: CatalogItem[];
  recipes: Recipe[];
  allergens: Allergen[];
  locations: Location[];
}) {
  const [state, setState] = useState<DataExportState | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [asking, setAsking] = useState<"export" | "setup" | null>(null);
  const [busy, setBusy] = useState(false);
  const [location, setLocation] = useState(locations[0]?.id ?? "");
  const [locationsSeen, setLocationsSeen] = useState(locations);
  if (locations !== locationsSeen) {
    setLocationsSeen(locations);
    if (!location && locations[0]?.id) setLocation(locations[0].id);
  }

  const load = useCallback(() => {
    fetchDataExport(accessToken)
      .then((s) => {
        setState(s);
        setLoadErr(null);
      })
      .catch((e) => setLoadErr(e instanceof Error ? e.message : "Could not load this."));
  }, [accessToken]);

  useEffect(() => {
    load();
  }, [load]);

  async function runExport() {
    setConfirming(false);
    setBusy(true);
    try {
      await downloadRecipeImportTemplate(
        items,
        recipes.filter((r) => !r.archived),
        location,
        allergens,
        "sawis-filled-template.xlsx",
      );
    } finally {
      setBusy(false);
      load();
    }
  }

  if (loadErr) {
    return (
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Your data</h2>
        <p className="error">{loadErr}</p>
      </div>
    );
  }
  if (!state) {
    return (
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Your data</h2>
        <p className="muted">Loading…</p>
      </div>
    );
  }

  const openRequests = state.requests.filter((r) => r.status !== "sent");

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Your data</h2>
      <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
        Your items, recipes, ingredients, amounts, allergens, suppliers and prices belong to your business. To get them
        all at once as an Excel file, ask the SAWIS team: they prepare it within {state.promise_days} working days, free
        of charge, and get in touch to see what you need. Your reports (Reports tab and the Procurement purchases
        report) you can export yourself any time. The SAWIS team can also load your first menu and prices for you.
        You can also write to <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>.
      </p>

      {locations.length > 1 && state.can_team_export && (
        <div className="field" style={{ maxWidth: 280, marginBottom: 12 }}>
          <label>Location (for par levels in the file)</label>
          <select value={location} onChange={(e) => setLocation(e.target.value)}>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        {state.can_team_export && (
          <button type="button" className="btn-primary small" disabled={busy} onClick={() => setConfirming(true)}>
            {busy ? "Preparing…" : "⇩ SAWIS team: filled template"}
          </button>
        )}
        {state.can_request && (
          <button type="button" className="btn-primary small" onClick={() => setAsking("export")} disabled={openRequests.some((r) => r.kind === "export")}>
            Ask SAWIS for an export
          </button>
        )}
        {state.can_request && (
          <button type="button" className="btn-ghost small" onClick={() => setAsking("setup")} disabled={openRequests.some((r) => r.kind === "setup")}>
            Ask SAWIS to set it up
          </button>
        )}
      </div>
      {state.message && (
        <p className="vhint" style={{ marginTop: 8 }}>
          {state.message}
        </p>
      )}

      {state.requests.length > 0 && (
        <>
          <h3 style={{ margin: "18px 0 6px", fontSize: 14 }}>Your requests to SAWIS</h3>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Asked</th>
                  <th>What</th>
                  <th>By</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {state.requests.map((r) => (
                  <tr key={r.id}>
                    <td>{fmtWhen(r.created_at)}</td>
                    <td>{r.kind_label}</td>
                    <td>{r.by}</td>
                    <td>
                      <span className={`tag ${statusTone(r)}`}>{r.status_label}</span>
                      {r.status !== "sent" && <span className="muted"> · by {fmtDay(r.due_on)}</span>}
                      {r.team_note && <div className="vhint">{r.team_note}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {state.log && state.log.length > 0 && (
        <>
          <h3 style={{ margin: "18px 0 6px", fontSize: 14 }}>Export log</h3>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Who</th>
                  <th>What</th>
                  <th>Size</th>
                </tr>
              </thead>
              <tbody>
                {state.log.map((e) => (
                  <tr key={e.id}>
                    <td>{fmtWhen(e.when)}</td>
                    <td>{e.who}</td>
                    <td>{e.kind === "team" ? "Filled template (SAWIS team)" : "Full export"}</td>
                    <td>
                      {e.items} items, {e.recipes} recipes
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {confirming && (
        <PasswordConfirmModal
          accessToken={accessToken}
          title="Confirm your password"
          description="This downloads the full filled-in template for this business. It is written in the export log."
          confirmLabel="Export"
          check={(password) => requestExportPermit(accessToken, password)}
          onConfirmed={() => void runExport()}
          onClose={() => setConfirming(false)}
        />
      )}
      {asking !== null && (
        <AskSawisModal
          accessToken={accessToken}
          kind={asking}
          promiseDays={state.promise_days}
          onDone={load}
          onClose={() => setAsking(null)}
        />
      )}
    </div>
  );
}
