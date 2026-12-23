// SAWIS Connector (POS that keeps its sales on its own computer): the Admin's
// screen in Settings > Integrations. The backend does the real work; these
// helpers just call /api/integrations/pos-connector/manage/. Admins only:
// anyone else gets a 403, which the panel turns into "show nothing".
import { API_URL } from "./api";

export type PosHealth = "off" | "waiting" | "ok" | "attention";

export interface PosFile {
  id: string;
  received_at: string;
  filename: string;
  status: "loaded" | "unchanged" | "error" | "held" | "ignored";
  lines: number;
  days_in_file: number;
  days_changed: number;
  first_day: string | null;
  last_day: string | null;
  unmatched_items: number;
  message: string;
}

export interface PosFeed {
  id: string;
  name: string;
  location: string | null;
  location_name: string | null;
  timezone: string;
  key_prefix: string;
  kind: "connector" | "email";
  address: string; // email inbox only: the private address
  last_sender: string;
  active: boolean;
  health: PosHealth;
  times: string[];
  sync_requested: boolean;
  last_seen_at: string | null;
  last_file_at: string | null;
  last_error: string;
  held_files: number;
  last_file: PosFile | null;
  files: PosFile[];
  // Another way of sending sales for the same location (the Connector or the email inbox), if there is one.
  other_route: { id: string; kind: "connector" | "email"; active: boolean } | null;
}

export interface PosRoute {
  id: string;
  kind: "connector" | "email";
  name: string;
  active: boolean;
}

export interface PosLocation {
  id: string;
  name: string;
  routes: PosRoute[];
}

export interface PosStatus {
  feeds: PosFeed[];
  free_locations: { id: string; name: string }[];
  locations: PosLocation[];
  ai_suggest: { available: boolean; used: number; cap: number };
  held_items: number;
  layouts_to_check: number;
  inbox_available: boolean;
}

// A kind of sales file SAWIS has read (the AI picked the columns once) but nobody has confirmed yet.
export interface PosLayoutColumn {
  heading: string;
  samples: string[];
  role: string; // "" = not used (shown as Ignored)
}

export interface PosLayout {
  id: string;
  status: "proposed" | "needs_review";
  source: "ai" | "reused" | "";
  note: string;
  file_columns: PosLayoutColumn[];
  number_format: "eu" | "us" | "";
  date_order: "dmy" | "mdy" | "ymd" | "";
  preview: {
    days?: number;
    first_day?: string;
    last_day?: string;
    lines?: number;
    returns?: number;
    last_days?: { date: string; qty: string; amount: string }[];
    top_items?: { name: string; qty: string }[];
  };
  held_files: number;
  connections: string[];
  received_at: string;
}

export interface PosUnmatched {
  item_key: string;
  item_name: string;
  qty: number;
  amount: string;
  days: number;
  first_date: string;
  last_date: string;
  suggestion: { id: string; name: string } | null;
  // What the AI said about this item (null = not asked yet). Only the till item name was sent.
  ai: {
    recipe: { id: string; name: string } | null;
    not_dish: boolean;
    confidence: string;
    reason: string;
  } | null;
}

export interface PosMapResult {
  added: number;
  skipped_existing: number;
  held_items: number;
}

// Thrown when the person may not use this screen, so the panel can hide itself.
export class NoAccessError extends Error {
  constructor() {
    super("Only an Admin can manage the SAWIS Connector.");
  }
}

// Thrown when turning a route on would turn another one off: the person has to say yes first.
export class NeedsSwitchError extends Error {
  other: { id: string; kind: "connector" | "email" | "square"; name: string };
  constructor(message: string, other: { id: string; kind: "connector" | "email" | "square"; name: string }) {
    super(message);
    this.other = other;
  }
}

const BASE = "/api/integrations/pos-connector/manage";

async function call<T>(
  accessToken: string,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  fallback = "Something went wrong. Try again."
): Promise<T> {
  const res = await fetch(`${API_URL}${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 403) throw new NoAccessError();
  if (!res.ok) {
    let msg = fallback;
    try {
      const data = await res.json();
      if (res.status === 409 && data?.needs_switch && data?.other) {
        throw new NeedsSwitchError(typeof data.detail === "string" ? data.detail : msg, data.other);
      }
      const m = data?.detail ?? (typeof data === "object" ? Object.values(data)[0] : null);
      if (typeof m === "string" && m) msg = m;
      else if (Array.isArray(m) && typeof m[0] === "string") msg = m[0];
    } catch (e) {
      if (e instanceof NeedsSwitchError) throw e;
      /* not JSON: keep the fallback */
    }
    throw new Error(msg);
  }
  return res.json();
}

export const fetchPosStatus = (t: string) => call<PosStatus>(t, "GET", "/status/");

export const createPosInbox = (t: string, location: string) =>
  call<{ feed: PosFeed; started_off?: boolean }>(t, "POST", "/inbox-create/", { location }, "Could not create the inbox address.");

export const newPosInboxAddress = (t: string, feed: string) =>
  call<PosFeed>(t, "POST", "/inbox-new-address/", { feed }, "Could not create a new address.");

export const fetchPosLayouts = (t: string) => call<PosLayout[]>(t, "GET", "/layouts/");

export const confirmPosLayout = (t: string, layout: string) =>
  call<{ released: number; layouts_to_check: number }>(t, "POST", "/layout-confirm/", { layout }, "Could not save that. Try again.");

export const rejectPosLayout = (t: string, layout: string) =>
  call<PosLayout>(t, "POST", "/layout-reject/", { layout }, "Could not save that. Try again.");

export const fetchPosUnmatched = (t: string) => call<PosUnmatched[]>(t, "GET", "/unmatched/");

export const createPosFeed = (t: string, location: string) =>
  call<{ key: string; feed: PosFeed; started_off?: boolean }>(t, "POST", "/create/", { location }, "Could not create the connection key.");

export const newPosKey = (t: string, feed: string) =>
  call<{ key: string; feed: PosFeed }>(t, "POST", "/new-key/", { feed }, "Could not create a new key.");

export const savePosSettings = (t: string, feed: string, patch: { times?: string[]; active?: boolean; switch?: boolean }) =>
  call<PosFeed>(t, "POST", "/settings/", { feed, ...patch }, "Could not save that change.");

export const posSyncNow = (t: string, feed: string) =>
  call<PosFeed>(t, "POST", "/sync-now/", { feed }, "Could not ask the Connector to send.");

export const suggestPosUnmatched = (t: string) =>
  call<{ asked: number; available?: boolean; error?: boolean }>(t, "POST", "/unmatched-suggest/", {}, "Could not ask for suggestions.");

export const mapPosItem = (t: string, itemKey: string, choice: { recipe: string } | { ignore: true }) =>
  call<PosMapResult>(t, "POST", "/map-item/", { item_key: itemKey, ...choice }, "Could not save that match.");

export function fmtPosWhen(iso: string | null): string {
  if (!iso) return "never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "never";
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${d.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

export function fmtPosAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return "never";
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (Number.isNaN(mins)) return "never";
  if (mins < 2) return "just now";
  if (mins < 60) return `${mins} minutes ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  return `${Math.round(hours / 24)} days ago`;
}
