import { useState } from "react";
import { fmtPosAgo, fmtPosWhen, type PosFeed, type PosHealth } from "./posConnectorApi";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "./supportEmail";

const HEALTH: Record<PosHealth, { label: string; cls: string }> = {
  ok: { label: "Working", cls: "good" },
  waiting: { label: "Waiting for the first email", cls: "warn" },
  attention: { label: "Needs attention", cls: "warn" },
  off: { label: "Turned off", cls: "test" },
};

interface Props {
  feed: PosFeed;
  busy: string | null;
  notice: React.ReactNode;
  onActive: (active: boolean) => void;
  onNewAddress: () => void;
  // A turned-off inbox shows only its head and the switch button until "Show details" is pressed.
  collapsed?: boolean;
  onToggle?: () => void;
  // Shown inside the side panel: no card, no heading (the panel has its own), always open.
  inPanel?: boolean;
}

// Settings > Integrations > Email inbox: the POS emails its daily sales report to a private SAWIS address, and SAWIS
// loads the attached file. Only Admins see it (same permission as Square and the Connector).
export default function EmailInboxCard({ feed, busy, notice, onActive, onNewAddress, collapsed = false, onToggle, inPanel = false }: Props) {
  const [copied, setCopied] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const h = HEALTH[feed.health];
  const last = feed.last_file;
  const otherOn = !!feed.other_route?.active;
  const off = !feed.active;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(feed.address);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className={inPanel ? "pc-panel-body" : `card sq-card${feed.active ? " pc-live" : ""}`}>
      {!inPanel && (
      <div className="sq-head">
        <div className="sq-who">
          <span className="sq-logo" aria-hidden="true">✉</span>
          <div>
            <h2 style={{ margin: 0 }}>Email inbox · {feed.location_name ?? "No location"}</h2>
            <p className="hint" style={{ margin: "2px 0 0" }}>Your POS emails its daily sales report here. Nothing to install.</p>
          </div>
        </div>
        <div className="sq-btns">
          <span className={`sq-pill ${h.cls}`}>{h.label}</span>
          {collapsed && (
            <button
              type="button"
              className={otherOn ? "btn-primary small" : "btn-ghost small"}
              disabled={busy === `active-${feed.id}`}
              onClick={() => onActive(true)}
            >
              {otherOn ? "Switch to this route" : "Turn on"}
            </button>
          )}
        </div>
      </div>
      )}

      {notice}

      {off && otherOn && (
        <div className="sq-notice">
          <b>The email inbox is turned off.</b> Emails sent to this address are ignored until you switch to this route.{" "}
          {feed.location_name ?? "This location"} loads its sales from the SAWIS Connector now. The address and file history are kept.
        </div>
      )}
      {off && !otherOn && (
        <div className="sq-notice">
          <b>The email inbox is turned off.</b> Emails sent to this address are ignored until you turn it on.
        </div>
      )}

      {!inPanel && off && onToggle && (
        <button type="button" className="btn-ghost small" style={{ marginTop: 8 }} onClick={onToggle}>
          {collapsed ? "Show details" : "Hide details"}
        </button>
      )}

      {!collapsed && (
        <>
      <div className="sq-sec" style={{ borderTop: 0, marginTop: 8, paddingTop: 0 }}>
        <h3>Your private address ({feed.location_name})</h3>
        <div className="sq-btns" style={off ? { opacity: 0.55 } : undefined}>
          <code className="pc-key" aria-label="Inbox address" style={{ flex: "1 1 auto" }}>{feed.address}</code>
          <button type="button" className="btn-ghost small" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
        </div>
        {feed.health === "waiting" && (
          <p className="sq-text">
            Set your POS to email its daily sales report (a CSV or Excel file) to this address. Nothing is sent until you do.
            Not sure how? Email <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>.
          </p>
        )}
        <dl className="pc-facts">
          {feed.last_sender && (
            <div><dt>Last sent by</dt><dd><code>{feed.last_sender}</code></dd></div>
          )}
          <div><dt>Last received</dt><dd>{feed.last_file_at ? `${fmtPosWhen(feed.last_file_at)} (${fmtPosAgo(feed.last_file_at)})` : "never"}</dd></div>
        </dl>
      </div>

      {feed.health === "attention" && feed.active && (
        <div className="sq-notice bad">
          {last && last.status === "error" ? (
            <><b>The last file could not be read</b> ({fmtPosWhen(last.received_at)}). {last.message} Nothing from it was loaded.</>
          ) : (
            <><b>No report has arrived for a few days.</b> Check that your POS is still set to send it to this address.</>
          )}
        </div>
      )}
      {feed.held_files > 0 && (
        <div className="sq-notice bad">
          {feed.held_files === 1 ? "1 file is" : `${feed.held_files} files are`} waiting for a check of how SAWIS reads it (see above).
          Nothing from {feed.held_files === 1 ? "it" : "them"} is loaded yet.
        </div>
      )}

      <div className="sq-sec">
        <h3>Received</h3>
        {feed.files.length === 0 ? (
          <p className="hint">No emails yet.</p>
        ) : (
          <div className="sq-table-wrap">
            <table className="sq-table">
              <thead>
                <tr><th>Received</th><th>File</th><th>Result</th></tr>
              </thead>
              <tbody>
                {feed.files.map((f) => (
                  <tr key={f.id}>
                    <td data-label="Received">{fmtPosWhen(f.received_at)}</td>
                    <td data-label="File"><code>{f.filename || "email"}</code></td>
                    <td data-label="Result">
                      {f.status === "loaded" && <><span className="sq-pill good">Loaded</span> {f.days_changed} {f.days_changed === 1 ? "day" : "days"} changed</>}
                      {f.status === "unchanged" && <span className="sq-pill good">Nothing new</span>}
                      {f.status === "held" && <><span className="sq-pill warn">Held</span> new column headings: check how SAWIS read it</>}
                      {f.status === "ignored" && <><span className="sq-pill test">Ignored</span> {f.message}</>}
                      {f.status === "error" && <><span className="sq-pill warn">Could not be read</span> {f.message}</>}
                      {f.unmatched_items > 0 && <span className="sq-pill warn" style={{ marginLeft: 6 }}>{f.unmatched_items} to match</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="sq-btns" style={{ marginTop: 14 }}>
        {feed.active ? (
          <button type="button" className="btn-ghost small" disabled={busy === `active-${feed.id}`} onClick={() => onActive(false)}>Turn off</button>
        ) : (
          <button
            type="button"
            className={otherOn ? "btn-primary small" : "btn-ghost small"}
            disabled={busy === `active-${feed.id}`}
            onClick={() => onActive(true)}
          >
            {otherOn ? "Switch to this route" : "Turn on"}
          </button>
        )}
        {confirmNew ? (
          <>
            <span className="sq-confirm">The old address stops working at once. Make a new one?</span>
            <button type="button" className="btn-ghost small danger" disabled={busy === `address-${feed.id}`} onClick={() => { setConfirmNew(false); onNewAddress(); }}>Yes, new address</button>
            <button type="button" className="btn-ghost small" onClick={() => setConfirmNew(false)}>Cancel</button>
          </>
        ) : (
          <button type="button" className="btn-ghost small" disabled={off} onClick={() => setConfirmNew(true)}>New address (the old one stops)</button>
        )}
      </div>
      <p className="lnote" style={{ marginTop: 8 }}>
        <b>Only the figures are kept.</b> After the sales are loaded, SAWIS deletes the email and its attachment. A held file is kept
        for 14 days until you check it, then deleted. Files over 10 MB, and anything but CSV or Excel, are ignored.
      </p>
        </>
      )}
    </div>
  );
}
