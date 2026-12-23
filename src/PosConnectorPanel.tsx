import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Location, Recipe } from "./api";
import { defaultCurrency, formatMoney } from "./api";
import EmailInboxCard from "./EmailInboxCard";
import LocationTabs from "./LocationTabs";
import { ALL_LOCATIONS } from "./locationScope";
import { fetchSquareStatus, fmtSquareDate, type SquareStatus } from "./squareApi";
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
  // The Square account card (it belongs to the whole business). It sits under "For the whole business", closed to one line
  // until opened; open straight away when the person has just come back from connecting Square.
  squareSlot?: ReactNode;
  squareOpenFirst?: boolean;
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
  // Square is only read here, to show which restaurants it feeds. Not connected, not allowed or not set up: nothing shows.
  const square = await fetchSquareStatus(accessToken).catch(() => null);
  return { status, unmatched, layouts, square };
}

// Settings > Integrations > SAWIS Connector. Admins only (same permission as Square): for anyone else the
// server says no and this panel draws nothing.
export default function PosConnectorPanel({ accessToken, recipes, locations, squareSlot, squareOpenFirst = false }: Props) {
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
  const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  const [square, setSquare] = useState<SquareStatus | null>(null);
  const [tab, setTab] = useState<string>(ALL_LOCATIONS);
  const [squareOpen, setSquareOpen] = useState(squareOpenFirst);
  const squareRef = useRef<HTMLDivElement | null>(null);
  // The business-wide part lives on the All tab, so go there first.
  const openSquare = () => {
    setTab(ALL_LOCATIONS);
    setSquareOpen(true);
    window.setTimeout(() => squareRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
  };
  // Turned-off routes show only their head; this holds the ones the person opened.
  const [openFeeds, setOpenFeeds] = useState<Record<string, boolean>>({});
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

  const apply = useCallback((r: { status: PosStatus; unmatched: PosUnmatched[]; layouts: PosLayout[]; square: SquareStatus | null }) => {
    setStatus(r.status);
    setSquare(r.square);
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

  const create = (locationId: string) =>
    run(`create-${locationId}`, async () => {
      const r = await createPosFeed(accessToken, locationId);
      reveal(r.feed.id, r.key);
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

  const createInbox = (locationId: string) =>
    run(`inbox-create-${locationId}`, async () => {
      const r = await createPosInbox(accessToken, locationId);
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

  const noticeEl = notice && <div className={`sq-notice ${notice.kind}`} role="status">{notice.text}</div>;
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
    const collapsed = !feed.active && !openFeeds[feed.id];
    const otherOn = !!feed.other_route?.active;
    return (
      <div className={`card sq-card${feed.active ? " pc-live" : ""}`} key={feed.id}>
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
            {collapsed && (
              <button
                type="button"
                className={otherOn ? "btn-primary small" : "btn-ghost small"}
                onClick={() => setActive(feed, true)}
                disabled={busy === `active-${feed.id}`}
              >
                {otherOn ? "Switch to this route" : "Turn on"}
              </button>
            )}
          </div>
        </div>

        {keyBox(feed)}

        {!feed.active && feed.other_route?.active && (
          <div className="sq-notice">
            <b>The Connector is turned off.</b> {feed.location_name ?? "This location"} loads its sales from the {ROUTE_NAME[feed.other_route.kind]} now.
            Its key and file history are kept. Switch back whenever you like.
          </div>
        )}
        {!feed.active && (
          <button
            type="button"
            className="btn-ghost small"
            style={{ marginTop: 8 }}
            onClick={() => setOpenFeeds((o) => ({ ...o, [feed.id]: !o[feed.id] }))}
          >
            {collapsed ? "Show details" : "Hide details"}
          </button>
        )}
        {!collapsed && (
          <>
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
          </>
        )}
      </div>
    );
  };

  // ---- sales routes per location ----
  const many = locations.length > 1;
  const curTab = many ? (locations.some((l) => l.id === tab) ? tab : ALL_LOCATIONS) : (locations[0]?.id ?? "");
  // Items to match and the Square account belong to the whole business: they sit on the All tab (or the page itself with one location).
  const showBusiness = !many || curTab === ALL_LOCATIONS;

  const squareLink = (locId: string) => square?.connection?.links.find((l) => l.location === locId) ?? null;
  const squareNeedsAttention = square?.connection?.status === "needs_reconnect";
  const feedsAt = (locId: string) => status.feeds.filter((f) => f.location === locId);

  // One line per location for the overview and the tab dots.
  const summary = (locId: string) => {
    const feeds = feedsAt(locId);
    const on = feeds.filter((f) => f.active);
    const link = squareLink(locId);
    const sq = !!square?.connection && !!link;
    const names = [...on.map((f) => (f.kind === "email" ? "Email inbox" : "SAWIS Connector")), ...(sq ? ["Square"] : [])];
    const attention = on.some((f) => f.health === "attention") || (sq && squareNeedsAttention);
    const waiting = on.length > 0 && on.every((f) => f.health === "waiting") && !sq;
    const anySetUp = feeds.length > 0 || sq;
    const last = on.find((f) => f.last_file_at)
      ? `Last file ${fmtPosWhen(on.find((f) => f.last_file_at)!.last_file_at)}`
      : sq && link
        ? `Pulled up to ${fmtSquareDate(link.last_day_pulled)}`
        : "—";
    const state: { label: string; cls: string } = names.length === 0
      ? anySetUp
        ? { label: "Turned off", cls: "test" }
        : { label: "Not set up", cls: "test" }
      : attention
        ? { label: "Needs attention", cls: "warn" }
        : waiting
          ? { label: "Waiting for the first file", cls: "warn" }
          : { label: "Working", cls: "good" };
    return { names, attention, state, last, loading: names.length > 0, anySetUp };
  };
  const attentionIds = locations.filter((l) => summary(l.id).attention).map((l) => l.id);

  const overview = () => {
    const rows = locations.map((l) => ({ l, s: summary(l.id) }));
    const working = rows.filter((r) => r.s.loading && !r.s.attention).length;
    const none = rows.filter((r) => !r.s.anySetUp).length;
    return (
      <div className="card sq-card">
        <div className="pc-sum">
          <div className="pc-stat"><b>{working} of {rows.length}</b><span>loading sales</span></div>
          <div className={`pc-stat${attentionIds.length ? " warn" : ""}`}><b>{attentionIds.length}</b><span>need attention</span></div>
          <div className="pc-stat"><b>{none}</b><span>nothing set up</span></div>
        </div>
        <div className="sq-table-wrap">
          <table className="sq-table pc-overview">
            <thead>
              <tr><th>Location</th><th>Loads from</th><th>Status</th><th>Last</th><th /></tr>
            </thead>
            <tbody>
              {rows.map(({ l, s: sm }) => (
                <tr key={l.id} className="pc-go" onClick={() => setTab(l.id)}>
                  <td className="c-name"><b>{l.name}</b></td>
                  <td className="c-route" data-label="Loads from">{sm.names.length ? sm.names.join(", ") : "Nothing set up"}</td>
                  <td className="c-state"><span className={`sq-pill ${sm.state.cls}`}>{sm.state.label}</span></td>
                  <td className="c-last" data-label="Last" style={{ color: "var(--muted)" }}>{sm.last}</td>
                  <td className="c-go">
                    <button type="button" className="btn-ghost small" onClick={(e) => { e.stopPropagation(); setTab(l.id); }}>Open</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  // A route that is not set up for this restaurant yet.
  const stub = (kind: "connector" | "email", loc: Location, other: PosFeed | undefined) => {
    const isEmail = kind === "email";
    const key = isEmail ? `inbox-create-${loc.id}` : `create-${loc.id}`;
    const otherOn = !!other?.active;
    return (
      <div className="card sq-card pc-stub" key={`${kind}-${loc.id}`}>
        <div className="sq-head">
          <div className="sq-who">
            <span className="sq-logo" aria-hidden="true">{isEmail ? "✉" : "▣"}</span>
            <div>
              <h2 style={{ margin: 0 }}>{isEmail ? "Email inbox" : "SAWIS Connector"}</h2>
              <p className="hint" style={{ margin: "2px 0 0" }}>
                {isEmail
                  ? "Your POS emails its daily sales report to a private SAWIS address. SAWIS reads the attached file and loads the sales."
                  : "A small program on the POS computer sends the sales on the times you choose. Nothing to upload."}
              </p>
            </div>
          </div>
          <div className="sq-btns">
            <span className="sq-pill test">Not set up</span>
            <button
              type="button"
              className="btn-ghost small"
              onClick={() => (isEmail ? createInbox(loc.id) : create(loc.id))}
              disabled={busy === key}
            >
              {busy === key ? "Creating…" : isEmail ? "Create inbox address" : "Create connection key"}
            </button>
          </div>
        </div>
        {otherOn && (
          <div className="sq-notice">
            If you set this up it starts turned off, because {loc.name} already loads its sales through the{" "}
            {ROUTE_NAME[other!.kind]}. Nothing is counted twice, and you can switch whenever you like.
          </div>
        )}
        {!isEmail && !otherOn && (
          <p className="lnote" style={{ marginTop: 8 }}>
            Create a key here, then the SAWIS team sends you the Connector program and helps you set it up. Questions? Email{" "}
            <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>.
          </p>
        )}
        {isEmail && !otherOn && (
          <p className="lnote" style={{ marginTop: 8 }}>
            Nothing is sent to it until you set your POS to use it. You do not need to tell SAWIS what the file looks like: it reads
            it itself and asks you to check it once.
          </p>
        )}
      </div>
    );
  };

  const squareRoute = (loc: Location) => {
    const link = squareLink(loc.id);
    const connected = !!square?.connection;
    const pill = connected && link
      ? squareNeedsAttention
        ? { label: "Needs attention", cls: "warn" }
        : { label: "Loading sales", cls: "good" }
      : { label: "Not set up", cls: "test" };
    return (
      <div className={`card sq-card${connected && link ? " pc-live" : " pc-stub"}`} key={`square-${loc.id}`}>
        <div className="sq-head">
          <div className="sq-who">
            <span className="sq-logo" aria-hidden="true">■</span>
            <div>
              <h2 style={{ margin: 0 }}>Square</h2>
              <p className="hint" style={{ margin: "2px 0 0" }}>SAWIS pulls the day&rsquo;s sales straight from your Square account.</p>
            </div>
          </div>
          <span className={`sq-pill ${pill.cls}`}>{pill.label}</span>
        </div>
        {connected && link ? (
          <div className={`sq-notice ${squareNeedsAttention ? "bad" : "ok"}`}>
            Square location {link.name} feeds {loc.name}. Pulled up to {fmtSquareDate(link.last_day_pulled)}.{" "}
            <button type="button" className="btn-ghost small" onClick={openSquare}>Square settings</button>
          </div>
        ) : connected ? (
          <p className="lnote" style={{ marginTop: 8 }}>
            Square is connected for the business. To use it here, link one of its Square locations to {loc.name} in the Square
            settings.{" "}
            <button type="button" className="btn-ghost small" onClick={openSquare}>Open Square settings</button>
          </p>
        ) : (
          <p className="lnote" style={{ marginTop: 8 }}>
            Connect your Square account once for the whole business, then link its locations to your restaurants.{" "}
            <button type="button" className="btn-ghost small" onClick={openSquare}>Open Square settings</button>
          </p>
        )}
      </div>
    );
  };

  const locationBody = (loc: Location) => {
    const feeds = feedsAt(loc.id);
    const connector = feeds.find((f) => f.kind !== "email");
    const inbox = feeds.find((f) => f.kind === "email");
    const sm = summary(loc.id);
    return (
      <>
        {!sm.anySetUp && (
          <div className="sq-notice">
            <b>{loc.name} has no sales route yet.</b> Pick the way that suits its POS. You can add another later and switch between them.
          </div>
        )}
        {many && unmatched.length > 0 && (
          <div className="sq-notice bad" style={{ marginTop: !sm.anySetUp ? 12 : 0 }}>
            {plural(unmatched.length, "till item is", "till items are")} waiting to be matched to a dish. They are matched once for the whole business.{" "}
            <button type="button" className="btn-ghost small" onClick={() => setTab(ALL_LOCATIONS)}>Go to Items to match</button>
          </div>
        )}
        {noticeEl}
        <div style={{ display: "flex", flexDirection: "column", gap: 16, marginTop: noticeEl || !sm.anySetUp || (many && unmatched.length > 0) ? 12 : 0 }}>
          {connector ? feedCard(connector) : stub("connector", loc, inbox)}
          {status.inbox_available && (inbox ? (
            <EmailInboxCard
              feed={inbox}
              busy={busy}
              notice={null}
              onActive={(active) => setActive(inbox, active)}
              onNewAddress={() => makeNewAddress(inbox)}
              collapsed={!inbox.active && !openFeeds[inbox.id]}
              onToggle={() => setOpenFeeds((o) => ({ ...o, [inbox.id]: !o[inbox.id] }))}
            />
          ) : (
            stub("email", loc, connector)
          ))}
          {square?.connection !== undefined && squareRoute(loc)}
        </div>
      </>
    );
  };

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

      <div className="pc-routes-head">
        <h2>Sales routes</h2>
        {many && <span>One route is on per restaurant, so nothing is counted twice</span>}
      </div>
      {locations.length === 0 ? (
        <div className="card sq-card"><p className="hint" style={{ margin: 0 }}>Add a location first, then set up how its sales arrive here.</p></div>
      ) : (
        <>
          <LocationTabs locations={locations} value={curTab} onChange={setTab} allowAll attention={attentionIds} />
          {curTab === ALL_LOCATIONS ? (
            <>
              {noticeEl}
              <div style={{ marginTop: noticeEl ? 12 : 0 }}>{overview()}</div>
            </>
          ) : (
            locationBody(locations.find((l) => l.id === curTab) ?? locations[0])
          )}
        </>
      )}

      {showBusiness && (
        <>
      <div className="pc-routes-head" style={{ marginTop: 28 }}>
        <h2>For the whole business</h2>
        <span>The same for every location</span>
      </div>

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

      {squareSlot && (
        <div ref={squareRef} style={{ marginTop: unmatched.length > 0 ? 20 : 0 }}>
          <div className="card sq-card">
            <div className="sq-head">
              <div className="sq-who">
                <span className="sq-logo" aria-hidden="true">■</span>
                <div>
                  <h2 style={{ margin: 0 }}>Square account{square?.connection ? ` · ${square.connection.merchant_name}` : ""}</h2>
                  <p className="hint" style={{ margin: "2px 0 0" }}>
                    Connected once for the whole business. Which Square location feeds which restaurant is set in here too.
                  </p>
                </div>
              </div>
              <div className="sq-btns">
                {square?.connection ? (
                  <span className={`sq-pill ${square.connection.status === "needs_reconnect" ? "warn" : "good"}`}>
                    {square.connection.status === "needs_reconnect" ? "Needs reconnecting" : "Connected"}
                  </span>
                ) : (
                  square && <span className="sq-pill test">Not connected</span>
                )}
                <button type="button" className="btn-ghost small" aria-expanded={squareOpen} onClick={() => setSquareOpen((o) => !o)}>
                  {squareOpen ? "Hide settings" : "Show settings"}
                </button>
              </div>
            </div>
          </div>
          <div hidden={!squareOpen} style={{ marginTop: 16 }}>{squareSlot}</div>
        </div>
      )}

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
