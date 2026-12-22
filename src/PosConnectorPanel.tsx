import { useCallback, useEffect, useRef, useState } from "react";
import type { Location, Recipe } from "./api";
import { defaultCurrency, formatMoney } from "./api";
import EmailInboxCard from "./EmailInboxCard";
import SalesLayoutCheck from "./SalesLayoutCheck";
import SearchSelect from "./SearchSelect";
import { suggestDishes } from "./squareSuggest";
import {
  NeedsSwitchError,
  NoAccessError,
  confirmPosLayout,
  createPosFeed,
  createPosInbox,
  fetchPosLayouts,
  fetchPosStatus,
  fetchPosUnmatched,
  fmtPosAgo,
  fmtPosWhen,
  mapPosItem,
  newPosInboxAddress,
  newPosKey,
  posSyncNow,
  rejectPosLayout,
  savePosSettings,
  suggestPosUnmatched,
  type PosFeed,
  type PosHealth,
  type PosLayout,
  type PosStatus,
  type PosUnmatched,
} from "./posConnectorApi";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "./supportEmail";

interface Props {
  accessToken: string;
  recipes: Recipe[];
  locations: Location[];
}

const LOAD_ERROR = "Could not load the SAWIS Connector. Check your internet and try again.";

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

const HEALTH: Record<PosHealth, { label: string; cls: string }> = {
  ok: { label: "Working", cls: "good" },
  waiting: { label: "Waiting for the first file", cls: "warn" },
  attention: { label: "Needs attention", cls: "warn" },
  off: { label: "Turned off", cls: "test" },
};

const ROUTE_NAME = { connector: "SAWIS Connector", email: "email inbox" } as const;

function sameTimes(a: string[], b: string[]) {
  return a.length === b.length && a.every((t, i) => t === b[i]);
}

async function load(accessToken: string) {
  const status = await fetchPosStatus(accessToken);
  const unmatched = status.held_items > 0 ? await fetchPosUnmatched(accessToken) : [];
  const layouts = status.layouts_to_check > 0 ? await fetchPosLayouts(accessToken) : [];
  return { status, unmatched, layouts };
}

// Settings > Integrations > SAWIS Connector. Admins only (same permission as Square): for anyone else the
// server says no and this panel draws nothing.
export default function PosConnectorPanel({ accessToken, recipes, locations }: Props) {
  const [status, setStatus] = useState<PosStatus | null>(null);
  const [unmatched, setUnmatched] = useState<PosUnmatched[]>([]);
  const [layouts, setLayouts] = useState<PosLayout[]>([]);
  const [hidden, setHidden] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "bad"; text: string } | null>(null);
  // The key is shown once, straight after it is made; it only lives here, in memory.
  const [revealed, setRevealed] = useState<{ feedId: string; key: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: "newkey" | "off"; feedId: string } | null>(null);
  const [inboxLocation, setInboxLocation] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  const [newLocation, setNewLocation] = useState("");
  const [picks, setPicks] = useState<Record<string, string>>({});
  // Items the person marked "Not a dish" by tapping a suggestion (they still press the button to save it).
  const [notDishMarks, setNotDishMarks] = useState<Record<string, boolean>>({});
  // Turning a route on would turn the other one off: ask first.
  const [switchAsk, setSwitchAsk] = useState<{ feed: PosFeed; other: { id: string; kind: "connector" | "email"; name: string } } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const aiAsked = useRef<Set<string>>(new Set());

  const currency = defaultCurrency(locations);
  const dishes = recipes.filter((r) => r.kind === "dish" && !r.archived);
  const guessesFor = (name: string) => suggestDishes(name, dishes.map((d) => ({ id: d.id, name: d.name })));
  // What will be saved for an item: the person's own pick, else the best suggestion.
  // After SAWIS has read an item (u.ai is set) its answer replaces the spelling guess; before that, the spelling guess is used.
  const aiSure = (u: PosUnmatched) => !!u.ai && u.ai.confidence === "high";
  const chosen = (u: PosUnmatched) => {
    if (picks[u.item_key] !== undefined) return picks[u.item_key];
    if (u.ai) return aiSure(u) && u.ai.recipe ? u.ai.recipe.id : "";
    return u.suggestion?.id ?? guessesFor(u.item_name)[0]?.id ?? "";
  };
  // "Not a dish" is pre-selected when SAWIS is sure, or when the person tapped the suggestion, unless they picked a dish.
  const notDishChosen = (u: PosUnmatched) =>
    picks[u.item_key] === undefined && (notDishMarks[u.item_key] === true || (aiSure(u) && !!u.ai?.not_dish && !u.ai?.recipe));

  const apply = useCallback((r: { status: PosStatus; unmatched: PosUnmatched[]; layouts: PosLayout[] }) => {
    setStatus(r.status);
    setUnmatched(r.unmatched);
    setLayouts(r.layouts);
    setLoadError(null);
  }, []);

  const refresh = useCallback(async () => {
    try {
      apply(await load(accessToken));
    } catch (e) {
      if (e instanceof NoAccessError) setHidden(true);
      else setLoadError(LOAD_ERROR);
    }
  }, [accessToken, apply]);

  useEffect(() => {
    let cancelled = false;
    load(accessToken)
      .then((r) => {
        if (!cancelled) apply(r);
      })
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof NoAccessError) setHidden(true);
        else setLoadError(LOAD_ERROR);
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, apply]);

  // Ask SAWIS (the AI) once about till items it has not read yet. Quiet when it is off or capped: the spelling
  // suggestions carry on.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!status?.ai_suggest.available) return;
    const fresh = unmatched.filter((u) => !u.ai && !aiAsked.current.has(u.item_key));
    if (fresh.length === 0) return;
    fresh.forEach((u) => aiAsked.current.add(u.item_key));
    setAiBusy(true);
    suggestPosUnmatched(accessToken)
      .then(async (r) => {
        if (!r.asked) return;
        const [st, list] = await Promise.all([fetchPosStatus(accessToken), fetchPosUnmatched(accessToken)]);
        if (!mounted.current) return;
        setStatus(st);
        setUnmatched(list);
      })
      .catch(() => {
        /* quiet: spelling suggestions stay */
      })
      .finally(() => {
        if (mounted.current) setAiBusy(false);
      });
  }, [status, unmatched, accessToken]);

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      setNotice({ kind: "bad", text: e instanceof Error ? e.message : "Something went wrong." });
    } finally {
      setBusy(null);
    }
  }

  const reveal = (feedId: string, key: string) => {
    setRevealed({ feedId, key });
    setCopied(false);
    setNotice(null);
  };

  const create = () =>
    run("create", async () => {
      const r = await createPosFeed(accessToken, newLocation || connectorLocs[0]?.id || "");
      reveal(r.feed.id, r.key);
      setNewLocation("");
      if (r.started_off) {
        setNotice({
          kind: "ok",
          text: `Key created. This Connector starts turned off because ${r.feed.location_name ?? "this location"} already loads its sales another way. Press “Switch to this route” when you want to use it.`,
        });
      }
      await refresh();
    });

  const makeNewKey = (feed: PosFeed) =>
    run(`key-${feed.id}`, async () => {
      const r = await newPosKey(accessToken, feed.id);
      setConfirm(null);
      reveal(feed.id, r.key);
      await refresh();
    });

  const saveTimes = (feed: PosFeed) =>
    run(`times-${feed.id}`, async () => {
      const draft = (drafts[feed.id] ?? feed.times).filter(Boolean);
      const saved = await savePosSettings(accessToken, feed.id, { times: draft });
      setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([id]) => id !== feed.id)));
      setNotice({
        kind: "ok",
        text: `Send times saved: ${saved.times.join(", ")}. The restaurant computer picks this up within a few minutes.`,
      });
      await refresh();
    });

  const syncNow = (feed: PosFeed) =>
    run(`sync-${feed.id}`, async () => {
      await posSyncNow(accessToken, feed.id);
      setNotice({
        kind: "ok",
        text: "Asked the Connector to send. It does this at its next check-in, usually within a few minutes.",
      });
      await refresh();
    });

  // Turn a route off or on. Turning one on while the other route is on asks first (the server says 409).
  const setActive = (feed: PosFeed, active: boolean, switchOthers = false) =>
    run(`active-${feed.id}`, async () => {
      const name = feed.kind === "email" ? "inbox" : "connection";
      try {
        const r = await savePosSettings(accessToken, feed.id, switchOthers ? { active, switch: true } : { active });
        setConfirm(null);
        setSwitchAsk(null);
        const loc = feed.location_name ?? "this location";
        setNotice({
          kind: "ok",
          text: !active
            ? feed.kind === "email"
              ? "The inbox is off. Emails sent to it are ignored until you turn it on."
              : "The connection is off. The Connector is refused until you turn it on."
            : switchOthers || (r as PosFeed & { switched_off?: number }).switched_off
              ? `${loc} now loads its sales from the ${ROUTE_NAME[feed.kind]}. Nothing was deleted: you can switch back at any time.`
              : `The ${name} is on again.`,
        });
      } catch (e) {
        if (e instanceof NeedsSwitchError) {
          setSwitchAsk({ feed, other: e.other });
          return;
        }
        throw e;
      }
      await refresh();
    });

  const copyKey = async () => {
    if (!revealed) return;
    try {
      await navigator.clipboard.writeText(revealed.key);
      setCopied(true);
    } catch {
      setNotice({ kind: "bad", text: "Could not copy. Select the key and copy it by hand." });
    }
  };

  const match = (u: PosUnmatched, recipe: string) =>
    run(`map-${u.item_key}`, async () => {
      const r = await mapPosItem(accessToken, u.item_key, { recipe });
      setNotice({
        kind: "ok",
        text: `Matched “${u.item_name}”. ${plural(r.added, "day", "days")} of sales added${
          r.skipped_existing
            ? `; ${plural(r.skipped_existing, "day was", "days were")} left alone because that dish already had sales`
            : ""
        }.`,
      });
      await refresh();
    });

  const ignore = (u: PosUnmatched) =>
    run(`map-${u.item_key}`, async () => {
      await mapPosItem(accessToken, u.item_key, { ignore: true });
      setNotice({ kind: "ok", text: `“${u.item_name}” will be skipped from now on.` });
      await refresh();
    });

  const createInbox = () =>
    run("inbox-create", async () => {
      const r = await createPosInbox(accessToken, inboxLocation || inboxLocs[0]?.id || "");
      setInboxLocation("");
      setNotice({
        kind: "ok",
        text: r.started_off
          ? `Your private address is ready, but the inbox starts turned off because ${r.feed.location_name ?? "this location"} already loads its sales another way. Press “Switch to this route” when you want to use it.`
          : "Your private address is ready. Now set your POS to email its daily sales report to it.",
      });
      await refresh();
    });

  const makeNewAddress = (feed: PosFeed) =>
    run(`address-${feed.id}`, async () => {
      await newPosInboxAddress(accessToken, feed.id);
      setNotice({ kind: "ok", text: "New address made. Change it in your POS: the old address no longer works." });
      await refresh();
    });

  const confirmLayout = (l: PosLayout) =>
    run(`layout-${l.id}-yes`, async () => {
      const r = await confirmPosLayout(accessToken, l.id);
      setNotice({
        kind: "ok",
        text:
          r.released > 0
            ? `Saved. SAWIS will read this kind of file straight away from now on. ${plural(r.released, "waiting file was", "waiting files were")} loaded.`
            : "Saved. SAWIS will read this kind of file straight away from now on.",
      });
      await refresh();
    });

  const rejectLayout = (l: PosLayout) =>
    run(`layout-${l.id}-no`, async () => {
      await rejectPosLayout(accessToken, l.id);
      setNotice({ kind: "ok", text: "Nothing was loaded. The SAWIS team will look at this file and set it up." });
      await refresh();
    });

  // What "Accept the suggestions" saves for an item: the person's own choice, else only what SAWIS is sure about.
  const planFor = (u: PosUnmatched): { recipe: string } | { ignore: true } | null => {
    if (notDishChosen(u)) return { ignore: true };
    const id = chosen(u);
    return id ? { recipe: id } : null;
  };
  const acceptable = unmatched.filter((u) => planFor(u) !== null);

  const acceptAll = () =>
    run("accept-all", async () => {
      let done = 0;
      for (const u of acceptable) {
        const plan = planFor(u);
        if (!plan) continue;
        await mapPosItem(accessToken, u.item_key, plan);
        done += 1;
      }
      setNotice({
        kind: "ok",
        text: done === 0 ? "No suggestions to accept." : `Matched ${plural(done, "item", "items")}. Held sales are added.`,
      });
      await refresh();
    });

  if (hidden) return null;
  if (loadError) {
    return (
      <div className="card sq-card">
        <div className="sq-notice bad">{loadError}</div>
        <button type="button" className="btn-ghost small" onClick={refresh}>Try again</button>
      </div>
    );
  }
  if (!status) return null;

  const connectorFeeds = status.feeds.filter((f) => f.kind !== "email");
  const inboxFeeds = status.feeds.filter((f) => f.kind === "email");
  const noticeEl = notice && <div className={`sq-notice ${notice.kind}`} role="status">{notice.text}</div>;
  const connectorLocs = status.locations.filter((l) => !l.routes.some((r) => r.kind === "connector"));
  const inboxLocs = status.locations.filter((l) => !l.routes.some((r) => r.kind === "email"));
  // A note under a location picker when that location already loads its sales another way.
  const routeNote = (locId: string, wantKind: "connector" | "email") => {
    const other = status.locations.find((l) => l.id === locId)?.routes.find((r) => r.kind !== wantKind);
    if (!other) return null;
    const loc = status.locations.find((l) => l.id === locId)?.name ?? "This restaurant";
    return `${loc} already has the ${ROUTE_NAME[other.kind]}, which is ${other.active ? "on" : "off"}. ${
      other.active ? `The new ${ROUTE_NAME[wantKind]} will start turned off, so nothing is loaded twice. Switch to it whenever you like.` : "Nothing is deleted when you switch between them."
    }`;
  };
  const locLabel = (l: { name: string; routes: { kind: "connector" | "email" }[] }, wantKind: "connector" | "email") => {
    const other = l.routes.find((r) => r.kind !== wantKind);
    return other ? `${l.name} (has the ${ROUTE_NAME[other.kind]})` : l.name;
  };

  const keyBox = (feed: PosFeed) =>
    revealed &&
    revealed.feedId === feed.id && (
      <div className="pc-key-box">
        <div className="sq-notice bad" style={{ margin: 0 }}>
          <b>Copy this key now.</b> SAWIS shows it only once and cannot show it again. If you lose it, create a new key.
        </div>
        <code className="pc-key" aria-label="Connection key">{revealed.key}</code>
        <div className="sq-btns">
          <button type="button" className="btn-primary small" onClick={copyKey}>{copied ? "Copied" : "Copy key"}</button>
          <button type="button" className="btn-ghost small" onClick={() => setRevealed(null)}>I have saved it</button>
        </div>
        <p className="lnote" style={{ margin: 0 }}>
          Paste it into the Connector on the POS computer. This key can only load sales into {feed.location_name}.
          The SAWIS team will send you the Connector program. Questions? Email <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>.
        </p>
      </div>
    );

  const feedCard = (feed: PosFeed) => {
    const h = HEALTH[feed.health];
    const draft = drafts[feed.id] ?? feed.times;
    const dirty = !sameTimes(draft, feed.times);
    const last = feed.last_file;
    return (
      <div className="card sq-card" key={feed.id}>
        <div className="sq-head">
          <div className="sq-who">
            <span className="sq-logo" aria-hidden="true">▣</span>
            <div>
              <h2 style={{ margin: 0 }}>SAWIS Connector · {feed.location_name ?? "No location"}</h2>
              <p className="hint" style={{ margin: "2px 0 0" }}>
                Key {feed.key_prefix}… · Connector last seen {fmtPosAgo(feed.last_seen_at)}
              </p>
            </div>
          </div>
          <div className="sq-btns">
            <span className={`sq-pill ${h.cls}`}>{h.label}</span>
          </div>
        </div>

        {noticeEl}
        {keyBox(feed)}

        {!feed.active && feed.other_route?.active && (
          <div className="sq-notice">
            <b>The Connector is turned off.</b> {feed.location_name ?? "This location"} loads its sales from the {ROUTE_NAME[feed.other_route.kind]} now.
            Its key and file history are kept. Switch back whenever you like.
          </div>
        )}
        {feed.health === "ok" && last && (
          <div className="sq-notice ok">
            Last file {fmtPosWhen(feed.last_file_at)}: {plural(last.lines, "line", "lines")},{" "}
            {last.days_changed === 0 ? "nothing new" : `${plural(last.days_changed, "day", "days")} changed`}
            {last.unmatched_items > 0 && `, ${last.unmatched_items} to match`}.
          </div>
        )}
        {feed.health === "waiting" && feed.active && !revealed && (
          <p className="sq-text">Nothing has arrived yet. When the Connector sends its first file, it shows here.</p>
        )}
        {feed.health === "attention" && (
          <div className="sq-notice bad">
            {last && last.status === "error" ? (
              <>
                <b>The last file could not be read</b> ({fmtPosWhen(last.received_at)}). {last.message} Nothing from it was loaded.
              </>
            ) : (
              <>
                <b>The Connector has gone quiet.</b> Last seen {fmtPosAgo(feed.last_seen_at)}. The POS computer may be off, or the
                Connector may not be running. If you need help, email <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>.
              </>
            )}
          </div>
        )}
        {feed.last_error && <div className="sq-notice bad">{feed.last_error}</div>}
        {feed.held_files > 0 && (
          <div className="sq-notice bad">
            {plural(feed.held_files, "file is", "files are")} waiting for a check of how SAWIS reads it (see below). Nothing from{" "}
            {feed.held_files === 1 ? "it" : "them"} is loaded yet.
          </div>
        )}

        <div className="sq-sec">
          <h3>When it sends</h3>
          <p className="hint">
            Times in {feed.timezone.replace(/_/g, " ")} time. For example 02:00 for the night, 15:00 to catch the lunch sales.
          </p>
          <div className="pc-times">
            {draft.map((t, i) => (
              <span className="pc-time" key={i}>
                <input
                  type="time"
                  value={t}
                  aria-label={`Send time ${i + 1}`}
                  onChange={(e) =>
                    setDrafts((d) => ({ ...d, [feed.id]: draft.map((x, j) => (j === i ? e.target.value : x)) }))
                  }
                />
                {draft.length > 1 && (
                  <button
                    type="button"
                    className="mini"
                    aria-label={`Remove time ${t}`}
                    onClick={() => setDrafts((d) => ({ ...d, [feed.id]: draft.filter((_, j) => j !== i) }))}
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
            {draft.length < 8 && (
              <button
                type="button"
                className="btn-ghost small"
                onClick={() => setDrafts((d) => ({ ...d, [feed.id]: [...draft, "15:00"] }))}
              >
                Add a time
              </button>
            )}
            {dirty && (
              <button
                type="button"
                className="btn-primary small"
                disabled={busy === `times-${feed.id}` || draft.some((t) => !t)}
                onClick={() => saveTimes(feed)}
              >
                {busy === `times-${feed.id}` ? "Saving…" : "Save times"}
              </button>
            )}
          </div>
        </div>

        <div className="sq-btns" style={{ marginTop: 14 }}>
          <button
            type="button"
            className="btn-primary"
            onClick={() => syncNow(feed)}
            disabled={!feed.active || feed.sync_requested || busy === `sync-${feed.id}`}
          >
            {feed.sync_requested ? "Waiting for the Connector…" : busy === `sync-${feed.id}` ? "Asking…" : "Sync now"}
          </button>
          {confirm?.feedId === feed.id && confirm.kind === "newkey" ? (
            <>
              <span className="sq-confirm">The old key stops working at once. Create a new key?</span>
              <button type="button" className="btn-ghost small danger" onClick={() => makeNewKey(feed)} disabled={busy === `key-${feed.id}`}>
                Yes, create
              </button>
              <button type="button" className="btn-ghost small" onClick={() => setConfirm(null)}>Cancel</button>
            </>
          ) : confirm?.feedId === feed.id && confirm.kind === "off" ? (
            <>
              <span className="sq-confirm">No sales will arrive until you turn it on. Sales already loaded stay.</span>
              <button type="button" className="btn-ghost small danger" onClick={() => setActive(feed, false)} disabled={busy === `active-${feed.id}`}>
                Yes, turn off
              </button>
              <button type="button" className="btn-ghost small" onClick={() => setConfirm(null)}>Cancel</button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn-ghost small"
                disabled={!feed.active}
                onClick={() => setConfirm({ kind: "newkey", feedId: feed.id })}
              >
                Create a new key
              </button>
              {feed.active ? (
                <button type="button" className="btn-ghost small" onClick={() => setConfirm({ kind: "off", feedId: feed.id })}>
                  Turn off
                </button>
              ) : (
                <button
                  type="button"
                  className={feed.other_route?.active ? "btn-primary small" : "btn-ghost small"}
                  onClick={() => setActive(feed, true)}
                  disabled={busy === `active-${feed.id}`}
                >
                  {feed.other_route?.active ? "Switch to this route" : "Turn on"}
                </button>
              )}
            </>
          )}
        </div>
        <p className="lnote" style={{ marginTop: 8 }}>
          Sync now asks the Connector to send at its next check-in, usually within a few minutes.
        </p>

        <div className="sq-sec">
          <h3>Files received</h3>
          {feed.files.length === 0 ? (
            <p className="hint">No files yet.</p>
          ) : (
            <div className="sq-table-wrap">
              <table className="sq-table">
                <thead>
                  <tr>
                    <th>Received</th>
                    <th>File</th>
                    <th>Days changed</th>
                    <th>Lines</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {feed.files.map((f) => (
                    <tr key={f.id}>
                      <td data-label="Received">{fmtPosWhen(f.received_at)}</td>
                      <td data-label="File">{f.filename || "sales file"}</td>
                      <td data-label="Days changed">{f.days_changed} of {f.days_in_file}</td>
                      <td data-label="Lines">{f.lines}</td>
                      <td data-label="Result">
                        {f.status === "loaded" && <span className="sq-pill good">Loaded</span>}
                        {f.status === "unchanged" && <span className="sq-pill good">Nothing new</span>}
                        {f.status === "held" && <span className="sq-pill warn">Waiting for a check</span>}
                        {f.status === "error" && <span className="sq-pill warn" title={f.message}>Could not be read</span>}
                        {f.unmatched_items > 0 && <span className="sq-pill warn">{f.unmatched_items} to match</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="lnote">
            The file holds the whole month, so SAWIS only changes the days whose figures changed. Sales you uploaded by
            hand or loaded from Square are never touched.
          </p>
        </div>
      </div>
    );
  };

  const setupCard = (first: boolean) => (
    <div className="card sq-card">
      <div className="sq-head">
        <div className="sq-who">
          <span className="sq-logo" aria-hidden="true">▣</span>
          <div>
            <h2 style={{ margin: 0 }}>SAWIS Connector{first ? "" : " · another location"}</h2>
            <p className="hint" style={{ margin: "2px 0 0" }}>
              For a POS that keeps its sales on its own computer.
            </p>
          </div>
        </div>
        {first && <span className="sq-pill warn">Not set up</span>}
      </div>
      {noticeEl}
      <p className="sq-text">
        A small program at your restaurant sends the sales to SAWIS on the times you choose, so nobody uploads a file.
        Create a key here, then the SAWIS team sends you the Connector program and helps you set it up. Questions?
        Email <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>.
      </p>
      <div className="sq-btns">
        <label className="sq-hour">
          Location{" "}
          <select value={newLocation || connectorLocs[0]?.id || ""} onChange={(e) => setNewLocation(e.target.value)} aria-label="Location for this connection">
            {connectorLocs.map((l) => (
              <option key={l.id} value={l.id}>{locLabel(l, "connector")}</option>
            ))}
          </select>
        </label>
        <button type="button" className="btn-primary" onClick={create} disabled={busy === "create"}>
          {busy === "create" ? "Creating…" : "Create connection key"}
        </button>
      </div>
      {routeNote(newLocation || connectorLocs[0]?.id || "", "connector") && (
        <p className="lnote" style={{ marginTop: 8 }}>{routeNote(newLocation || connectorLocs[0]?.id || "", "connector")}</p>
      )}
    </div>
  );

  return (
    <>
      <div style={{ height: 20 }} />
      {layouts.map((l) => (
        <div key={l.id} style={{ marginBottom: 20 }}>
          <SalesLayoutCheck
            layout={l}
            money={(n) => formatMoney(n, currency)}
            busy={busy === `layout-${l.id}-yes` ? "yes" : busy === `layout-${l.id}-no` ? "no" : null}
            onYes={() => confirmLayout(l)}
            onNo={() => rejectLayout(l)}
          />
        </div>
      ))}
      {connectorFeeds.length === 0 && connectorLocs.length > 0 && setupCard(true)}
      {status.locations.length === 0 && (
        <div className="card sq-card"><p className="hint" style={{ margin: 0 }}>Add a location first, then set up the SAWIS Connector here.</p></div>
      )}
      {connectorFeeds.map((f, i) => (
        <div key={f.id}>
          {i > 0 && <div style={{ height: 20 }} />}
          {feedCard(f)}
        </div>
      ))}
      {connectorFeeds.length > 0 && connectorLocs.length > 0 && (
        <>
          <div style={{ height: 20 }} />
          {setupCard(false)}
        </>
      )}

      {inboxFeeds.map((f) => (
        <div key={f.id} style={{ marginTop: 20 }}>
          <EmailInboxCard
            feed={f}
            busy={busy}
            notice={noticeEl}
            onActive={(active) => setActive(f, active)}
            onNewAddress={() => makeNewAddress(f)}
          />
        </div>
      ))}
      {status.inbox_available && inboxLocs.length > 0 && (
        <div className="card sq-card" style={{ marginTop: 20 }}>
          <div className="sq-head">
            <div className="sq-who">
              <span className="sq-logo" aria-hidden="true">✉</span>
              <div>
                <h2 style={{ margin: 0 }}>Email inbox</h2>
                <p className="hint" style={{ margin: "2px 0 0" }}>
                  Your POS emails its daily sales report to a private SAWIS address. SAWIS reads the attached file and loads the sales.
                </p>
              </div>
            </div>
            {inboxFeeds.length === 0 && <span className="sq-pill warn">Not set up</span>}
          </div>
          <div className="sq-btns">
            <label className="sq-hour">
              Which restaurant is this inbox for?{" "}
              <select value={inboxLocation || inboxLocs[0]?.id || ""} onChange={(e) => setInboxLocation(e.target.value)} aria-label="Location for this inbox">
                {inboxLocs.map((l) => (
                  <option key={l.id} value={l.id}>{locLabel(l, "email")}</option>
                ))}
              </select>
            </label>
            <button type="button" className="btn-primary" onClick={createInbox} disabled={busy === "inbox-create"}>
              {busy === "inbox-create" ? "Creating…" : "Create inbox address"}
            </button>
          </div>
          {routeNote(inboxLocation || inboxLocs[0]?.id || "", "email") && (
            <div className="sq-notice" style={{ marginTop: 8 }}>{routeNote(inboxLocation || inboxLocs[0]?.id || "", "email")}</div>
          )}
          <p className="lnote" style={{ marginTop: 8 }}>
            SAWIS makes a private address just for this restaurant. Nothing is sent to it until you set your POS to use it. You do not
            need to tell SAWIS what the file looks like: it reads it itself and asks you to check it once.
          </p>
        </div>
      )}

      {unmatched.length > 0 && (
        <>
          <div style={{ height: 20 }} />
          <div className="card sq-card">
            <div className="sq-sec" style={{ borderTop: 0, marginTop: 0, paddingTop: 0 }}>
              <h3>
                Items to match
                <span className="sq-count">{unmatched.length}</span>
              </h3>
              <p className="hint">
                These till items do not match a dish yet, so their sales are held and no stock is taken for them. Check each
                one and press Match: SAWIS remembers it and adds the held sales straight away. Things like Pfand are not
                dishes: choose &ldquo;Not a dish&rdquo;. Tip: enter the till ID in the dish&rsquo;s POS ID field and new items
                match by themselves.
              </p>
              {aiBusy && <p className="hint" role="status">SAWIS is reading the item names…</p>}
              <div className="sq-btns" style={{ margin: "8px 0" }}>
                <button type="button" className="btn-primary small" onClick={acceptAll} disabled={acceptable.length === 0 || busy === "accept-all"}>
                  {busy === "accept-all"
                    ? "Matching…"
                    : acceptable.length > 0
                      ? `Accept the ${acceptable.length} ${acceptable.length === 1 ? "suggestion" : "suggestions"}`
                      : "Accept the suggestions"}
                </button>
              </div>
              <ul className="sq-unmatched">
                {unmatched.map((u) => {
                  const pick = chosen(u);
                  const own = picks[u.item_key] !== undefined;
                  const ai = u.ai;
                  const sure = aiSure(u);
                  const notDish = notDishChosen(u);
                  const guesses = ai ? [] : guessesFor(u.item_name);
                  const aiPick = pick && !own && sure && ai?.recipe ? ai : null;
                  return (
                    <li key={u.item_key}>
                      <div className="sq-u-info">
                        <b>{u.item_name}</b>
                        <span>
                          till ID {u.item_key} · {u.qty} sold · {formatMoney(Number(u.amount), currency)} · {plural(u.days, "day", "days")}
                        </span>
                      </div>
                      <div className="sq-u-pick">
                        <SearchSelect
                          value={notDish ? "" : pick}
                          onChange={(v) => {
                            setPicks((p) => ({ ...p, [u.item_key]: v }));
                            setNotDishMarks((m) => ({ ...m, [u.item_key]: false }));
                          }}
                          options={dishes.map((d) => ({ value: d.id, label: d.name }))}
                          placeholder="Choose a dish…"
                          aria-label={`Dish for ${u.item_name}`}
                        />
                        {aiPick && !aiPick.reason && <span className="ai-tag" style={{ marginLeft: 8 }}>SAWIS suggests</span>}
                        {pick && !own && !ai && <span className="sq-pill test" style={{ marginLeft: 8 }}>Suggested</span>}
                      </div>
                      <div className="sq-btns">
                        <button
                          type="button"
                          className={`mini${!notDish && pick ? " ai-on" : ""}`}
                          disabled={notDish || !pick || busy === `map-${u.item_key}`}
                          onClick={() => match(u, pick)}
                        >
                          Match
                        </button>
                        <button
                          type="button"
                          className={`mini${notDish ? " ai-on" : ""}`}
                          disabled={busy === `map-${u.item_key}`}
                          onClick={() => ignore(u)}
                        >
                          Not a dish
                        </button>
                      </div>
                      {ai && sure && (ai.recipe || ai.not_dish) && ai.reason && !own && (
                        <div className="sq-sugg">
                          <span className="ai-tag">{ai.recipe ? "SAWIS suggests" : "SAWIS suggests: not a dish"}</span>
                          <span className="ai-why">{ai.reason}</span>
                        </div>
                      )}
                      {ai && !sure && (ai.recipe || ai.not_dish) && !own && (
                        <div className="sq-sugg">
                          <span className="ai-sugg">
                            <span className="ai-tag">SAWIS is not sure</span>
                            {ai.recipe ? (
                              <button
                                type="button"
                                className={`sq-chip ai-chip ai-unsure${pick === ai.recipe.id ? " on" : ""}`}
                                aria-pressed={pick === ai.recipe.id}
                                title={ai.reason || undefined}
                                onClick={() => setPicks((p) => ({ ...p, [u.item_key]: ai.recipe!.id }))}
                              >
                                {ai.recipe.name}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className={`sq-chip ai-chip ai-unsure${notDish ? " on" : ""}`}
                                aria-pressed={notDish}
                                title={ai.reason || undefined}
                                onClick={() => setNotDishMarks((m) => ({ ...m, [u.item_key]: true }))}
                              >
                                Not a dish
                              </button>
                            )}
                          </span>
                          {ai.reason && <span className="ai-why">{ai.reason}</span>}
                        </div>
                      )}
                      {ai && !ai.recipe && !ai.not_dish && !own && (
                        <div className="sq-sugg"><span>SAWIS found no dish with a similar meaning. Pick one yourself, or choose &ldquo;Not a dish&rdquo;.</span></div>
                      )}
                      {guesses.length > 0 && (
                        <div className="sq-sugg">
                          <span>Did you mean</span>
                          {guesses.map((d) => (
                            <button
                              key={d.id}
                              type="button"
                              className={`sq-chip${pick === d.id ? " on" : ""}`}
                              aria-pressed={pick === d.id}
                              onClick={() => {
                                setPicks((p) => ({ ...p, [u.item_key]: d.id }));
                                setNotDishMarks((m) => ({ ...m, [u.item_key]: false }));
                              }}
                            >
                              {d.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {status.ai_suggest.available && (
                <p className="lnote">
                  What goes to the AI provider: only the till item name and your dish names. No prices, sales figures, people or
                  restaurant details. This month: {status.ai_suggest.used} of {status.ai_suggest.cap} items read.
                  {status.ai_suggest.used >= status.ai_suggest.cap && " The limit is reached, so only spelling suggestions show until next month."}
                </p>
              )}
            </div>
          </div>
        </>
      )}

      {switchAsk && (
        <div className="modal-backdrop" onClick={() => busy === null && setSwitchAsk(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label="Switch sales route" onClick={(e) => e.stopPropagation()}>
            <h2>
              {switchAsk.feed.kind === "email"
                ? `Use the email inbox for ${switchAsk.feed.location_name ?? "this location"} instead of the Connector?`
                : `Use the Connector for ${switchAsk.feed.location_name ?? "this location"} instead of the email inbox?`}
            </h2>
            <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
              {switchAsk.feed.kind === "email"
                ? `${switchAsk.feed.location_name ?? "This location"} is loading its sales through the SAWIS Connector right now. SAWIS will turn that off and start reading the files emailed to the inbox.`
                : `${switchAsk.feed.location_name ?? "This location"} is loading its sales from the email inbox right now. SAWIS will turn that off and start reading what the Connector sends.`}{" "}
              Nothing is deleted, and you can switch back at any time.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn-ghost" onClick={() => setSwitchAsk(null)} disabled={busy !== null}>Cancel</button>
              <button type="button" className="btn-primary" onClick={() => setActive(switchAsk.feed, true, true)} disabled={busy !== null}>
                {switchAsk.feed.kind === "email" ? "Turn off the Connector and use the inbox" : "Turn off the inbox and use the Connector"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
