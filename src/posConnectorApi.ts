// SAWIS Connector (POS that keeps its sales on its own computer): the owner's
// screen in Settings > Integrations. The backend does the real work; these
// helpers just call /api/integrations/pos-connector/manage/. Owners only:
// anyone else gets a 403, which the panel turns into "show nothing".
import { API_URL } from "./api";

export type PosHealth = "off" | "waiting" | "ok" | "attention";

export interface PosFile {
  id: string;
  received_at: string;
  filename: string;
  status: "loaded" | "unchanged" | "error";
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
  active: boolean;
  health: PosHealth;
  times: string[];
  sync_requested: boolean;
  last_seen_at: string | null;
  last_file_at: string | null;
  last_error: string;
  last_file: PosFile | null;
  files: PosFile[];
}

export interface PosStatus {
  feeds: PosFeed[];
  free_locations: { id: string; name: string }[];
  held_items: number;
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
}

export interface PosMapResult {
  added: number;
  skipped_existing: number;
  held_items: number;
}

// Thrown when the person is not the business owner, so the panel can hide itself.
export class NotOwnerError extends Error {
  constructor() {
    super("Only the business owner can manage the SAWIS Connector.");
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
  if (res.status === 403) throw new NotOwnerError();
  if (!res.ok) {
    let msg = fallback;
    try {
      const data = await res.json();
      const m = data?.detail ?? (typeof data === "object" ? Object.values(data)[0] : null);
      if (typeof m === "string" && m) msg = m;
      else if (Array.isArray(m) && typeof m[0] === "string") msg = m[0];
    } catch {
      /* not JSON: keep the fallback */
    }
    throw new Error(msg);
  }
  return res.json();
}

export const fetchPosStatus = (t: string) => call<PosStatus>(t, "GET", "/status/");

export const fetchPosUnmatched = (t: string) => call<PosUnmatched[]>(t, "GET", "/unmatched/");

export const createPosFeed = (t: string, location: string) =>
  call<{ key: string; feed: PosFeed }>(t, "POST", "/create/", { location }, "Could not create the connection key.");

export const newPosKey = (t: string, feed: string) =>
  call<{ key: string; feed: PosFeed }>(t, "POST", "/new-key/", { feed }, "Could not create a new key.");

export const savePosSettings = (t: string, feed: string, patch: { times?: string[]; active?: boolean }) =>
  call<PosFeed>(t, "POST", "/settings/", { feed, ...patch }, "Could not save that change.");

export const posSyncNow = (t: string, feed: string) =>
  call<PosFeed>(t, "POST", "/sync-now/", { feed }, "Could not ask the Connector to send.");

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
