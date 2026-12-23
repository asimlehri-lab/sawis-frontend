// Backend base URL. Overridable per Vercel environment via VITE_API_URL
// (Production -> the live Frankfurt backend, Preview -> the staging backend),
// so a `staging` branch never has to diverge from `main` on this line and
// cause a merge conflict every time staging is promoted. Falls back to the
// production URL for local dev too, per the "frontend always talks to
// production" convention documented in the project handoff.
import { shrinkImage } from "./imageShrink";

export const API_URL = import.meta.env.VITE_API_URL || "https://sawis-backend-1.onrender.com";

// A business we pause or cancel is shut out on its very next request (the server answers 403 with this code).
// Rather than touch every call in this file, look once at every answer from our own server: if it says the
// subscription has ended, tell the app, which signs the person out and shows the message on the sign-in screen.
export const SUBSCRIPTION_ENDED_CODE = "subscription_ended";
export const SUBSCRIPTION_ENDED_EVENT = "sawis:subscription-ended";
const SUBSCRIPTION_ENDED_TEXT = "Your subscription has ended. Please contact support at support@sawis.ai.";

const guardWindow = typeof window !== "undefined" ? (window as unknown as { __sawisFetchGuard?: boolean }) : null;
if (guardWindow && !guardWindow.__sawisFetchGuard) {
  guardWindow.__sawisFetchGuard = true;
  const realFetch = window.fetch.bind(window);
  window.fetch = async (...args: Parameters<typeof fetch>) => {
    const res = await realFetch(...args);
    if (res.status === 403) {
      const first = args[0];
      const target = typeof first === "string" ? first : first instanceof URL ? first.href : first.url;
      if (target.startsWith(API_URL) && !target.includes("/api/auth/token/")) {
        res
          .clone()
          .json()
          .then((body) => {
            if (body && body.code === SUBSCRIPTION_ENDED_CODE) {
              const detail = typeof body.detail === "string" ? body.detail : SUBSCRIPTION_ENDED_TEXT;
              window.dispatchEvent(new CustomEvent(SUBSCRIPTION_ENDED_EVENT, { detail }));
            }
          })
          .catch(() => {});
      }
    }
    return res;
  };
}

// Currency is a per-Location display setting (Settings → Locations) — which
// symbol/format a location's own prices and reports show, not a live
// exchange rate. Numbers stay exactly as entered; nothing is converted
// between currencies. Items/Recipes/Suppliers (and their prices) are
// org-wide, not per-location, so the same stored price can show under a
// different symbol depending which location's currency you're viewing it
// from — screens with no single location in view (Item/Recipe detail) fall
// back to the org's first location's currency via `defaultCurrency()`.
export type CurrencyCode = "EUR" | "GBP";
export const CURRENCY_OPTIONS: { code: CurrencyCode; label: string }[] = [
  { code: "EUR", label: "Euro (€)" },
  { code: "GBP", label: "British pound (£)" },
];
const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = { EUR: "€", GBP: "£" };

export function currencySymbol(code: string | null | undefined): string {
  return CURRENCY_SYMBOLS[(code as CurrencyCode) ?? "GBP"] ?? "£";
}

// Formats a money amount with the right symbol, 2 decimal places by
// default (pass `d` for a different precision, e.g. 0 for a rounded
// minimum-order threshold).
export function formatMoney(n: number, currency?: string | null, d = 2): string {
  return `${currencySymbol(currency)}${n.toLocaleString("en-GB", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  })}`;
}

// Fallback currency for screens with no single location in view (an item's
// or recipe's own price is org-wide, not tied to one location) — the org's
// first location's currency, or GBP if there are no locations yet.
export function defaultCurrency(locations: { currency?: string }[]): CurrencyCode {
  return (locations[0]?.currency as CurrencyCode) ?? "GBP";
}

// Same "fall back to the org's first location" convention as
// defaultCurrency above, for screens (RecipeDetail) that aren't already
// scoped to one specific location -- recipes/items are org-wide, so
// there's no single "right" location's target to use otherwise. Screens
// that DO already have one location picked (Reports) should read that
// location's own target_food_cost_pct/target_drink_cost_pct directly
// instead of calling this.
export function defaultTargetCostPct(
  locations: { target_food_cost_pct?: string; target_drink_cost_pct?: string }[],
  group: "food" | "drink"
): number {
  const loc = locations[0];
  const raw = group === "drink" ? loc?.target_drink_cost_pct : loc?.target_food_cost_pct;
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : 30;
}

// A dish's own cost target (percent) when it has one, otherwise the general
// target passed in (the location's food or drink target from Settings).
export function effectiveTargetPct(own: string | number | null | undefined, general: number): number {
  const n = own === null || own === undefined || own === "" ? NaN : Number(own);
  return Number.isFinite(n) && n > 0 ? n : general;
}

// Cost-vs-target color banding, shared by every food/drink-cost-% gauge in
// the app (RecipeDetail's hero, Reports'/EodReport's KPI hero, the per-dish
// menu table badges, and End of day > Tasks' cost-breach list). Three
// bands, not two: at/under target is fine (green), moderately over is
// worth a glance (the same orange this app has always used for "over
// target"), and meaningfully over -- more than 10 points past target -- is
// a real problem, using the same red (--brick) this app already reserves
// for danger actions and negative stock variance. A flat 10-point margin
// rather than a relative multiplier, so a low target (e.g. a soft-drink
// line with a 10% target) doesn't get an unreachably tight middle band.
export type CostBand = "good" | "caution" | "danger";

export function costBand(pct: number | null, target: number): CostBand {
  if (pct === null) return "good";
  if (pct <= target) return "good";
  if (pct <= target + 10) return "caution";
  return "danger";
}

export function costBandColor(band: CostBand): string {
  return band === "good" ? "var(--good)" : band === "caution" ? "var(--caution)" : "var(--brick)";
}

// Supplier unit/pack conversion — shared by ItemDetail's "Link" flow, the
// Scan receipt review table, and the supplier catalogue importer. A
// supplier very often prices things in a different unit than the item is
// actually costed/used in (a syrup invoiced per kg but used in grams on a
// recipe; a case of 24 bottles invoiced as one line). Getting this
// conversion wrong silently corrupts recipe costing, so every one of those
// three screens funnels through convertToBaseUnit() below rather than
// sending a supplier's raw price straight into ItemSupplier.unit_price /
// POLine.unit_price.
//
// This is a deliberate parallel copy of the UNIT_FAMILY/UNIT_BASE/
// autoFactor helper already living in ItemDetail.tsx (built earlier for an
// unrelated "change item's base unit" modal) rather than a shared import —
// that existing feature works today and isn't worth the risk of a refactor
// just to dedupe a ~15-line lookup table.
type UnitFamily = "weight" | "volume" | "count";
export const UNIT_FAMILY: Record<string, UnitFamily> = {
  g: "weight", kg: "weight", ml: "volume", L: "volume",
  ea: "count", portion: "count", btl: "count", case: "count", dozen: "count",
};
const UNIT_BASE: Record<string, number> = { g: 1, kg: 1000, ml: 1, L: 1000 };

// How many of `to` one `from` actually contains (e.g. autoFactor("kg","g")
// = 1000). Only computable when both units are the same family and that
// family isn't "count" — a supplier "case" or "dozen" carries no fixed
// numeric relationship to the item's base unit on its own; that has to be
// a human-entered pack size instead (see base_qty_per_unit below).
export function autoFactor(from: string, to: string): number | null {
  const famFrom = UNIT_FAMILY[from];
  const famTo = UNIT_FAMILY[to];
  if (!famFrom || famFrom !== famTo || famFrom === "count") return null;
  return UNIT_BASE[from] / UNIT_BASE[to];
}

// Converts a supplier's raw per-unit price into a true price per the
// item's base_unit, given how many base_units one supplier unit contains
// (base_qty_per_unit — from autoFactor() when known automatically, or a
// number the user typed in for a pack/case). Returns null (rather than
// throwing or silently dividing by a bad number) when qtyPerUnit isn't a
// usable positive number, so callers can block submission instead of
// storing a corrupted cost.
export function convertToBaseUnit(supplierPrice: number, qtyPerUnit: number | null | undefined): number | null {
  if (!Number.isFinite(supplierPrice)) return null;
  if (!qtyPerUnit || !Number.isFinite(qtyPerUnit) || qtyPerUnit <= 0) return null;
  return supplierPrice / qtyPerUnit;
}

// How many of an item's base unit one `unit` holds -- 1 for the base unit
// itself, the automatic factor for kg/g and L/ml, otherwise the pack size
// typed or saved (packQty). Null when it cannot be worked out.
export function unitFactor(item: { base_unit: string }, unit: string, packQty: string): number | null {
  if (!unit || unit === item.base_unit) return 1;
  const factor = autoFactor(unit, item.base_unit) ?? Number(packQty || "1");
  return Number.isFinite(factor) && factor > 0 ? factor : null;
}

export interface Membership {
  id: string;
  user: string;
  name: string;
  email: string;
  // The built-in role's key, or "custom" when the person has a role the Admin made.
  role: "admin" | "manager" | "finance" | "staff" | "custom";
  role_id: string;
  role_name: string | null;
  location: string | null;
  location_name: string | null;
  department: string | null;
  job_title: string;
  // Most recent real sign-in — null means never signed in since login
  // tracking was turned on, not necessarily "never used the account."
  last_login: string | null;
  // Only on the signed-in person's own memberships (/me): what this role allows.
  permissions?: string[];
}

export interface Me {
  id: string;
  email: string;
  name: string;
  org: { id: string; name: string; supplier_price_fresh_days?: number; default_supplier_ask_after?: number };
  memberships: Membership[];
  // Feature keys the business has (e.g. "ai_help_chat"); see apps/billing on the backend.
  entitlements?: string[];
  // Every permission key the person holds (see permissions.ts); decides which screens and buttons they see.
  permissions?: string[];
}

interface TokenPair {
  access: string;
  refresh: string;
}

interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface ItemHolding {
  id: string;
  item: string;
  location: string;
  department: string;
  par_level: string;
  // The sections of this location the item sits in (several allowed).
  placements: HoldingSectionRow[];
}

// One place an item is kept: a section, which of the item's stock units that
// section counts it in (null = base unit only), and an optional maximum (in
// the base unit) that only ever warns on a count sheet. Chosen in Inventory →
// Manage sections.
export interface HoldingSectionRow {
  id: string;
  holding: string;
  section: string;
  section_name: string;
  max_qty: string | null;
  stock_unit: string | null;
  stock_unit_name: string | null;
  stock_unit_qty: string | null;
}

// One way an item is kept and counted besides its base unit (e.g. bag =
// 1000 g). An item can have several. Everything stays recorded in the base
// unit; this is only for typing and showing quantities.
export interface ItemStockUnit {
  id: string;
  item: string;
  name: string;
  qty: string;
}

export interface CatalogItem {
  id: string;
  name: string;
  sku: string | null;
  base_unit: string;
  category: string | null;
  category_name: string | null;
  vat_rate: string | null;
  effective_vat_rate: string | null;
  default_supplier: string | null;
  // Predicted spoilage/waste % the user sets per item -- null until set.
  // Compared against fetchItemWasteStats' actual figure on ItemDetail.
  target_waste_pct: string | null;
  // What one base unit is expected to cost, typed when the item was made.
  // Recipes and sales are costed with it only while no supplier price is
  // on file; a supplier price always wins (see Item.current_cost).
  target_cost: string | null;
  // Allergen ids this item itself contains -- tagged directly by the
  // user (see AllergenPicker in ItemDetail.tsx). A recipe's own
  // allergens are the union of its ingredients' tags, computed server-
  // side (see Recipe.allergens below), never tagged per-recipe.
  allergens: string[];
  // "May contain": cross-contact the supplier or kitchen can't rule out.
  // Kept apart from `allergens` (contains); if an allergen is in both,
  // contains wins wherever it is shown.
  may_contain_allergens: string[];
  // unreviewed = nobody has looked (NOT the same as "has none"),
  // auto = tags came from the word list and a person hasn't confirmed,
  // confirmed = a person confirmed the set (possibly "none").
  allergen_review_status: AllergenReviewStatus;
  allergen_reviewed_at: string | null;
  allergen_reviewed_by_name: string | null;
  // Suggestions still open: pending (needs a person) or applied (the word
  // list added the tag and it awaits confirmation).
  allergen_suggestions: AllergenSuggestion[];
  // Not confirmed, or confirmed but with a suggestion still pending --
  // the one flag the Items list, its filter and the Actions tile share.
  allergen_needs_review: boolean;
  archived: boolean;
  stock_units: ItemStockUnit[];
  holdings: ItemHolding[];
  // Included so the Items list can be searched by a supplier's own item
  // code, not just by our SKU/name -- see ItemSupplierRow.supplier_sku.
  supplier_links: ItemSupplierRow[];
}

export type AllergenReviewStatus = "unreviewed" | "auto" | "confirmed";

export interface AllergenSuggestion {
  id: string;
  allergen: string;
  level: "contains" | "may_contain";
  source: "rules" | "ai" | "label";
  confidence: "high" | "low";
  reason: string;
  status: "pending" | "applied";
}

export interface Allergen {
  id: string;
  code: string;
  name: string;
  order: number;
}

// The 14 EU/UK-regulated major allergens -- fixed, global reference
// data, not paginated per-org like everything else this app fetches.
// Fetch once and join locally against Item.allergens / Recipe.allergens
// rather than re-fetching per item/recipe.
export async function fetchAllergens(accessToken: string): Promise<Allergen[]> {
  return authedFetchAllPages<Allergen>("/api/catalog/allergens/", accessToken);
}

async function authedFetch(path: string, accessToken: string) {
  const res = await fetch(`${API_URL}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Request failed (${res.status}) for ${path}`);
  }
  return res.json();
}

// Every list endpoint is paginated server-side (DRF PageNumberPagination,
// PAGE_SIZE=50 -- see config/settings.py) -- a plain authedFetch() only
// ever returns page 1, silently dropping anything past the 50th row. This
// follows `next` until it runs out and returns every row. Found the hard
// way: importing 201 recipes left only the first 50 visible anywhere in
// the frontend (Recipes list, End of day's sales-import matcher, etc.),
// since every fetchX() below used to read `.results` off a single-page
// response directly.
//
// `next` is a DRF-built absolute URL (scheme+host+path+query) -- on Render,
// without SECURE_PROXY_SSL_HEADER configured, Django can't tell the
// original request came in over https and may build it as a plain http://
// URL, which the browser silently blocks as mixed content from this
// https:// app. Sidestepping that entirely: only the path+query is ever
// taken from `next`, always refetched against our own known API_URL, never
// whatever host/scheme the backend actually returned.
async function authedFetchAllPages<T>(path: string, accessToken: string): Promise<T[]> {
  const results: T[] = [];
  let next: string | null = path;
  while (next) {
    const { pathname, search } = new URL(next, API_URL);
    const res = await fetch(`${API_URL}${pathname}${search}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      throw new Error(`Request failed (${res.status}) for ${pathname}`);
    }
    const data: Paginated<T> = await res.json();
    results.push(...data.results);
    next = data.next;
  }
  return results;
}

export async function login(email: string, password: string): Promise<TokenPair> {
  const res = await fetch(`${API_URL}/api/auth/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    // A paused or canceled business is told so, in the server's own words, instead of "check your password".
    const body = await res.json().catch(() => null);
    if (body && body.code === SUBSCRIPTION_ENDED_CODE && typeof body.detail === "string") {
      throw new Error(body.detail);
    }
    throw new Error("Login failed — check your email and password.");
  }
  return res.json();
}

export async function getMe(accessToken: string): Promise<Me> {
  return authedFetch("/api/tenancy/me/", accessToken);
}

// The refresh half of the pair `login()` returns. The backend's SIMPLE_JWT
// config (config/settings.py) has ROTATE_REFRESH_TOKENS=True, so a
// successful call also returns a NEW refresh token — always store whichever
// one comes back, not just the access token, or the next refresh will use a
// stale one. Access tokens live 8 hours, refresh tokens 14 days; this is
// what lets a signed-in session survive a page reload (see App.tsx's
// restore-on-load effect) instead of forcing a fresh sign-in every time.
export async function refreshAccessToken(refreshToken: string): Promise<TokenPair> {
  const res = await fetch(`${API_URL}/api/auth/token/refresh/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh: refreshToken }),
  });
  if (!res.ok) {
    throw new Error("Session expired — please sign in again.");
  }
  return res.json();
}

export async function fetchItems(accessToken: string): Promise<CatalogItem[]> {
  return authedFetchAllPages<CatalogItem>("/api/catalog/items/", accessToken);
}

export const BASE_UNITS = ["g", "kg", "ml", "L", "ea", "portion", "btl", "case", "dozen"];

export interface NewItemInput {
  name: string;
  sku: string;
  base_unit: string;
  vat_rate: string | null;
  target_cost?: string | null;
}

export async function createItem(accessToken: string, input: NewItemInput): Promise<CatalogItem> {
  const res = await fetch(`${API_URL}/api/catalog/items/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body === "object") {
      const messages = Object.entries(body).map(
        ([field, errs]) => `${field}: ${Array.isArray(errs) ? errs.join(", ") : errs}`
      );
      throw new Error(messages.join(" · ") || "Could not create item.");
    }
    throw new Error("Could not create item.");
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// Settings: bulk CSV import (Items)
// ---------------------------------------------------------------------------

export interface BulkItemInput {
  name: string;
  sku?: string;
  base_unit: string;
  category?: string;
  vat_rate?: string | null;
  department?: "kitchen" | "bar" | "foh";
  // Optional par level for the ItemHolding this import creates at
  // `location`. Omitted/blank defaults to 0 server-side, same as before
  // this field existed. Only ever applied when a NEW holding is created
  // (a brand-new item, or backfilling a missing holding for an existing
  // item) -- never overwrites an already-set par level on a holding that
  // already exists, matching bulk_import's existing "never clobber what's
  // already there" behavior.
  par_level?: string;
  // Set by the import template on a row whose item already exists: that item's
  // waste target, supplier price and allergens are then updated from the row
  // (only the fields it carries). See bulk_upsert_items on the backend.
  update_existing?: boolean;
  // Optional supplier name + per-unit cost, provided together. When both
  // are present the backend finds-or-creates a Supplier by this name,
  // upserts a SupplierItem (the background catalogue row) for this item's
  // name at this price, and links it to the item via ItemSupplier -- the
  // same end state as manually importing a supplier catalogue and then
  // clicking "Link" on the item, done in one step. Re-importing the same
  // row later refreshes the price on both the SupplierItem and the
  // ItemSupplier link. Providing only one of the two does nothing --
  // there's no such thing as a cost with no supplier or vice versa.
  supplier?: string;
  cost?: string;
  // Optional predicted-waste-% seed for a brand-new item's own
  // target_waste_pct -- same "new items only, never touches an existing
  // item" rule as every other optional field here (see
  // bulk_upsert_items' own docstring on the backend).
  waste_pct?: string;
  // Optional comma-separated allergen names or codes (case-insensitive).
  // Unlike every other optional field here, this ONE applies to an
  // existing item too, not just a brand-new one -- see
  // bulk_upsert_items' own docstring on the backend. Settings.tsx's
  // parseThreeTabWorkbook only sends an "existing" row through at all
  // when this cell has been filled in.
  allergens?: string;
}

export interface BulkItemImportResult {
  created: CatalogItem[];
  // Names of items that already existed by name and so weren't
  // duplicated — but had no ItemHolding at `location` yet, so one was
  // created for them. Re-running the same CSV through this screen is
  // the supported way to backfill holdings for items that were
  // imported before ItemHolding creation existed here.
  holdings_backfilled: string[];
  // Names of NEW suppliers created because no existing supplier at this
  // org matched the given name (case-insensitive). An empty array doesn't
  // mean no supplier/cost data was processed -- it just means every named
  // supplier already existed.
  suppliers_created: string[];
  // Names of items whose supplier link (unit_price + the underlying
  // SupplierItem price) was set or refreshed by this import's supplier/
  // cost columns.
  supplier_links_set: string[];
  // Names of items (new or existing) whose allergen tags were set by
  // this import's allergens column.
  allergens_set: string[];
  // Existing items whose supplier price / waste target changed.
  costs_updated?: string[];
  waste_updated?: string[];
  vat_updated?: string[];
  par_updated?: string[];
  category_updated?: string[];
  category_unknown?: string[];
}

// `location` is required server-side — every imported item also gets an
// ItemHolding there (par_level 0) so it's immediately visible/trackable
// in Inventory instead of existing only as an untracked catalog row.
// Rows matching an existing item by name aren't duplicated — instead the
// backend just backfills a missing holding for that existing item, if any.
export async function bulkImportItems(
  accessToken: string,
  location: string,
  items: BulkItemInput[]
): Promise<BulkItemImportResult> {
  const res = await fetch(`${API_URL}/api/catalog/items/bulk_import/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ location, items }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const msg = (body && (body.detail || body.error)) || "Could not import these items.";
    throw new Error(Array.isArray(msg) ? msg.join(" ") : msg);
  }
  return res.json();
}

export interface RecipeLine {
  id: string;
  recipe: string;
  line_type: "item" | "recipe";
  item: string | null;
  item_name: string | null;
  sub_recipe: string | null;
  sub_recipe_name: string | null;
  qty: string;
  unit: string;
  unit_cost: number;
  line_cost: number;
  // Item lines: which price the cost above came from.
  cost_source?: "supplier" | "target" | "none" | "";
}

export interface Recipe {
  id: string;
  org: string;
  kind: "dish" | "sub";
  name: string;
  yield_qty: string;
  yield_unit: string;
  menu_price: string | null;
  // Food vs drink — only meaningful when kind === "dish". Defaults to
  // "food" server-side, so every recipe imported/created before this
  // existed shows as Food until someone marks it a drink. Purely a
  // Champions-ranking split, no effect on costing.
  menu_group: "food" | "drink";
  // This dish's own food-cost target in percent; null = follow the
  // location's general target from Settings.
  target_cost_pct: string | null;
  // The POS system's own ID for this dish -- shown and searchable so a
  // long menu can be found by the number on a till report, not just by
  // name. Also what a future POS sales import matches against first.
  // Purely a lookup aid, never required, never auto-generated.
  pos_id: string;
  // A lightweight grouping label for the menu (e.g. "Coffee", "Green
  // Tea") -- distinct from menu_group. Purely for filtering/browsing a
  // long menu; no effect on costing or reporting.
  menu_category: string;
  // Hidden from the other lists (End of day, allergen review, the template)
  // but kept with its sales history -- same idea as CatalogItem.archived.
  archived: boolean;
  lines: RecipeLine[];
  batch_cost: number;
  per_portion_cost: number;
  plate_food_cost_pct: number | null;
  // Computed server-side: the union of every ingredient's (and every
  // sub-recipe's own ingredients') tagged allergens -- see
  // Recipe.allergens() on the backend. Never set directly.
  allergens: string[];
  // This recipe's own "may contain" (a shared fryer, say) -- the one
  // allergen field on a recipe that IS set directly.
  may_contain_allergens: string[];
  // Computed: every ingredient's may-contain plus this recipe's own,
  // minus anything already in `allergens` (contains wins).
  may_contain: string[];
  // How many distinct ingredients (sub-recipes included) a person hasn't
  // confirmed the allergens of. Anything above 0 means the allergen list
  // above may be incomplete -- never present it as an all-clear.
  unreviewed_item_count: number;
}

export const YIELD_UNITS = ["plate", "portion", "glass", "kg", "litre"];

export interface NewRecipeInput {
  kind: "dish" | "sub";
  name: string;
  yield_qty: string;
  yield_unit: string;
  menu_price?: string;
}

export async function fetchRecipes(accessToken: string): Promise<Recipe[]> {
  return authedFetchAllPages<Recipe>("/api/catalog/recipes/", accessToken);
}

export async function createRecipe(accessToken: string, input: NewRecipeInput): Promise<Recipe> {
  const res = await fetch(`${API_URL}/api/catalog/recipes/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body === "object") {
      const messages = Object.entries(body).map(
        ([field, errs]) => `${field}: ${Array.isArray(errs) ? errs.join(", ") : errs}`
      );
      throw new Error(messages.join(" · ") || "Could not create recipe.");
    }
    throw new Error("Could not create recipe.");
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// Settings: bulk CSV import (Recipes + ingredients)
// ---------------------------------------------------------------------------

export interface BulkRecipeLineInput {
  item_id?: string;
  item_name: string;
  qty: string;
  unit: string;
}

export interface BulkRecipeInput {
  name: string;
  kind: "dish" | "sub";
  yield_qty: string;
  yield_unit: string;
  menu_price?: string | null;
  // POS ID and menu category, both optional — when `pos_id` matches an
  // existing recipe (or, failing that, the name does, case-insensitive),
  // the backend UPDATES that recipe instead of creating a duplicate, and
  // replaces its ingredient lines with the ones in this row. See
  // RecipeViewSet.bulk_import's upsert docstring.
  pos_id?: string;
  menu_category?: string;
  // Optional, same "only applied when provided" treatment as pos_id/
  // menu_category — omit it and an existing recipe's menu_group is left
  // alone. Only the "Import menu list" modal sends this (a Food/Drink
  // picker per row); the Advanced CSV template has no equivalent column.
  menu_group?: "food" | "drink";
  lines: BulkRecipeLineInput[];
}

export interface BulkRecipeImportResult {
  // NOTE: the backend deliberately does NOT return the full created/
  // updated Recipe objects here (no `recipes` field) — for a large
  // import (200+ dishes from a real POS menu export), serializing every
  // recipe with its nested lines and cost fields was slow enough to
  // blow past the request timeout even though the import itself had
  // already committed. Neither caller of bulkImportRecipes reads a
  // `recipes` field, so it was dropped rather than optimized — see
  // RecipeViewSet.bulk_import's docstring on the backend for the full
  // story.
  created: number;
  updated: number;
  items_created: string[];
  // Names of already-existing (matched) ingredient items that had no
  // ItemHolding at `location` yet and had one backfilled — same
  // reasoning as BulkItemImportResult.holdings_backfilled.
  holdings_backfilled: string[];
  // Names of items (new or existing) whose allergen tags were set by
  // this import's Items-tab allergens column — same reasoning as
  // BulkItemImportResult.allergens_set.
  allergens_set: string[];
  // Existing items whose supplier price / waste target changed.
  costs_updated?: string[];
  waste_updated?: string[];
  vat_updated?: string[];
  par_updated?: string[];
  category_updated?: string[];
  category_unknown?: string[];
}

// Backend creates any ingredient with no item_id as a brand-new Item on
// the fly (plus an ItemHolding at `location`, required) — see
// RecipeViewSet.bulk_import / _guess_base_unit. The frontend's review
// step is what makes that safe: it shows exactly which ingredient names
// have no match before the user confirms.
//
// `items`, if given, is upserted server-side FIRST, before any recipe row
// -- this is what the unified recipe+item import template sends its Items
// tab as (see Settings.tsx's parseThreeTabWorkbook / recipeImportTemplate.ts),
// so an ingredient line can match a brand-new item by name and get its
// real base_unit/category/vat/etc instead of the guess-from-unit-text
// fallback above. Omitted entirely (rather than sent as []) when there's
// nothing new to upsert, matching how `recipes` itself is always required
// but this is opt-in.
export async function bulkImportRecipes(
  accessToken: string,
  location: string,
  recipes: BulkRecipeInput[],
  items?: BulkItemInput[]
): Promise<BulkRecipeImportResult> {
  const res = await fetch(`${API_URL}/api/catalog/recipes/bulk_import/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(items && items.length > 0 ? { location, recipes, items } : { location, recipes }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const msg = (body && (body.detail || body.error)) || "Could not import these recipes.";
    throw new Error(Array.isArray(msg) ? msg.join(" ") : msg);
  }
  return res.json();
}

export async function fetchRecipe(accessToken: string, id: string): Promise<Recipe> {
  return authedFetch(`/api/catalog/recipes/${id}/`, accessToken);
}

export interface RecipePatch {
  name?: string;
  yield_qty?: string;
  yield_unit?: string;
  menu_price?: string | null;
  menu_group?: "food" | "drink";
  target_cost_pct?: string | null;
  pos_id?: string;
  menu_category?: string;
  archived?: boolean;
  // This recipe's own "may contain" (cross-contact in the kitchen).
  may_contain_allergens?: string[];
}

export async function updateRecipe(accessToken: string, id: string, patch: RecipePatch): Promise<Recipe> {
  const res = await fetch(`${API_URL}/api/catalog/recipes/${id}/`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    // Archiving a sub-recipe that other recipes still use is refused with a
    // message naming them; show it instead of a generic failure.
    const body = await res.json().catch(() => null);
    const archivedMsg = body && (Array.isArray(body.archived) ? body.archived[0] : body.archived);
    throw new Error(typeof archivedMsg === "string" && archivedMsg ? archivedMsg : "Could not save changes.");
  }
  return res.json();
}

// A copy of a recipe (ingredients, yield, price, group, category, cost
// target) named "<name> 2", "<name> 3", ... The POS ID and sales history stay
// with the original.
export async function duplicateRecipe(accessToken: string, id: string): Promise<Recipe> {
  const res = await fetch(`${API_URL}/api/catalog/recipes/${id}/duplicate/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: "{}",
  });
  if (!res.ok) throw new Error("Could not duplicate this recipe.");
  return res.json();
}

// --- Sell a bought-in item as a dish ---------------------------------------
// A lollypop bought from a supplier and sold at the counter is a dish with
// one ingredient line (the item). These two calls feed and drive the
// "Sell as a dish" pop-up.

export interface SellCandidate {
  item: string;
  name: string;
  base_unit: string;
  archived: boolean;
  // Cost of one base unit, and where it came from: a supplier price, the
  // item's own target cost, or nothing yet.
  cost: string;
  cost_source: "supplier" | "target" | "none";
  // "1" for counted units (each, bottle...), null for g / ml / kg / L where
  // the person has to say how much goes into one sale.
  default_qty: string | null;
  dish: { id: string; name: string } | null;
}

export interface SellDishInput {
  item: string;
  price: string;
  qty?: string;
  name?: string;
  menu_group?: "food" | "drink";
  menu_category?: string;
}

export interface SellItemsResult {
  created: Recipe[];
  skipped: { item: string; name: string; dish: { id: string; name: string } }[];
}

export async function fetchSellCandidates(accessToken: string, itemIds: string[]): Promise<SellCandidate[]> {
  const res = await fetch(`${API_URL}/api/catalog/recipes/sell_candidates/?items=${encodeURIComponent(itemIds.join(","))}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error("Could not check these items.");
  return res.json();
}

export async function sellItemsAsDishes(accessToken: string, dishes: SellDishInput[]): Promise<SellItemsResult> {
  const res = await fetch(`${API_URL}/api/catalog/recipes/sell_items/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ dishes }),
  });
  if (!res.ok) {
    if (res.status === 403) throw new Error("Only a manager or admin can create dishes.");
    const body = await res.json().catch(() => null);
    const detail = body && typeof body === "object" ? body.detail ?? Object.values(body)[0] : null;
    throw new Error((Array.isArray(detail) ? detail.join(" ") : detail) || "Could not create the dishes.");
  }
  return res.json();
}

export async function deleteRecipe(accessToken: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/catalog/recipes/${id}/`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error((body && (body.detail || body.error || body.message)) || "Could not delete this recipe.");
  }
}

export interface NewRecipeLineInput {
  recipe: string;
  line_type: "item" | "recipe";
  item?: string;
  sub_recipe?: string;
  qty: string;
  unit: string;
}

export async function createRecipeLine(accessToken: string, input: NewRecipeLineInput): Promise<RecipeLine> {
  const res = await fetch(`${API_URL}/api/catalog/recipe-lines/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body === "object") {
      const messages = Object.entries(body).map(
        ([field, errs]) => `${field}: ${Array.isArray(errs) ? errs.join(", ") : errs}`
      );
      throw new Error(messages.join(" · ") || "Could not add ingredient.");
    }
    throw new Error("Could not add ingredient.");
  }
  return res.json();
}

export async function updateRecipeLine(
  accessToken: string,
  lineId: string,
  patch: { qty?: string }
): Promise<RecipeLine> {
  const res = await fetch(`${API_URL}/api/catalog/recipe-lines/${lineId}/`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error((body && (body.detail || body.qty?.[0] || body.non_field_errors?.[0])) || "Could not save the ingredient.");
  }
  return res.json();
}

export async function deleteRecipeLine(accessToken: string, lineId: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/catalog/recipe-lines/${lineId}/`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error("Could not remove ingredient.");
}

export interface Category {
  id: string;
  org: string;
  name: string;
  default_vat_rate: string;
  // Items using this category, archived ones included. 0 = safe to delete.
  item_count?: number;
}

export async function fetchCategories(accessToken: string): Promise<Category[]> {
  return authedFetchAllPages<Category>("/api/catalog/categories/", accessToken);
}

// A category in use is refused by the server with a readable reason
// ("Spices is used by 3 items. Move them…"), which is shown as it comes.
export async function deleteCategory(accessToken: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/catalog/categories/${id}/`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error((body && (body.detail || body.error)) || "Could not delete this category.");
  }
}

// Deletes every category no item uses; ones in use are never touched.
export async function deleteUnusedCategories(accessToken: string): Promise<{ deleted: number; names: string[] }> {
  const res = await fetch(`${API_URL}/api/catalog/categories/delete_unused/`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error((body && (body.detail || body.error)) || "Could not delete the unused categories.");
  }
  return res.json();
}

export interface NewCategoryInput {
  name: string;
  default_vat_rate: string;
}

export async function createCategory(accessToken: string, input: NewCategoryInput): Promise<Category> {
  const res = await fetch(`${API_URL}/api/catalog/categories/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body === "object") {
      const messages = Object.entries(body).map(
        ([field, errs]) => `${field}: ${Array.isArray(errs) ? errs.join(", ") : errs}`
      );
      throw new Error(messages.join(" · ") || "Could not create category.");
    }
    throw new Error("Could not create category.");
  }
  return res.json();
}

export interface Location {
  id: string;
  org: string;
  name: string;
  timezone: string;
  // Display currency for this location's own prices/reports — see the
  // CurrencyCode/formatMoney notes above. Defaults to GBP server-side.
  currency: CurrencyCode;
  // Rent + labour + other fixed monthly costs, set by hand in Settings.
  // Only used to estimate End of day's net margin — null means net
  // margin can't be computed yet, and the report says so rather than
  // guessing zero overhead.
  monthly_overhead: string | null;
  // The same monthly overhead split into lines. The server keeps
  // monthly_overhead equal to their sum whenever any of them is saved.
  overhead_rent: string | null;
  overhead_labour: string | null;
  overhead_utilities: string | null;
  overhead_other: string | null;
  // How many days before a PurchaseOrder's expected_date the delivery
  // reminder notification (Phase 3) should first appear. Defaults to 1
  // server-side, adjustable per location in Settings.
  delivery_reminder_lead_days: number;
  // Food/drink-cost-% target this location is measured against (Reports'
  // per-dish badges, the food-cost trend line, and RecipeDetail's own
  // food-cost hero number). Defaults to "30.00" server-side -- the value
  // that was hardcoded everywhere before these fields existed.
  target_food_cost_pct: string;
  target_drink_cost_pct: string;
  // The VAT registration number typed in Settings > Locations (free text,
  // may be empty). Printed on the Purchases report; never used in a sum.
  vat_number?: string;
  // Where the venue is (optional); used later to suggest nearby suppliers.
  address?: string;
  city?: string;
  postcode?: string;
  country?: string;
}

export async function fetchLocations(accessToken: string): Promise<Location[]> {
  return authedFetchAllPages<Location>("/api/tenancy/locations/", accessToken);
}

export async function updateLocation(
  accessToken: string,
  id: string,
  patch: {
    currency?: CurrencyCode;
    monthly_overhead?: string | null;
    overhead_rent?: string | null;
    overhead_labour?: string | null;
    overhead_utilities?: string | null;
    overhead_other?: string | null;
    delivery_reminder_lead_days?: number;
    target_food_cost_pct?: string;
    target_drink_cost_pct?: string;
    vat_number?: string;
    address?: string;
    city?: string;
    postcode?: string;
    country?: string;
  }
): Promise<Location> {
  const res = await fetch(`${API_URL}/api/tenancy/locations/${id}/`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error("Could not save changes.");
  return res.json();
}

// ---------------------------------------------------------------------------
// Notifications (Phase 3) — a location's fixed recurring stock-count
// cadence, and the persisted Notification rows a daily backend job
// generates from it plus upcoming/overdue PurchaseOrder dates. See
// NotificationBell.tsx, which merges these with the still-live-computed
// reorder alert (that one has no backend model of its own, by design).
// ---------------------------------------------------------------------------

// 0=Monday..6=Sunday — matches App.tsx's own DAY_NAMES/nextDeliveryDate
// convention (and Supplier.delivery_day), reused here rather than
// reinvented.
export interface InventoryCheckSchedule {
  id: string;
  location: string;
  location_name: string;
  weekday: number;
  enabled: boolean;
}

export async function fetchInventoryCheckSchedules(accessToken: string): Promise<InventoryCheckSchedule[]> {
  return authedFetchAllPages<InventoryCheckSchedule>("/api/tenancy/inventory-check-schedules/", accessToken);
}

export async function createInventoryCheckSchedule(
  accessToken: string,
  input: { location: string; weekday: number; enabled?: boolean }
): Promise<InventoryCheckSchedule> {
  const res = await fetch(`${API_URL}/api/tenancy/inventory-check-schedules/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error("Could not save the inventory check schedule.");
  return res.json();
}

export async function updateInventoryCheckSchedule(
  accessToken: string,
  id: string,
  patch: { weekday?: number; enabled?: boolean }
): Promise<InventoryCheckSchedule> {
  const res = await fetch(`${API_URL}/api/tenancy/inventory-check-schedules/${id}/`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error("Could not save the inventory check schedule.");
  return res.json();
}

export type NotificationKind = "delivery_reminder" | "inventory_check_due";

export interface AppNotification {
  id: string;
  location: string;
  location_name: string;
  kind: NotificationKind;
  relevant_date: string;
  purchase_order: string | null;
  po_number: string | null;
  supplier_name: string | null;
  inventory_check_schedule: string | null;
}

// Read-only — rows are only ever written by the backend's daily
// generate_notifications command. Returns every notification in the org;
// NotificationBell.tsx does its own "today ± a few days" windowing on the
// result, same as NotificationCalendar.tsx already does with the full
// PurchaseOrder list rather than a server-side date-range query.
export async function fetchNotifications(accessToken: string): Promise<AppNotification[]> {
  return authedFetchAllPages<AppNotification>("/api/tenancy/notifications/", accessToken);
}

// ---------------------------------------------------------------------------
// Browser push (Phase 6) — opt-in per device via Settings' notification
// panel (see PushNotificationToggle in Settings.tsx). No vendor or
// per-message cost: this talks to the open Web Push standard through the
// browser's own PushManager, with the backend only ever storing the
// subscription and signing pushes with its own VAPID key pair (see
// apps/tenancy/push.py). See public/sw.js for the service worker that
// actually receives a push and shows it as a native OS notification.
// ---------------------------------------------------------------------------

export async function fetchVapidPublicKey(accessToken: string): Promise<string> {
  const data: { public_key: string | null } = await authedFetch("/api/tenancy/push-public-key/", accessToken);
  if (!data.public_key) throw new Error("Push notifications aren't set up on the server yet.");
  return data.public_key;
}

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export async function subscribePush(accessToken: string, subscription: PushSubscriptionInput): Promise<void> {
  const res = await fetch(`${API_URL}/api/tenancy/push-subscriptions/subscribe/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(subscription),
  });
  if (!res.ok) throw new Error("Could not save this device's push subscription.");
}

export async function unsubscribePush(accessToken: string, endpoint: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/tenancy/push-subscriptions/unsubscribe/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ endpoint }),
  });
  if (!res.ok) throw new Error("Could not disable push notifications on this device.");
}

export async function fetchMemberships(accessToken: string): Promise<Membership[]> {
  return authedFetchAllPages<Membership>("/api/tenancy/memberships/", accessToken);
}

export interface NewMemberInput {
  email: string;
  name: string;
  password?: string;
  // Send role_id (any role of the business) or, for a built-in role, just its key.
  role?: "admin" | "manager" | "finance" | "staff";
  role_id?: string;
  location: string | null;
  department: "kitchen" | "bar" | "foh" | null;
  job_title: string;
}

export async function createMember(accessToken: string, input: NewMemberInput): Promise<Membership> {
  const res = await fetch(`${API_URL}/api/tenancy/memberships/add_member/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body === "object") {
      const messages = Object.entries(body).map(
        ([field, errs]) => `${field}: ${Array.isArray(errs) ? errs.join(", ") : errs}`
      );
      throw new Error(messages.join(" · ") || "Could not add this team member.");
    }
    throw new Error("Could not add this team member.");
  }
  return res.json();
}

export interface MembershipPatch {
  role?: "admin" | "manager" | "finance" | "staff";
  role_id?: string;
  department?: "kitchen" | "bar" | "foh" | null;
  location?: string | null;
  job_title?: string;
}

export async function updateMembership(accessToken: string, id: string, patch: MembershipPatch): Promise<Membership> {
  const res = await fetch(`${API_URL}/api/tenancy/memberships/${id}/`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const first = body && typeof body === "object" ? Object.values(body)[0] : null;
    const detail = Array.isArray(first) ? first[0] : first;
    throw new Error(typeof detail === "string" && detail ? detail : "Could not update this team member.");
  }
  return res.json();
}

export async function deleteMembership(accessToken: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/tenancy/memberships/${id}/`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const msg = (body && (body.detail || body.error)) || "Could not remove this team member.";
    throw new Error(msg);
  }
}

// Self-service password change (Settings) -- requires the caller's current
// password. See apps/tenancy/viewsets.py ChangePasswordView for the
// AUTH_PASSWORD_VALIDATORS rules the new password is checked against.
export async function changePassword(
  accessToken: string,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const res = await fetch(`${API_URL}/api/tenancy/me/change-password/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body === "object") {
      const messages = Object.entries(body).map(([, errs]) => (Array.isArray(errs) ? errs.join(", ") : errs));
      throw new Error(messages.join(" · ") || "Could not change password.");
    }
    throw new Error("Could not change password.");
  }
}

// --- Purchases report (for the accountant) ----------------------------------
// Orders marked Received in a period, by received date, with totals ex VAT, VAT
// and incl. VAT. One block per currency. See apps/procurement/purchases.py.

export interface PurchasesOrder {
  id: string;
  po_number: string;
  received_date: string;
  invoice_number: string;
  supplier: string;
  supplier_id: string;
  location: string;
  location_id: string;
  lines: number;
  attachments: number;
  net: string;
  vat: string;
  gross: string;
  // The whole invoice value, and whether the order has lines at more than one
  // VAT rate (matters when the report is narrowed to some rates).
  whole_gross: string;
  split: boolean;
  missing_vat_lines: number;
}

// One purchased line, shown under its VAT group. rate is null when no rate is set.
export interface PurchasesLine {
  order_id: string;
  received_date: string;
  po_number: string;
  invoice_number: string;
  supplier: string;
  location: string;
  item: string;
  qty: string;
  unit: string;
  unit_price: string;
  rate: string | null;
  net: string;
  split: boolean;
}

// A VAT group is a rate ("20", "10", "5") or "other": 0% and a line with no rate.
export interface PurchasesRateBlock {
  rate: string;
  net: string;
  vat: string;
  gross: string;
  orders: number;
  lines: PurchasesLine[];
}

export interface PurchasesRateTotals {
  currency: string;
  net: string;
  vat: string;
  gross: string;
  lines: number;
  orders: number;
  unset_lines: number;
  unset_net: string;
}

// What a VAT group holds in the whole period, whatever is ticked on the report.
export interface PurchasesRateGroup {
  rate: string;
  totals: PurchasesRateTotals[];
}

export interface PurchasesGroup {
  currency: string;
  locations: string[];
  vat_numbers: string[];
  orders_count: number;
  net: string;
  vat: string;
  gross: string;
  by_rate: { rate: string; net: string; vat: string; gross: string }[];
  by_supplier: { supplier: string; orders: number; net: string; vat: string; gross: string }[];
  orders: PurchasesOrder[];
  lines_by_rate?: PurchasesRateBlock[]; // only when asked for (lines view, print with lines)
}

export interface PurchasesReportData {
  date_from: string;
  date_to: string;
  orders_count: number;
  rates: string[] | null; // the VAT groups the report is narrowed to, null for all
  rate_groups: PurchasesRateGroup[];
  groups: PurchasesGroup[];
  checks: {
    orders_without_invoice: number;
    orders_without_invoice_ids: string[];
    lines_without_vat: number;
    orders_with_missing_vat: number;
    orders_with_missing_vat_ids: string[];
    orders_without_photo: number;
  };
  invoice_files: { count: number; bytes: number; parts: number };
}

export interface PurchasesQuery {
  date_from: string;
  date_to: string;
  location: string; // "all" or a location id
  supplier: string; // "all" or a supplier id
  vat_rates?: string[] | null; // VAT groups to show ("20", "10", "other"); null or empty for all
}

function purchasesParams(q: PurchasesQuery, extra: Record<string, string> = {}): string {
  const p = new URLSearchParams({ date_from: q.date_from, date_to: q.date_to, ...extra });
  if (q.location && q.location !== "all") p.set("location", q.location);
  if (q.supplier && q.supplier !== "all") p.set("supplier", q.supplier);
  if (q.vat_rates && q.vat_rates.length > 0) p.set("vat_rates", q.vat_rates.join(","));
  return p.toString();
}

async function purchasesError(res: Response, fallback: string): Promise<Error> {
  if (res.status === 403) return new Error("Only an admin, manager or finance user can open the purchases report.");
  const body = await res.json().catch(() => null);
  const detail = body && typeof body === "object" ? body.detail ?? Object.values(body)[0] : null;
  return new Error((Array.isArray(detail) ? detail.join(" ") : detail) || fallback);
}

export async function fetchPurchasesReport(
  accessToken: string,
  q: PurchasesQuery,
  opts: { lines?: boolean } = {}
): Promise<PurchasesReportData> {
  const res = await fetch(`${API_URL}/api/procurement/purchase-orders/purchases_report/?${purchasesParams(q, opts.lines ? { lines: "1" } : {})}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw await purchasesError(res, "Could not load the purchases report.");
  return res.json();
}

// Downloads a file the server builds (CSV, or a ZIP of invoice photos) and hands
// it to the browser. The token goes in the header, so a plain link would not work.
export async function downloadPurchasesFile(
  accessToken: string,
  kind: "csv" | "invoices",
  q: PurchasesQuery,
  extra: Record<string, string> = {}
): Promise<void> {
  const endpoint = kind === "csv" ? "purchases_csv" : "purchases_invoices";
  const res = await fetch(`${API_URL}/api/procurement/purchase-orders/${endpoint}/?${purchasesParams(q, extra)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw await purchasesError(res, "Could not download that file.");
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? (kind === "csv" ? "purchases.csv" : "invoices.zip");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function verifyPassword(accessToken: string, password: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/tenancy/me/verify-password/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body === "object") {
      const messages = Object.entries(body).map(([, errs]) => (Array.isArray(errs) ? errs.join(", ") : errs));
      throw new Error(messages.join(" · ") || "Incorrect password.");
    }
    throw new Error("Incorrect password.");
  }
}

// Org-admin reset of a teammate's password (Team) -- mirrors createMember's
// own "admin sets a password directly" pattern. Backend scopes this to the
// admin's own org via MembershipViewSet.get_queryset().
export async function resetMemberPassword(
  accessToken: string,
  membershipId: string,
  newPassword: string
): Promise<void> {
  const res = await fetch(`${API_URL}/api/tenancy/memberships/${membershipId}/reset_password/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ new_password: newPassword }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body === "object") {
      const messages = Object.entries(body).map(([, errs]) => (Array.isArray(errs) ? errs.join(", ") : errs));
      throw new Error(messages.join(" · ") || "Could not reset this password.");
    }
    throw new Error("Could not reset this password.");
  }
}

export async function fetchItem(accessToken: string, id: string): Promise<CatalogItem> {
  return authedFetch(`/api/catalog/items/${id}/`, accessToken);
}

export interface ItemPatch {
  name?: string;
  sku?: string;
  category?: string | null;
  vat_rate?: string | null;
  base_unit?: string;
  default_supplier?: string | null;
  target_waste_pct?: string | null;
  target_cost?: string | null;
  allergens?: string[];
  archived?: boolean;
}

async function postJson<T>(path: string, accessToken: string, body: unknown, failure: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(failure);
  return res.json();
}

// A person confirms an item's allergens. Omit a list to leave it as it is;
// both empty is the explicit "reviewed, no allergens".
export async function reviewItemAllergens(
  accessToken: string,
  id: string,
  body: { allergens?: string[]; may_contain_allergens?: string[] }
): Promise<CatalogItem> {
  return postJson(`/api/catalog/items/${id}/review/`, accessToken, body, "Could not confirm the allergens.");
}

// Confirm many items at once (the review screen). An entry with only an id
// confirms the item as it currently stands. All or nothing server-side.
export async function bulkReviewItems(
  accessToken: string,
  reviews: { id: string; allergens?: string[]; may_contain_allergens?: string[] }[]
): Promise<CatalogItem[]> {
  const res = await postJson<{ items: CatalogItem[] }>(
    "/api/catalog/items/bulk_review/",
    accessToken,
    { reviews },
    "Could not confirm those items."
  );
  return res.items;
}

export async function resolveAllergenSuggestion(
  accessToken: string,
  id: string,
  suggestion: string,
  decision: "accept" | "dismiss"
): Promise<CatalogItem> {
  return postJson(
    `/api/catalog/items/${id}/resolve_suggestion/`,
    accessToken,
    { suggestion, decision },
    "Could not update that suggestion."
  );
}

export interface SuggestAllergensResult {
  items: number;
  items_changed: number;
  tags_added: number;
  suggestions: number;
  // Present only when the business has the AI allergen check (Layer).
  ai?: { checked: number; suggestions: number; capped: boolean; failed: boolean; left: number } | null;
}

// One sentence about the AI part of a "check my items" run, or "" when the
// business does not have the AI allergen check.
export function aiAllergenSentence(ai: SuggestAllergensResult["ai"]): string {
  if (!ai) return "";
  if (ai.failed) return " SAWIS could not finish checking just now, so press the button again in a minute.";
  const found = `SAWIS looked at ${ai.checked} more name${ai.checked === 1 ? "" : "s"} and suggested ${ai.suggestions} allergen${ai.suggestions === 1 ? "" : "s"}.`;
  const more = ai.capped
    ? " This month's limit is reached, so the rest wait until next month."
    : ai.left > 0
      ? ` ${ai.left} more are still waiting; press the button again.`
      : "";
  return ` ${found}${more}`;
}

// Runs the word list over every item in the organisation. Adds tags only
// to items nobody has confirmed; everything else becomes a suggestion.
export async function runAllergenWordList(accessToken: string): Promise<SuggestAllergensResult> {
  return postJson("/api/catalog/items/suggest_allergens/", accessToken, {}, "Could not check your items.");
}

export async function updateItem(accessToken: string, id: string, patch: ItemPatch): Promise<CatalogItem> {
  const res = await fetch(`${API_URL}/api/catalog/items/${id}/`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error("Could not save changes.");
  return res.json();
}

async function stockUnitError(res: Response): Promise<Error> {
  // Show the server's own message ("Say how many g are in one bag", "already
  // has a stock unit called ...") instead of a generic failure.
  const body = await res.json().catch(() => null);
  const first = body && typeof body === "object" ? Object.values(body)[0] : null;
  const msg = Array.isArray(first) ? first[0] : first;
  return new Error(typeof msg === "string" && msg ? msg : "Could not save the stock unit.");
}

export async function createItemStockUnit(
  accessToken: string,
  input: { item: string; name: string; qty: string }
): Promise<ItemStockUnit> {
  const res = await fetch(`${API_URL}/api/catalog/item-stock-units/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await stockUnitError(res);
  return res.json();
}

export async function updateItemStockUnit(
  accessToken: string,
  id: string,
  patch: { name?: string; qty?: string }
): Promise<ItemStockUnit> {
  const res = await fetch(`${API_URL}/api/catalog/item-stock-units/${id}/`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw await stockUnitError(res);
  return res.json();
}

export async function deleteItemStockUnit(accessToken: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/catalog/item-stock-units/${id}/`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error("Could not remove the stock unit.");
}

export interface NewHoldingInput {
  item: string;
  location: string;
  department: string;
  par_level: string;
}

export async function createItemHolding(accessToken: string, input: NewHoldingInput): Promise<ItemHolding> {
  const res = await fetch(`${API_URL}/api/catalog/item-holdings/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body === "object") {
      const messages = Object.entries(body).map(
        ([field, errs]) => `${field}: ${Array.isArray(errs) ? errs.join(", ") : errs}`
      );
      throw new Error(messages.join(" · ") || "Could not add holding.");
    }
    throw new Error("Could not add holding.");
  }
  return res.json();
}

export async function updateItemHolding(
  accessToken: string,
  id: string,
  patch: { par_level?: string }
): Promise<ItemHolding> {
  const res = await fetch(`${API_URL}/api/catalog/item-holdings/${id}/`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error("Could not save par level.");
  return res.json();
}

async function placementError(res: Response, fallback: string): Promise<Error> {
  const body = await res.json().catch(() => null);
  const first =
    body && typeof body === "object"
      ? Object.values(body as Record<string, unknown>).flatMap((v) => (Array.isArray(v) ? v : [v]))[0]
      : null;
  return new Error(typeof first === "string" && first ? first : fallback);
}

export async function createHoldingSection(
  accessToken: string,
  input: { holding: string; section: string; stock_unit?: string | null; max_qty?: string | null }
): Promise<HoldingSectionRow> {
  const res = await fetch(`${API_URL}/api/catalog/holding-sections/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await placementError(res, "Could not add the item to that section.");
  return res.json();
}

export async function updateHoldingSection(
  accessToken: string,
  id: string,
  patch: { stock_unit?: string | null; max_qty?: string | null }
): Promise<HoldingSectionRow> {
  const res = await fetch(`${API_URL}/api/catalog/holding-sections/${id}/`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw await placementError(res, "Could not save that section's settings.");
  return res.json();
}

export async function deleteHoldingSection(accessToken: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/catalog/holding-sections/${id}/`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error("Could not take the item out of that section.");
}

export async function deleteItemHolding(accessToken: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/catalog/item-holdings/${id}/`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error("Could not remove holding.");
}

export async function deleteItem(accessToken: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/catalog/items/${id}/`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const msg =
      (body && (body.detail || body.error || body.message)) ||
      "Could not delete this item — it may already have recorded stock activity.";
    throw new Error(msg);
  }
}

export async function fetchOnHand(
  accessToken: string,
  itemId: string,
  locationId: string,
  department: string
): Promise<number> {
  const data = await authedFetch(
    `/api/ledger/stock-movements/on_hand/?item=${itemId}&location=${locationId}&department=${department}`,
    accessToken
  );
  return Number(data.on_hand) || 0;
}

export interface WasteTrendPoint {
  label: string;
  actual_waste_pct: number | null;
}

export interface ItemWasteStats {
  item: string;
  target_waste_pct: string | null;
  actual_waste_pct: number | null;
  waste_qty: string;
  used_qty: string;
  window_days: number;
  // "ok" | "over" | "no_target" | "no_data"
  status: string;
  trend: WasteTrendPoint[];
}

// location omitted aggregates the item's waste rate across every
// location -- see StockMovementViewSet.waste_stats' own docstring.
export async function fetchItemWasteStats(
  accessToken: string,
  itemId: string,
  locationId?: string
): Promise<ItemWasteStats> {
  const q = locationId ? `&location=${locationId}` : "";
  return authedFetch(`/api/ledger/stock-movements/waste_stats/?item=${itemId}${q}`, accessToken);
}

export interface Supplier {
  id: string;
  org: string;
  name: string;
  contact_email: string | null;
  contact_phone: string;
  // The supplier's VAT number as printed on its invoices -- lets a scan
  // recognise the supplier even when the name was misread.
  vat_number: string;
  delivery_day: number | null;
  min_order_value: string | null;
  // On: an order below min_order_value cannot be sent. Off (default): the
  // user is warned and may send anyway.
  block_below_min: boolean;
  notes: string;
  archived: boolean;
  // Where the supplier is and what it sells (all optional; kept for a future supplier directory).
  address: string;
  city: string;
  postcode: string;
  country: string;
  website: string;
  categories: string[];
}

// How much of each supplier's uploaded price list is linked to your items.
export interface PriceListInfo {
  total: number;
  linked: number;
  // Lines waiting for a manager's "price check" (see PriceListCheck).
  checks?: number;
  // Items received from this supplier that no list line covers.
  delivered: number;
  delivered_newest: string | null;
  delivered_stale: number;
}

export async function fetchPriceListOverview(
  accessToken: string
): Promise<(PriceListInfo & { supplier: string })[]> {
  const res = await fetch(`${API_URL}/api/catalog/suppliers/price_list_overview/`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error("Could not load the price list overview.");
  return res.json();
}

export async function fetchSuppliers(accessToken: string): Promise<Supplier[]> {
  return authedFetchAllPages<Supplier>("/api/catalog/suppliers/", accessToken);
}

export interface NewSupplierInput {
  name: string;
  contact_email: string | null;
  contact_phone?: string;
  delivery_day?: number | null;
  min_order_value?: string | null;
  notes?: string;
}

export async function createSupplier(accessToken: string, input: NewSupplierInput): Promise<Supplier> {
  const res = await fetch(`${API_URL}/api/catalog/suppliers/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body === "object") {
      const messages = Object.entries(body).map(
        ([field, errs]) => `${field}: ${Array.isArray(errs) ? errs.join(", ") : errs}`
      );
      throw new Error(messages.join(" · ") || "Could not create supplier.");
    }
    throw new Error("Could not create supplier.");
  }
  return res.json();
}

export async function updateSupplier(
  accessToken: string,
  id: string,
  patch: {
    name?: string;
    contact_email?: string | null;
    contact_phone?: string;
    vat_number?: string;
    delivery_day?: number | null;
    min_order_value?: string | null;
    block_below_min?: boolean;
    notes?: string;
    archived?: boolean;
    address?: string;
    city?: string;
    postcode?: string;
    country?: string;
    website?: string;
    categories?: string[];
  }
): Promise<Supplier> {
  const res = await fetch(`${API_URL}/api/catalog/suppliers/${id}/`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error("Could not save changes.");
  return res.json();
}

export interface SupplierItemRow {
  id: string;
  supplier: string;
  raw_name: string;
  unit: string;
  price: string;
  // How many of the eventually-linked Item's base_unit one `unit` above
  // actually contains (e.g. "1000" when unit="kg" and the item is costed
  // in grams). Defaults to "1" server-side ("no conversion") for rows that
  // never set it, so this is always present even from an import that
  // predates the field.
  base_qty_per_unit: string;
  imported_at: string;
}

export async function fetchSupplierItems(accessToken: string): Promise<SupplierItemRow[]> {
  return authedFetchAllPages<SupplierItemRow>("/api/catalog/supplier-items/", accessToken);
}

export interface NewSupplierItemInput {
  supplier: string;
  raw_name: string;
  unit: string;
  price: string;
  base_qty_per_unit?: string;
}

export async function createSupplierItem(
  accessToken: string,
  input: NewSupplierItemInput
): Promise<SupplierItemRow> {
  const res = await fetch(`${API_URL}/api/catalog/supplier-items/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(`Could not store "${input.raw_name}".`);
  return res.json();
}

export interface BulkImportSupplierItemsInput {
  supplier: string;
  // accept: the person already decided, in the import review, to use this row's unit / pack /
  // price on an already-linked line. Without it such a change is held as a price check.
  rows: {
    name: string;
    unit: string;
    price: string;
    base_qty_per_unit?: string;
    accept?: boolean;
    // Details printed on the supplier's list, when the AI reader found them.
    article_no?: string;
    pack?: string;
    vat_percent?: number | null;
    category?: string;
  }[];
  // A record of the upload (kept for the supplier directory groundwork).
  upload?: PriceListUploadInput;
}

export interface PriceListUploadInput {
  method: "template" | "ai_sheet" | "ai_pdf";
  file_name: string;
  content_type?: string;
  size_bytes?: number;
  currency?: string;
  valid_from?: string;
}

export interface BulkImportSupplierItemsResult {
  created: SupplierItemRow[];
  updated: SupplierItemRow[];
  // Names of Items whose already-confirmed ItemSupplier link got its
  // unit_price refreshed to match a row that updated an existing raw
  // catalogue line — see SupplierItemViewSet.bulk_import. Without this,
  // a re-import only ever touched the background catalogue table, never
  // the price an already-linked item actually costs against.
  linked_prices_synced: string[];
  // Names of linked Items whose price was NOT refreshed because the line's unit
  // changed and the file gave no pack size: they need re-linking by a person.
  linked_prices_skipped?: string[];
  // Lines held for a price check: the unit, pack size or price changed on a line that is
  // already linked, so nothing was applied and the items keep their current cost.
  held?: { id: string; raw_name: string; reason: PriceCheckReason; items: string[] }[];
  // Id of the upload record, when the page sent one: the original file is attached to it.
  upload?: string | null;
}

// Keeps the original price list file with its upload record. Best effort: the import is already
// saved, so a failure here is ignored by the caller.
export async function attachPriceListFile(accessToken: string, uploadId: string, file: File): Promise<void> {
  const body = new FormData();
  body.append("file", file);
  const res = await fetch(`${API_URL}/api/catalog/price-list-uploads/${uploadId}/file/`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body,
  });
  if (!res.ok) throw new Error("The original file could not be kept.");
}

// Upserts by (supplier, raw_name) on the backend instead of one create-only
// POST per row — re-importing a supplier's catalogue with updated prices
// now refreshes the existing lines rather than piling up duplicates. See
// SupplierItemViewSet.bulk_import.
// A supplier's PDF price list, read by the AI reader. Stores nothing: the rows
// come back for the person to check, then go through bulkImportSupplierItems.
export interface PdfPriceRow {
  article_no: string;
  name: string;
  unit: string;
  pack: string;
  price: string;
  vat_percent: number | null;
  category: string;
  // The unit as it goes in the price list, e.g. "case (6 x 3 kg)".
  import_unit: string;
}
export interface PdfPriceList {
  rows: PdfPriceRow[];
  currency: string;
  valid_from: string;
  truncated: boolean;
}
export async function readPriceListPdf(accessToken: string, file: File): Promise<PdfPriceList> {
  const body = new FormData();
  body.append("file", file);
  const res = await fetch(`${API_URL}/api/catalog/suppliers/read_price_list_pdf/`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body,
  });
  if (!res.ok) {
    const j = await res.json().catch(() => null);
    throw new Error((j && typeof j.detail === "string" && j.detail) || "Could not read that PDF.");
  }
  return res.json();
}

// An Excel or CSV list that does not follow the template: the page sends the
// sheet's text, the AI reads it, and the same check window opens as for a PDF.
export async function readPriceListSheet(accessToken: string, text: string): Promise<PdfPriceList> {
  const res = await fetch(`${API_URL}/api/catalog/suppliers/read_price_list_sheet/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) {
    const j = await res.json().catch(() => null);
    throw new Error((j && typeof j.detail === "string" && j.detail) || "Could not read that file.");
  }
  return res.json();
}

export async function bulkImportSupplierItems(
  accessToken: string,
  input: BulkImportSupplierItemsInput
): Promise<BulkImportSupplierItemsResult> {
  const res = await fetch(`${API_URL}/api/catalog/supplier-items/bulk_import/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body === "object") {
      const messages = Object.entries(body).map(
        ([field, errs]) => `${field}: ${Array.isArray(errs) ? errs.join(", ") : errs}`
      );
      throw new Error(messages.join(" · ") || "Could not import the catalogue.");
    }
    throw new Error("Could not import the catalogue.");
  }
  return res.json();
}

export interface ItemSupplierRow {
  id: string;
  item: string;
  supplier: string;
  supplier_name: string;
  // ALWAYS a true price per the item's own base_unit -- see
  // apps/catalog/models.py ItemSupplier.unit_price. Never the supplier's
  // raw per-pack/per-kg price; that's supplier_unit_price below.
  unit_price: string;
  // The unit/pack as the supplier actually sells it (e.g. "kg", "case") --
  // blank means "same as the item's base_unit, no conversion on file".
  // Display-only; unit_price above is always the source of truth for cost.
  supplier_unit: string;
  // The raw price as actually invoiced, per supplier_unit -- null when
  // supplier_unit is blank/unknown. Shown alongside unit_price so the user
  // sees their own supplier's price, not just our converted figure.
  supplier_unit_price: string | null;
  // Remembered from the last time this item was received from this
  // supplier with a VAT rate actually recorded on the line -- see
  // apps/catalog/models.py ItemSupplier.vat_rate. Same fraction
  // convention as POLine.vat_rate (e.g. "0.2000" for 20%). null means
  // nothing's been taught yet for this pair; callers fall back to the
  // item's own effective_vat_rate.
  vat_rate: string | null;
  min_order_qty: string | null;
  last_ordered_at: string | null;
  matched_from: string | null;
  // The last time something happened on this link (a delivery, a price list update, or a
  // person confirming/editing the price), and whether that is within the business's
  // "fresh days" setting. A link that is not fresh is "resting": kept, but left out of
  // costing while another supplier of the item is fresh.
  last_activity?: string | null;
  price_fresh?: boolean;
  // The SUPPLIER's own product code for this item -- distinct from
  // Item.sku (our own internal code). A lookup aid only, never required.
  supplier_sku: string;
}

export async function fetchItemSuppliers(accessToken: string): Promise<ItemSupplierRow[]> {
  return authedFetchAllPages<ItemSupplierRow>("/api/catalog/item-suppliers/", accessToken);
}

// A remembered "this OCR line means this Item" match from a past Scan
// receipt (see apps/catalog/models.py ItemReceiptAlias) -- read-only,
// only ever written server-side by PurchaseOrderViewSet.receive.
// Consulted client-side in handleScanFileSelected (findKnownItemAlias)
// the same way ItemSupplierRow above is for pack/unit memory, since
// ScanReceiptView itself never touches the database.
export interface ItemReceiptAliasRow {
  id: string;
  description_key: string;
  item: string;
}

export async function fetchItemReceiptAliases(accessToken: string): Promise<ItemReceiptAliasRow[]> {
  return authedFetchAllPages<ItemReceiptAliasRow>("/api/catalog/item-receipt-aliases/", accessToken);
}

export interface NewItemSupplierInput {
  item: string;
  supplier: string;
  unit_price: string;
  supplier_unit?: string;
  supplier_unit_price?: string;
  matched_from?: string;
}

export async function createItemSupplier(
  accessToken: string,
  input: NewItemSupplierInput
): Promise<ItemSupplierRow> {
  const res = await fetch(`${API_URL}/api/catalog/item-suppliers/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body === "object") {
      const messages = Object.entries(body).map(
        ([field, errs]) => `${field}: ${Array.isArray(errs) ? errs.join(", ") : errs}`
      );
      throw new Error(messages.join(" · ") || "Could not link supplier.");
    }
    throw new Error("Could not link supplier.");
  }
  return res.json();
}

export async function updateItemSupplier(
  accessToken: string,
  id: string,
  patch: {
    supplier_sku?: string;
    unit_price?: string;
    supplier_unit?: string;
    supplier_unit_price?: string | null;
    min_order_qty?: string | null;
    matched_from?: string | null;
  }
): Promise<ItemSupplierRow> {
  const res = await fetch(`${API_URL}/api/catalog/item-suppliers/${id}/`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error("Could not save changes.");
  return res.json();
}

// ---- Supplier price list (the uploaded catalogue, line by line) ----

export interface PriceListLink {
  id: string; // the ItemSupplier link
  item: string;
  item_name: string;
  base_unit: string;
  unit_price: string; // per the item's base unit
  // True when SAWIS matched an existing link to this line by name rather
  // than because the link was made from this line.
  inferred: boolean;
}

export type PriceCheckReason = "unit" | "pack" | "price";

// What the newest list said on a line that is linked to items, held until a manager or admin
// chooses to use it or keep the current unit and price.
export interface PriceListCheck {
  reason: PriceCheckReason;
  unit: string;
  price: string;
  // How much one unit holds in the item's own unit, when the list said so.
  pack: string | null;
  at: string | null;
}

export interface PriceListLine {
  id: string;
  raw_name: string;
  unit: string;
  price: string;
  base_qty_per_unit: string;
  imported_at: string;
  check: PriceListCheck | null;
  link: PriceListLink | null;
  last_invoiced: { price: string; unit: string; date: string; direction: "up" | "down" | "same" } | null;
}

// An item you have received from this supplier that no uploaded list line covers.
export interface PriceListDelivery {
  id: string; // the ItemSupplier link
  item: string;
  item_name: string;
  base_unit: string;
  unit: string; // the unit it was last invoiced in
  price: string; // per that unit, as last invoiced
  per_base: string; // per the item's base unit
  date: string; // the day that delivery was received
}

export interface SupplierPriceList {
  supplier: string;
  last_upload: string | null;
  total: number;
  linked: number;
  checks: number;
  stale: number;
  delivered: number;
  delivered_stale: number;
  delivered_newest: string | null;
  lines: PriceListLine[];
  deliveries: PriceListDelivery[];
}

async function priceListError(res: Response, fallback: string): Promise<Error> {
  const body = await res.json().catch(() => null);
  if (body && typeof body === "object") {
    const first = Object.values(body)[0];
    const msg = Array.isArray(first) ? first[0] : first;
    if (typeof msg === "string" && msg) return new Error(msg);
  }
  return new Error(fallback);
}

// summaryOnly asks for the counts without the lines (a PO screen's headline).
export async function fetchSupplierPriceList(
  accessToken: string,
  supplierId: string,
  summaryOnly = false
): Promise<SupplierPriceList> {
  const res = await fetch(`${API_URL}/api/catalog/suppliers/${supplierId}/price_list/${summaryOnly ? "?summary=1" : ""}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw await priceListError(res, "Could not load this supplier's price list.");
  return res.json();
}

export async function linkPriceListLine(
  accessToken: string,
  supplierId: string,
  input: { line: string; item: string; qty_per_unit?: string; replace_link?: string }
): Promise<PriceListLine> {
  const res = await fetch(`${API_URL}/api/catalog/suppliers/${supplierId}/link_line/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await priceListError(res, "Could not link this line.");
  return res.json();
}

// Everything waiting for a price check, across suppliers (End of day -> Actions).
export interface PriceCheckRow {
  id: string;
  supplier: string;
  supplier_name: string;
  raw_name: string;
  reason: PriceCheckReason;
  items: { id: string; name: string; base_unit: string }[];
  current: { unit: string; price: string; pack: string };
  proposed: { unit: string; price: string; pack: string | null };
  checked_at: string | null;
}

export async function fetchPriceChecks(accessToken: string): Promise<PriceCheckRow[]> {
  const res = await fetch(`${API_URL}/api/catalog/supplier-items/checks/`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error("Could not load the price checks.");
  return res.json();
}

// "Use the new list": apply what the newest list said. qty is how much one unit holds in the
// item's own unit, needed when the unit changed (or the person says the size changed).
export async function applyPriceCheckNew(accessToken: string, lineId: string, qty?: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/catalog/supplier-items/${lineId}/check/use/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(qty ? { base_qty_per_unit: qty } : {}),
  });
  if (!res.ok) throw await priceListError(res, "Could not use the new list.");
}

// "Keep current": the saved unit and price are right; closes the check.
export async function keepPriceCheckCurrent(accessToken: string, lineId: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/catalog/supplier-items/${lineId}/check/keep/`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw await priceListError(res, "Could not keep the current price.");
}

// "This price is still right": counts as activity, so a resting supplier is used again.
export async function confirmItemSupplier(accessToken: string, id: string): Promise<ItemSupplierRow> {
  const res = await fetch(`${API_URL}/api/catalog/item-suppliers/${id}/confirm/`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error("Could not confirm this price.");
  return res.json();
}

// Days a supplier can go without a delivery or price update before it is left out of costing.
export async function updateSupplierFreshDays(accessToken: string, orgId: string, days: number): Promise<number> {
  const res = await fetch(`${API_URL}/api/tenancy/organizations/${orgId}/`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ supplier_price_fresh_days: days }),
  });
  if (!res.ok) {
    let msg = "Could not save that.";
    try {
      const body = await res.json();
      const first = Array.isArray(body?.supplier_price_fresh_days) ? body.supplier_price_fresh_days[0] : null;
      if (first) msg = String(first);
    } catch {
      /* keep the generic message */
    }
    throw new Error(msg);
  }
  return (await res.json()).supplier_price_fresh_days as number;
}

// "You bought X from B three times in a row. Make B the default?" Ask first, never automatic.
export interface DefaultSuggestion {
  item: string;
  item_name: string;
  base_unit: string;
  supplier: string;
  supplier_name: string;
  current_default: string;
  current_default_name: string;
  count: number;
  dates: string[];
  price_now: string | null;
  price_new: string | null;
  recipes: number;
}

export async function fetchDefaultSuggestions(accessToken: string): Promise<DefaultSuggestion[]> {
  const res = await fetch(`${API_URL}/api/catalog/items/default-suggestions/`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error("Could not load supplier suggestions.");
  const body = await res.json();
  return Array.isArray(body) ? body : body.results ?? [];
}

// accept = make it the default; later = ask again after the next order from that supplier; keep = stop asking for this item.
export async function answerDefaultSuggestion(
  accessToken: string,
  itemId: string,
  action: "accept" | "later" | "keep",
): Promise<void> {
  const res = await fetch(`${API_URL}/api/catalog/items/${itemId}/default-suggestion/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ action }),
  });
  if (res.status === 409) throw new Error("This question is already answered. Refresh to see the latest.");
  if (!res.ok) throw new Error("Could not save your answer.");
}

// How many orders in a row from one supplier before we ask. 0 turns the question off.
export async function updateDefaultAskAfter(accessToken: string, orgId: string, n: number): Promise<number> {
  const res = await fetch(`${API_URL}/api/tenancy/organizations/${orgId}/`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ default_supplier_ask_after: n }),
  });
  if (!res.ok) throw new Error("Could not save that.");
  return (await res.json()).default_supplier_ask_after as number;
}

// AI name matching: for names that memory and our own rules could not match, the AI suggests which
// of our items (or dishes) each one means. Suggestions only; a person confirms.
export interface AiMatch {
  name: string;
  id: string | null;
  confidence?: "high" | "medium" | "low";
  reason?: string;
}

export async function aiMatchNames(
  accessToken: string,
  kind: "items" | "dishes",
  names: string[],
  onlyIds?: string[],
): Promise<{ matches: AiMatch[]; capped: boolean; remaining: number | null }> {
  const res = await fetch(`${API_URL}/api/catalog/ai-match/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ kind, names, ...(onlyIds ? { only_ids: onlyIds } : {}) }),
  });
  if (res.status === 503) throw new AiMatchOff();
  if (!res.ok) throw new Error("Could not ask SAWIS.");
  return res.json();
}

// The server has no AI model set up: the screens stop asking and keep the usual "Did you mean".
export class AiMatchOff extends Error {}

export async function deleteItemSupplier(accessToken: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/catalog/item-suppliers/${id}/`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw await priceListError(res, "Could not remove this link.");
}

export interface POLineRow {
  id: string;
  po: string;
  item: string;
  item_name: string;
  department: "kitchen" | "bar" | "foh";
  qty: string;
  unit_price: string;
  received_qty: string | null;
  received_unit_price: string | null;
  // As-invoiced unit/qty, frozen on this line at receive time (e.g. "L" /
  // "1" even though qty/received_qty above are always the true, converted
  // per-item.base_unit figures) -- blank/null whenever no conversion was
  // needed. See PurchaseOrderViewSet.receive / the supplier unit/pack
  // conversion feature.
  supplier_unit: string;
  supplier_qty: string | null;
  // Optional per-line override of the matched item's own VAT rate (same
  // shape as CatalogItem.vat_rate vs. effective_vat_rate) -- null means
  // "use the item's own effective_vat_rate", which effective_vat_rate
  // below already resolves server-side so the frontend never has to
  // duplicate that fallback.
  vat_rate: string | null;
  effective_vat_rate: string | null;
  line_total: string;
}

export interface PurchaseOrder {
  id: string;
  location: string;
  location_name: string;
  supplier: string;
  supplier_name: string;
  status: "draft" | "awaiting" | "sent" | "received" | "amended";
  expected_date: string | null;
  received_date: string | null;
  // Our own reference (e.g. "PO-0007"), generated server-side at creation --
  // never blank for a new PO, though an older PO created before this field
  // existed can be "".
  po_number: string;
  // The supplier's own invoice/receipt number -- unknown until the delivery
  // arrives, so null until then (set by hand, or picked up from a scan).
  invoice_number: string | null;
  created_by: string;
  lines: POLineRow[];
  total: string;
  // Sum of every line's line_total with its own effective_vat_rate
  // applied -- see PurchaseOrderSerializer.get_total_with_vat. total
  // above stays ex-VAT (qty * unit_price only), matching every
  // POLine.line_total.
  total_with_vat: string;
  attachments: POAttachmentRow[];
}

// A photo/document tied to this PO -- the receipt/invoice image a Scan
// receipt or Scan delivery scan was taken from, or something attached by
// hand. The file itself lives in S3 server-side; the frontend only ever
// sees this metadata plus a short-lived download URL fetched on demand
// (see fetchPOAttachmentDownloadUrl) -- never a direct, permanent link,
// since the bucket holding suppliers' invoices is private.
export interface POAttachmentRow {
  id: string;
  po: string;
  original_filename: string;
  content_type: string;
  size_bytes: number;
  source: "scan_receipt" | "scan_delivery" | "manual";
  uploaded_by: string;
  uploaded_by_name: string;
  created_at: string;
}

export async function uploadPOAttachment(
  accessToken: string,
  poId: string,
  file: File,
  source: POAttachmentRow["source"]
): Promise<POAttachmentRow> {
  const formData = new FormData();
  formData.append("file", await shrinkImage(file));
  formData.append("source", source);
  const res = await fetch(`${API_URL}/api/procurement/purchase-orders/${poId}/attachments/`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: formData,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error((body && typeof body === "object" && body.detail) || "Could not attach that file.");
  }
  return res.json();
}

export async function fetchPOAttachmentDownloadUrl(accessToken: string, attachmentId: string): Promise<string> {
  const res = await fetch(`${API_URL}/api/procurement/po-attachments/${attachmentId}/download/`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error((body && typeof body === "object" && body.detail) || "Could not open that file.");
  }
  const data = await res.json();
  return data.url;
}

export async function deletePOAttachment(accessToken: string, attachmentId: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/procurement/po-attachments/${attachmentId}/`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error((body && typeof body === "object" && body.detail) || "Could not remove that attachment.");
  }
}

export async function fetchPurchaseOrders(accessToken: string): Promise<PurchaseOrder[]> {
  return authedFetchAllPages<PurchaseOrder>("/api/procurement/purchase-orders/", accessToken);
}

export async function fetchPurchaseOrder(accessToken: string, id: string): Promise<PurchaseOrder> {
  return authedFetch(`/api/procurement/purchase-orders/${id}/`, accessToken);
}

export interface NewPOInput {
  location: string;
  supplier: string;
  expected_date?: string | null;
}

export async function createPurchaseOrder(accessToken: string, input: NewPOInput): Promise<PurchaseOrder> {
  const res = await fetch(`${API_URL}/api/procurement/purchase-orders/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body === "object") {
      const messages = Object.entries(body).map(
        ([field, errs]) => `${field}: ${Array.isArray(errs) ? errs.join(", ") : errs}`
      );
      throw new Error(messages.join(" · ") || "Could not create purchase order.");
    }
    throw new Error("Could not create purchase order.");
  }
  return res.json();
}

export interface POPatch {
  status?: PurchaseOrder["status"];
  expected_date?: string | null;
  received_date?: string | null;
  invoice_number?: string | null;
  // Only actually accepted by the API while the order is still a draft --
  // see PurchaseOrderSerializer.validate_po_number on the backend.
  po_number?: string;
}

export async function updatePurchaseOrder(
  accessToken: string,
  id: string,
  patch: POPatch
): Promise<PurchaseOrder> {
  const res = await fetch(`${API_URL}/api/procurement/purchase-orders/${id}/`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error("Could not save changes.");
  return res.json();
}

// Admin-only, and only while the order is still a draft -- enforced
// server-side (PurchaseOrderViewSet.perform_destroy), this is just the
// matching client call. A sent/received/amended order can't be deleted
// this way; see ProcurementDetail's "Delete draft" button, which only
// ever shows for a draft PO.
export async function deletePurchaseOrder(accessToken: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/procurement/purchase-orders/${id}/`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const msg = (body && (body.detail || body.error || body.message)) || "Could not delete this purchase order.";
    throw new Error(msg);
  }
}

// Admin-only, and only for a Received order (PurchaseOrderViewSet.reopen)
// -- reverses the stock movements the original receive posted, clears
// each line's received data, and drops the PO back to Draft so lines
// unlock for editing and it can be corrected and re-received.
export async function reopenPurchaseOrder(accessToken: string, id: string): Promise<PurchaseOrder> {
  const res = await fetch(`${API_URL}/api/procurement/purchase-orders/${id}/reopen/`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const msg = (body && (body.detail || body.error || body.message)) || "Could not reopen this purchase order.";
    throw new Error(Array.isArray(msg) ? msg.join(" ") : msg);
  }
  return res.json();
}

export interface NewPOLineInput {
  po: string;
  item: string;
  department: "kitchen" | "bar" | "foh";
  qty: string;
  unit_price: string;
  // Freezes the as-invoiced unit/qty directly onto this POLine, same as
  // PurchaseOrderViewSet.receive's own per-line override does for a
  // received line -- POLineSerializer already accepts both as plain
  // writable fields (see apps/procurement/serializers.py), so no backend
  // change was needed to also set them at line-creation time. Omit both
  // (don't send empty strings) when qty/unit_price above are already in
  // the item's own base_unit -- see ProcurementDetail.tsx's "Different pack
  // or unit?" control.
  supplier_unit?: string;
  supplier_qty?: string;
  // Omit to fall back to the matched item's own effective_vat_rate --
  // only sent when the user has actually typed a VAT % on the add-line
  // form or the Scan receipt review row (see ScanRow.vatPct in App.tsx).
  vat_rate?: string | null;
}

export async function createPOLine(accessToken: string, input: NewPOLineInput): Promise<POLineRow> {
  const res = await fetch(`${API_URL}/api/procurement/po-lines/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body === "object") {
      const messages = Object.entries(body).map(
        ([field, errs]) => `${field}: ${Array.isArray(errs) ? errs.join(", ") : errs}`
      );
      throw new Error(messages.join(" · ") || "Could not add line.");
    }
    throw new Error("Could not add line.");
  }
  return res.json();
}

export interface ScannedReceiptLineItem {
  description: string;
  quantity: string | null;
  unit_price: string | null;
  confidence: number | null;
  // The line total as printed on the invoice.
  line_total?: string | null;
  // Set only when the quantity was corrected from the line total: what the
  // scan first read. `quantity` above is then the corrected figure.
  quantity_read?: string | null;
  // The unit printed beside the quantity ("pkg"), when one could be found.
  unit?: string | null;
  // Everything the scan read on this line, for the "What the scan read" panel.
  fields?: { type: string; value: string }[];
}

// One labelled field from the page (supplier address, phone, website, tax
// numbers, the customer block...).
export interface ScanSummaryField {
  type: string;
  label: string;
  value: string;
  confidence: number | null;
}

export interface ScannedReceipt {
  vendor_name: string | null;
  vendor_confidence: number | null;
  date: string | null;
  date_confidence: number | null;
  total: string | null;
  total_confidence: number | null;
  // A supplier sometimes prints OUR purchase order number back onto their
  // invoice/delivery note -- used client-side to suggest matching an
  // existing sent/awaiting PO instead of always creating a new one.
  po_number: string | null;
  po_number_confidence: number | null;
  // The supplier's OWN invoice/receipt number -- separate from po_number
  // above (that's ours, this is theirs).
  invoice_number: string | null;
  invoice_number_confidence: number | null;
  summary_fields?: ScanSummaryField[];
  line_items: ScannedReceiptLineItem[];
}

// Names this business appears under on its own invoices; never offered as
// the supplier by a scan.
export interface OwnBusinessName {
  id: string;
  name: string;
}

export async function fetchOwnBusinessNames(accessToken: string): Promise<OwnBusinessName[]> {
  return authedFetchAllPages<OwnBusinessName>("/api/procurement/own-business-names/", accessToken);
}

export async function createOwnBusinessName(accessToken: string, name: string): Promise<OwnBusinessName> {
  const res = await fetch(`${API_URL}/api/procurement/own-business-names/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const first = body && typeof body === "object" ? Object.values(body)[0] : null;
    const msg = Array.isArray(first) ? first[0] : first;
    throw new Error(typeof msg === "string" && msg ? msg : "Could not save the name.");
  }
  return res.json();
}

export async function deleteOwnBusinessName(accessToken: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/procurement/own-business-names/${id}/`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error("Could not remove the name.");
}

// Uploads a receipt/invoice photo to the backend, which runs it through
// AWS Textract and hands back the parsed fields. No PurchaseOrder or
// POLine gets created by this call -- matching the vendor to a Supplier
// and each line item to an Item both happen client-side afterwards (see
// the Scan receipt modal in App.tsx), the same fuzzy-match-then-confirm
// pattern already used by the supplier-catalogue import and End of day's
// sales CSV importer.
export async function scanReceipt(accessToken: string, file: File): Promise<ScannedReceipt> {
  const formData = new FormData();
  formData.append("image", await shrinkImage(file));
  // No Content-Type header here on purpose -- the browser sets the
  // multipart boundary itself when the body is a FormData; setting it
  // by hand breaks the upload.
  const res = await fetch(`${API_URL}/api/procurement/scan-receipt/`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: formData,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error((body && typeof body === "object" && body.detail) || "Could not scan that receipt.");
  }
  return res.json();
}

export interface ReceiveLineOverride {
  id: string;
  // Always true per-item.base_unit values -- any supplier-side unit/pack
  // conversion must already have happened client-side before this is sent.
  received_qty: string;
  received_unit_price: string;
  // Optional, display-only: the raw unit/price as the supplier actually
  // invoiced it (e.g. "kg" / "12.00"), so the receiving ItemSupplier link
  // remembers the supplier's own pricing alongside the converted figure.
  // Omit entirely (don't send empty strings) to leave whatever's already
  // on file untouched -- see PurchaseOrderViewSet.receive.
  supplier_unit?: string;
  supplier_unit_price?: string;
  // The as-invoiced quantity in that same supplier_unit (e.g. "1" for "1
  // L") -- frozen directly onto this POLine (not ItemSupplier) so a
  // received order always shows the unit/qty its own invoice actually
  // used, letting the user cross-check the two side by side.
  supplier_qty?: string;
  // Optional per-line VAT override, as a fraction (e.g. "0.1000" for
  // 10%) -- only sent when the Scan receipt review row's VAT % differs
  // from blank, letting a correction made there apply even when
  // receiving against an already-existing PO line. Omit to leave
  // whatever's already on the line alone (see PurchaseOrderViewSet.receive).
  vat_rate?: string;
  // The OCR'd line text this override's item was matched to, straight
  // from ScanRow.description -- lets receive() teach ItemReceiptAlias
  // ("this description means this item") so the same product matches
  // automatically on the next scan, even when the supplier's printed
  // wording never text-matches the item by name (e.g. a German product
  // name against an English catalogue entry). Purely a teaching signal,
  // never stored on the POLine itself -- omit for anything that isn't a
  // Scan receipt line (a plain manual receive has no OCR text to learn
  // from).
  raw_description?: string;
}

// Today as yyyy-mm-dd in the browser's own calendar (not UTC), for date boxes.
export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// A date read off an invoice ("17.09.2026", "17/09/2026" or "2026-09-17") as
// yyyy-mm-dd, or null when it is not a real date or is in the future.
export function invoiceDateToIso(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const t = raw.trim();
  let y: number, m: number, d: number;
  let hit = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (hit) {
    d = Number(hit[1]);
    m = Number(hit[2]);
    y = Number(hit[3]);
  } else if ((hit = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) {
    y = Number(hit[1]);
    m = Number(hit[2]);
    d = Number(hit[3]);
  } else {
    return null;
  }
  const check = new Date(y, m - 1, d);
  if (check.getFullYear() !== y || check.getMonth() !== m - 1 || check.getDate() !== d) return null;
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return iso > todayIso() ? null : iso;
}

export async function receivePurchaseOrder(
  accessToken: string,
  id: string,
  lines: ReceiveLineOverride[],
  invoiceNumber?: string | null,
  receivedDate?: string | null
): Promise<PurchaseOrder> {
  const res = await fetch(`${API_URL}/api/procurement/purchase-orders/${id}/receive/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      lines,
      ...(invoiceNumber ? { invoice_number: invoiceNumber } : {}),
      ...(receivedDate ? { received_date: receivedDate } : {}),
    }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const msg = (body && (body.detail || body.error)) || "Could not receive this delivery.";
    throw new Error(Array.isArray(msg) ? msg.join(" ") : msg);
  }
  return res.json();
}

export async function deletePOLine(accessToken: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/procurement/po-lines/${id}/`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error("Could not remove line.");
}

export interface POLinePatch {
  qty?: string;
  unit_price?: string;
  department?: "kitchen" | "bar" | "foh";
  vat_rate?: string | null;
  // As-invoiced unit and quantity; "" and null clear them (the line is in the
  // item's own unit).
  supplier_unit?: string;
  supplier_qty?: string | null;
}
export async function updatePOLine(accessToken: string, id: string, patch: POLinePatch): Promise<POLineRow> {
  const res = await fetch(`${API_URL}/api/procurement/po-lines/${id}/`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error("Could not update line.");
  return res.json();
}

// ---------------------------------------------------------------------------
// Waste log
// ---------------------------------------------------------------------------

export interface WasteEventRow {
  id: string;
  location: string;
  item: string;
  item_name: string;
  qty: string;
  reason: string;
  logged_by: string;
  created_at: string;
}

// One line in the End of day > Tasks "Latest updates" news list --
// GET /api/catalog/activity/ (manager/admin/finance only). Item/recipe
// created-or-edited rows come from the backend's CatalogActivity log
// (repeat edits the same day are already merged server-side); waste_logged
// rows are read straight from the waste table, so count-sheet auto-logged
// waste appears too.
export interface ActivityEvent {
  id: string;
  kind: "item_created" | "item_updated" | "recipe_created" | "recipe_updated" | "waste_logged";
  target_type: "item" | "recipe" | "waste";
  target_id: string;
  title: string;
  detail: string;
  actor_name: string | null;
  occurred_at: string;
}

export async function fetchActivityFeed(accessToken: string, days = 7): Promise<ActivityEvent[]> {
  const res = await fetch(`${API_URL}/api/catalog/activity/?days=${days}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error("Could not load the latest updates.");
  return res.json();
}

export async function fetchWasteEvents(accessToken: string): Promise<WasteEventRow[]> {
  return authedFetchAllPages<WasteEventRow>("/api/ledger/waste-events/", accessToken);
}

export interface NewWasteEventInput {
  location: string;
  item: string;
  qty: string;
  reason: string;
}

export async function createWasteEvent(accessToken: string, input: NewWasteEventInput): Promise<WasteEventRow> {
  const res = await fetch(`${API_URL}/api/ledger/waste-events/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body === "object") {
      const messages = Object.entries(body).map(
        ([field, errs]) => `${field}: ${Array.isArray(errs) ? errs.join(", ") : errs}`
      );
      throw new Error(messages.join(" · ") || "Could not log waste.");
    }
    throw new Error("Could not log waste.");
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// End of day: sales CSV import
// ---------------------------------------------------------------------------

export interface SaleLineRow {
  id: string;
  sale: string;
  recipe: string;
  recipe_name: string;
  qty: number;
  gross_amount: string;
}

export interface SaleRow {
  id: string;
  location: string;
  source: string;
  occurred_at: string;
  external_ref: string | null;
  covers: number | null;
  lines: SaleLineRow[];
  // Ingredient names that couldn't be depleted because they have no
  // ItemHolding at this sale's location — not an error, just an honest
  // "this part didn't happen" flag instead of silently overclaiming.
  skipped_depletion_items: string[];
  // Recipe names whose line was silently skipped because this location
  // already had a SaleLine for that recipe on this same calendar date
  // (a re-import of an already-recorded day) — see import_sales' own
  // same-date duplicate check. Also not an error; ScanEodSales.tsx
  // should already have excluded these from what it sent, so seeing one
  // here means something recorded the same recipe for the same day in
  // between the review screen loading and Import being clicked.
  skipped_duplicate_recipes: string[];
}

export interface ImportSaleLineInput {
  recipe: string;
  qty: number;
  gross_amount: string;
  // The OCR text this line was matched from, when the line came off a
  // scan (Scan end-of-day sales) rather than a CSV row. Optional --
  // omitted entirely for a CSV-sourced line, which has no OCR text to
  // remember a match against. When present, the backend upserts a
  // ReceiptLineAlias so the same till description auto-matches `recipe`
  // on the next scan instead of asking the user to redo the match.
  raw_description?: string;
}

export interface ImportSalesInput {
  location: string;
  occurred_at: string;
  covers?: number;
  lines: ImportSaleLineInput[];
}

// Backend also walks each line's recipe and posts stock-depleting
// StockMovements — see apps/ledger/viewsets.py's import_sales action.
export async function importSales(accessToken: string, input: ImportSalesInput): Promise<SaleRow> {
  const res = await fetch(`${API_URL}/api/ledger/sales/import_sales/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body === "object") {
      const messages = Object.entries(body).map(
        ([field, errs]) => `${field}: ${Array.isArray(errs) ? errs.join(", ") : errs}`
      );
      throw new Error(messages.join(" · ") || "Could not import this sale.");
    }
    throw new Error("Could not import this sale.");
  }
  return res.json();
}

// Powers the "Last imported" line on End of day's compact import control —
// reads back when a CSV was actually uploaded (Sale.created_at), not the
// business date inside the file (Sale.occurred_at).
export async function fetchLastImportDate(accessToken: string, location: string): Promise<string | null> {
  const params = new URLSearchParams({ location });
  const data: { last_imported_at: string | null } = await authedFetch(
    `/api/ledger/sales/last_import/?${params.toString()}`,
    accessToken
  );
  return data.last_imported_at;
}

// Every distinct date this location has sales on file for — powers the
// "has data" dots on End of day's period-comparison calendar
// (PeriodPicker.tsx). See SaleViewSet.sale_dates in apps/ledger/viewsets.py.
export async function fetchSaleDates(accessToken: string, location: string): Promise<string[]> {
  const params = new URLSearchParams({ location });
  const data: { dates: string[] } = await authedFetch(
    `/api/ledger/sales/sale_dates/?${params.toString()}`,
    accessToken
  );
  return data.dates;
}

// Recipe ids already recorded (via any SaleLine) for this location on
// this calendar date -- powers Scan end-of-day sales' "Already imported"
// row state, so re-scanning/re-importing a day that's already been
// (partly) imported doesn't re-offer recipes that would just duplicate
// what's already in the ledger. See SaleViewSet.already_imported_recipes
// in apps/ledger/viewsets.py, and import_sales' own same-date duplicate
// check, which this is a client-side preview of.
export async function fetchAlreadyImportedRecipes(
  accessToken: string,
  location: string,
  date: string
): Promise<string[]> {
  const params = new URLSearchParams({ location, date });
  const data: { recipe_ids: string[] } = await authedFetch(
    `/api/ledger/sales/already_imported_recipes/?${params.toString()}`,
    accessToken
  );
  return data.recipe_ids;
}

// ---------------------------------------------------------------------------
// End of day: the KPI/comparison/Champions report
// ---------------------------------------------------------------------------

export interface EodPeriodMetrics {
  net_sales: number;
  covers: number | null;
  // true when SOME (but not all) sales in this range have a covers
  // value — so `covers` is a real but incomplete total, not the full
  // picture. Absent entirely (undefined) is treated the same as false.
  covers_partial?: boolean;
  cogs: number;
  food_cost_pct: number | null;
  gross_margin_pct: number | null;
  net_margin_pct: number | null;
  // Ingredient names depleted this period with no supplier price on
  // file at the time — their cost wasn't counted, so food_cost_pct is a
  // likely undercount. Only present on the "current" period.
  zero_cost_items?: string[];
}

export interface EodAverageMetrics {
  net_sales: number;
  covers: number | null;
  food_cost_pct: number | null;
  gross_margin_pct: number | null;
  // How many of the rolling-average windows this was built from
  // (window_count) actually had any sales (populated_count) — a
  // brand-new pilot won't have 4 weeks/3 months of real history for a
  // while, so an average built from mostly-empty windows should read as
  // "not enough history yet" rather than a confident-looking number.
  window_count: number;
  populated_count: number;
}

export interface EodChampionEntry {
  recipe_id: string;
  name: string;
  qty: number;
  revenue: number;
  cost: number;
  gp: number;
  margin_pct: number | null;
  growth_pct?: number;
}

export interface EodChampionGroup {
  hero: EodChampionEntry;
  most_sold: EodChampionEntry;
  top_margin: EodChampionEntry | null;
  trending_up: EodChampionEntry | null;
}

export interface EodReport {
  period: "today" | "week" | "month";
  range: { start: string; end: string };
  previous_range: { start: string; end: string };
  location: string;
  // false when this location has no monthly_overhead set — net_margin_pct
  // will be null throughout until someone sets it in Settings.
  overhead_configured: boolean;
  current: EodPeriodMetrics;
  previous: EodPeriodMetrics;
  average: EodAverageMetrics | null;
  champions: {
    food: EodChampionGroup | null;
    drink: EodChampionGroup | null;
  };
}

// Computes the whole report server-side from real ledger data — see
// SaleViewSet.eod_report in apps/ledger/viewsets.py. `date` defaults to
// today if omitted.
export async function fetchEodReport(
  accessToken: string,
  location: string,
  period: "today" | "week" | "month",
  date?: string
): Promise<EodReport> {
  const params = new URLSearchParams({ location, period });
  if (date) params.set("date", date);
  return authedFetch(`/api/ledger/sales/eod_report/?${params.toString()}`, accessToken);
}

// Recalculate the cost of sales: re-price the cost stored on the sales of one
// location between two dates (inclusive) at each ingredient's price today.
// Without `apply` it only previews; see recost_sales in apps/ledger/viewsets.py.
export interface RecostChange {
  id: string;
  name: string;
  unit: string;
  qty: string | number;
  movements: number;
  old_unit_cost: string | number;
  new_unit_cost: string | number;
  old_cost: string | number;
  new_cost: string | number;
  effect: string | number;
}

export interface RecostResult {
  currency: string;
  net_sales: string | number;
  cost_before: string | number;
  cost_after: string | number;
  food_cost_pct_before: number | null;
  food_cost_pct_after: number | null;
  changes: RecostChange[];
  no_price: { id: string; name: string }[];
  unchanged_count: number;
  applied: boolean;
  applied_items: number;
  applied_movements: number;
}

export async function recostSales(
  accessToken: string,
  body: { location: string; date_from: string; date_to: string; item_ids?: string[]; apply?: boolean }
): Promise<RecostResult> {
  const res = await fetch(`${API_URL}/api/ledger/sales/recost_sales/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let msg = "Could not recalculate the cost of sales.";
    try {
      const j = await res.json();
      if (typeof j?.detail === "string") msg = j.detail;
      else if (res.status === 403) msg = "Only an admin can recalculate cost.";
    } catch {
      /* keep the generic message */
    }
    throw new Error(msg);
  }
  return res.json();
}

// "All locations" -- the same report added up over every location the
// manager can see, in one block per currency (amounts in different
// currencies are never added together), with a row per location.
export interface EodLocationRow {
  id: string;
  name: string;
  net_sales: number;
  covers: number | null;
  food_cost_pct: number | null;
  gross_margin_pct: number | null;
}

export interface EodAllGroup {
  currency: string;
  location_ids: string[];
  location_names: string[];
  report: EodReport;
  by_location: EodLocationRow[];
}

export interface EodReportAll {
  all: true;
  period: "today" | "week" | "month";
  groups: EodAllGroup[];
}

export async function fetchEodReportAll(
  accessToken: string,
  period: "today" | "week" | "month",
  date?: string
): Promise<EodReportAll> {
  const params = new URLSearchParams({ location: "all", period });
  if (date) params.set("date", date);
  return authedFetch(`/api/ledger/sales/eod_report/?${params.toString()}`, accessToken);
}

// ---------------------------------------------------------------------------
// Reports — the longer-horizon, finance-oriented dashboard
// ---------------------------------------------------------------------------

export interface ReportsTrendPoint {
  label: string;
  // First and last day this point covers (YYYY-MM-DD) -- a day for the
  // week view, a calendar week for the month views.
  start: string;
  end: string;
  food_cost_pct: number | null;
  net_sales: number;
  gross_profit_pct: number | null;
  waste_cost: number;
  variance: number;
}

// The five tile figures for the period just before the one on screen
// (the 7 days before a week, the month before a month) -- what the tiles'
// "up 6% on last month" pills compare against.
export interface ReportsPrevious {
  range: { start: string; end: string };
  net_sales: number;
  food_cost_pct: number | null;
  gross_profit_pct: number | null;
  waste_cost: number;
  waste_pct: number | null;
  variance: number;
}

export interface ReportsWasteReason {
  reason: string;
  label: string;
  cost: number;
  share_pct: number;
}

export interface ReportsCostCategory {
  category: string;
  cost: number;
  share_pct: number;
}

export interface ReportsMenuRow {
  recipe_id: string;
  name: string;
  menu_group: "food" | "drink";
  // The dish's own cost target (percent), or null to use the general one.
  target_cost_pct?: string | null;
  qty: number;
  revenue: number;
  cost: number;
  food_cost_pct: number | null;
  gp_per_unit: number;
  gp_contribution: number;
}

export interface ReportsLocationRow {
  id: string;
  name: string;
  net_sales: number;
  cogs: number;
  food_cost_pct: number | null;
  gross_profit_pct: number | null;
  waste_cost: number;
  waste_pct: number | null;
  top_category: string | null;
  monthly_overhead: number | null;
  sales_needed_month: number | null;
}

export interface ReportsAllGroup {
  currency: string;
  location_ids: string[];
  location_names: string[];
  report: ReportsSummary;
  by_location: ReportsLocationRow[];
}

export interface ReportsAll {
  all: true;
  period: "week" | "month" | "lastmonth";
  range: { start: string; end: string };
  groups: ReportsAllGroup[];
  // Units sold per dish over every location: units can be added across
  // currencies, money cannot.
  menu_units: { recipe_id: string; name: string; qty: number }[];
}

export async function fetchReportsAll(
  accessToken: string,
  period: "week" | "month" | "lastmonth",
  date?: string
): Promise<ReportsAll> {
  const params = new URLSearchParams({ location: "all", period });
  if (date) params.set("date", date);
  return authedFetch(`/api/ledger/sales/reports_summary/?${params.toString()}`, accessToken);
}

export interface ReportsSummary {
  period: "week" | "month" | "lastmonth";
  range: { start: string; end: string };
  location: string;
  net_sales: number;
  food_cost_pct: number | null;
  gross_profit_pct: number | null;
  waste_cost: number;
  // null when there were no sales this period (would be a divide-by-zero) —
  // distinct from a real 0%.
  waste_pct: number | null;
  // £ value of what stock counts found different from theoretical stock
  // this period — negative means shrinkage, positive means a count found
  // more than the ledger expected. 0 isn't "no counts done", it's "counts
  // matched exactly" — same as everywhere else, no counts done at all
  // just means this stays 0 rather than showing an honest gap, since the
  // backend has no way to distinguish "no counts" from "counts matched."
  variance: number;
  // Ingredient names sold this period with no supplier price on file —
  // food_cost_pct (and anything derived from it) is a likely undercount.
  zero_cost_items: string[];
  trend: ReportsTrendPoint[];
  previous: ReportsPrevious;
  waste_by_reason: ReportsWasteReason[];
  cost_by_category: ReportsCostCategory[];
  menu: ReportsMenuRow[];
  break_even: ReportsBreakEven;
}

// Sales needed to cover the location's monthly overhead at this period's
// gross profit % (sales minus ingredient cost). Numbers are null until an
// overhead is set and the period has sales to measure a margin from.
export interface ReportsBreakEven {
  configured: boolean;
  // All locations only: some of the locations added up have no overhead set.
  partial?: boolean;
  monthly_overhead: number | null;
  parts: { rent: number | null; labour: number | null; utilities: number | null; other: number | null };
  gross_profit_pct: number | null;
  sales_needed_month: number | null;
  sales_needed_period: number | null;
  sales_this_period: number;
}

// Computes the whole dashboard server-side from real ledger data — see
// SaleViewSet.reports_summary in apps/ledger/viewsets.py. `date` defaults
// to today if omitted.
export async function fetchReportsSummary(
  accessToken: string,
  location: string,
  period: "week" | "month" | "lastmonth",
  date?: string
): Promise<ReportsSummary> {
  const params = new URLSearchParams({ location, period });
  if (date) params.set("date", date);
  return authedFetch(`/api/ledger/sales/reports_summary/?${params.toString()}`, accessToken);
}

// ---- History (managers and above) -------------------------------------
export type HistoryFilter = "all" | "cost" | "stock" | "details";

export interface HistoryEvent {
  id: string;
  at: string;
  kind: "cost" | "stock" | "details" | "ingredients" | "price" | "auto";
  actor_name: string | null;
  action: string;
  field: string;
  value_type: "money" | "qty" | "percent" | "text";
  old_value: string;
  new_value: string;
  unit: string;
  delta_pct: number | null;
  context: string;
  source: string;
  // Extra facts: a recipe's cost before/after, or which price moved and who moved it.
  meta: Record<string, string | null>;
}

export interface HistoryPriceCard {
  supplier: string;
  unit: string;
  current: string;
  earlier: string;
  earlier_at: string;
  change_pct: number | null;
  points: { at: string | null; price: string }[];
}

export interface ItemHistoryData {
  events: HistoryEvent[];
  next_before: string | null;
  counts: Record<HistoryFilter, number>;
  price: HistoryPriceCard | null;
  actors: { name: string; count: number }[];
}

export type RecipeHistoryFilter = "all" | "ingredients" | "price" | "details" | "auto";

export interface RecipeHistoryCost {
  current: string;
  earlier: string;
  earlier_at: string;
  points: { at: string | null; cost: string; label: string }[];
}

export interface RecipeHistoryData {
  events: HistoryEvent[];
  next_before: string | null;
  counts: Record<RecipeHistoryFilter, number>;
  cost: RecipeHistoryCost | null;
  today: { menu_price: string | null; cost_per_portion: string; food_cost_pct: number | null };
  actors: { name: string; count: number }[];
}

export async function fetchRecipeHistory(
  accessToken: string,
  recipeId: string,
  kind: RecipeHistoryFilter,
  before?: string | null
): Promise<RecipeHistoryData> {
  const params = new URLSearchParams({ kind, limit: "40" });
  if (before) params.set("before", before);
  return authedFetch(`/api/catalog/recipes/${recipeId}/history/?${params.toString()}`, accessToken);
}

export async function fetchItemHistory(
  accessToken: string,
  itemId: string,
  kind: HistoryFilter,
  before?: string | null
): Promise<ItemHistoryData> {
  const params = new URLSearchParams({ kind, limit: "40" });
  if (before) params.set("before", before);
  return authedFetch(`/api/catalog/items/${itemId}/history/?${params.toString()}`, accessToken);
}

// The ledger is append-only and has no auto-posting signals, so every write
// that should move stock (waste, count adjustments, …) must also POST a
// StockMovement itself — see StockMovementViewSet.on_hand / apps/ledger.
export interface StockMovementRow {
  id: string;
  location: string;
  item: string;
  item_name: string;
  department: "kitchen" | "bar" | "foh";
  qty_delta: string;
  movement_type: "purchase" | "sale" | "waste" | "count_adjust" | "transfer";
  unit_cost: string;
  source_type: string;
  source_id: string;
  occurred_at: string;
}

export async function fetchStockMovements(accessToken: string): Promise<StockMovementRow[]> {
  return authedFetchAllPages<StockMovementRow>("/api/ledger/stock-movements/", accessToken);
}

// What the Actions tab and the notification bell show about stock, worked out
// on the server in one request (below-par items, and which locations have
// logged waste today). They used to download the whole stock ledger, 50 rows
// at a time, and add it up in the browser, which took about 20 seconds with a
// long history and showed wrong counts until it finished.
export interface BelowParRow {
  id: string;
  item: string;
  item_name: string;
  location: string;
  location_name: string;
  department: "kitchen" | "bar" | "foh";
  base_unit: string;
  on_hand: number;
  par_level: number;
}

export interface StockStatus {
  below_par: BelowParRow[];
  waste_locations: string[];
}

// `wasteSince` is the start of the person's own day (an ISO date-time), so
// "waste logged today" follows their clock, not the server's.
export async function fetchStockStatus(accessToken: string, wasteSince: string): Promise<StockStatus> {
  return authedFetch(
    `/api/ledger/stock-movements/stock_status/?waste_since=${encodeURIComponent(wasteSince)}`,
    accessToken
  );
}

export interface NewStockMovementInput {
  location: string;
  item: string;
  department: "kitchen" | "bar" | "foh";
  qty_delta: string;
  movement_type: "purchase" | "sale" | "waste" | "count_adjust" | "transfer";
  unit_cost: string;
  source_type: string;
  source_id: string;
}

export async function createStockMovement(
  accessToken: string,
  input: NewStockMovementInput
): Promise<StockMovementRow> {
  const res = await fetch(`${API_URL}/api/ledger/stock-movements/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error("Could not record the stock movement for this entry.");
  return res.json();
}

// ---------------------------------------------------------------------------
// Inventory: sections, stock counts, count assignments/lines
// ---------------------------------------------------------------------------

export interface Section {
  id: string;
  location: string;
  name: string;
  count_cadence: "weekly" | "monthly" | null;
  next_count_due: string | null;
  last_counted_at: string | null;
}

export async function fetchSections(accessToken: string): Promise<Section[]> {
  return authedFetchAllPages<Section>("/api/catalog/sections/", accessToken);
}

export async function createSection(
  accessToken: string,
  input: { location: string; name: string; count_cadence?: "weekly" | "monthly" | null; next_count_due?: string | null }
): Promise<Section> {
  const res = await fetch(`${API_URL}/api/catalog/sections/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const msg = (body && (body.detail || body.name?.[0])) || "Could not create this section.";
    throw new Error(Array.isArray(msg) ? msg.join(" ") : String(msg));
  }
  return res.json();
}

export async function updateSection(
  accessToken: string,
  id: string,
  patch: { name?: string; count_cadence?: "weekly" | "monthly" | null; next_count_due?: string | null }
): Promise<Section> {
  const res = await fetch(`${API_URL}/api/catalog/sections/${id}/`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error("Could not rename this section.");
  return res.json();
}

export async function deleteSection(accessToken: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/catalog/sections/${id}/`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const msg = (body && (body.detail || body.error)) || "Could not delete this section.";
    throw new Error(msg);
  }
}

// Called once, right after CountSheetsTab finishes submitting every item
// in a section, so next_count_due advances on its own -- the counter
// never has to compute or re-enter the next date by hand. A no-op
// server-side if the section has no cadence set.
export async function markSectionCounted(accessToken: string, id: string): Promise<Section> {
  const res = await fetch(`${API_URL}/api/catalog/sections/${id}/mark_counted/`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error("Could not update this section's next check date.");
  return res.json();
}

export interface CountAssignmentRow {
  id: string;
  count: string;
  section: string;
  section_name: string;
  assigned_to: string | null;
  assigned_to_name: string | null;
  status: "to_do" | "in_progress" | "complete";
}

export interface CountLineRow {
  id: string;
  count: string;
  item: string;
  item_name: string;
  counted_qty: string;
  // The section this was counted in (null on counts made before sections were recorded).
  section: string | null;
  reason: string | null;
  note: string | null;
  counted_by: string | null;
  created_at: string;
}

export interface StockCountRow {
  id: string;
  location: string;
  status: "open" | "closed";
  counted_at: string | null;
  assignments: CountAssignmentRow[];
  lines: CountLineRow[];
}

export async function fetchStockCounts(accessToken: string): Promise<StockCountRow[]> {
  return authedFetchAllPages<StockCountRow>("/api/ledger/stock-counts/", accessToken);
}

export async function createStockCount(accessToken: string, location: string): Promise<StockCountRow> {
  const res = await fetch(`${API_URL}/api/ledger/stock-counts/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ location, status: "open" }),
  });
  if (!res.ok) throw new Error("Could not start a stock count.");
  return res.json();
}

export async function updateStockCount(
  accessToken: string,
  id: string,
  patch: { status?: "open" | "closed"; counted_at?: string }
): Promise<StockCountRow> {
  const res = await fetch(`${API_URL}/api/ledger/stock-counts/${id}/`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error("Could not update this stock count.");
  return res.json();
}

export async function createCountAssignment(
  accessToken: string,
  input: { count: string; section: string; assigned_to?: string | null; status?: string }
): Promise<CountAssignmentRow> {
  const res = await fetch(`${API_URL}/api/ledger/count-assignments/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error("Could not create this assignment.");
  return res.json();
}

export async function updateCountAssignment(
  accessToken: string,
  id: string,
  patch: { assigned_to?: string | null; status?: "to_do" | "in_progress" | "complete" }
): Promise<CountAssignmentRow> {
  const res = await fetch(`${API_URL}/api/ledger/count-assignments/${id}/`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error("Could not update this assignment.");
  return res.json();
}

export interface NewCountLineInput {
  count: string;
  item: string;
  counted_qty: string;
  section?: string | null;
  reason?: string | null;
  note?: string | null;
}

export async function createCountLine(accessToken: string, input: NewCountLineInput): Promise<CountLineRow> {
  const res = await fetch(`${API_URL}/api/ledger/count-lines/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body === "object") {
      const messages = Object.entries(body).map(
        ([field, errs]) => `${field}: ${Array.isArray(errs) ? errs.join(", ") : errs}`
      );
      throw new Error(messages.join(" · ") || "Could not save this count line.");
    }
    throw new Error("Could not save this count line.");
  }
  return res.json();
}

export interface ScannedCountRow {
  item_text: string;
  qty_text: string;
  confidence: number | null;
}

// Uploads a photo of a filled-in, printed count sheet (see the "Print
// sheets" button in Inventory.tsx's Count sheets tab) to the backend, which
// runs it through AWS Textract and hands back the raw rows it found. No
// CountLine or StockMovement gets created by this call -- matching each
// row's item text to a real Item, and saving the result, both happen
// client-side in CountSheet, the same fuzzy-match-then-confirm pattern
// already used by Scan receipt and the supplier-catalogue import.
export async function scanCountSheet(accessToken: string, file: File): Promise<{ rows: ScannedCountRow[] }> {
  const formData = new FormData();
  formData.append("image", await shrinkImage(file));
  // No Content-Type header here on purpose -- the browser sets the
  // multipart boundary itself when the body is a FormData; setting it
  // by hand breaks the upload.
  const res = await fetch(`${API_URL}/api/ledger/scan-count-sheet/`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: formData,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error((body && typeof body === "object" && body.detail) || "Could not scan that count sheet.");
  }
  return res.json();
}

export interface ScannedEodSalesLine {
  description: string | null;
  quantity: string | null;
  price: string | null;
  confidence: number | null;
  // Set server-side when this line's (normalised) description exactly
  // matches a ReceiptLineAlias already on file for this org -- i.e. a
  // user has manually matched this exact till description to a recipe
  // on some earlier scan. null when there's no remembered match, in
  // which case ScanEodSales.tsx falls back to its own client-side fuzzy
  // match same as before. An exact remembered match always wins over a
  // fresh fuzzy guess.
  matched_recipe_id: string | null;
}

export interface ScannedEodSales {
  line_items: ScannedEodSalesLine[];
  // Textract's own read of the receipt's printed date, in whatever format
  // the till happened to print it -- not normalised server-side. null if
  // Textract didn't tag an INVOICE_RECEIPT_DATE field at all, in which
  // case the caller falls back to today's date. See ScanEodSales.tsx's
  // own normalisation of this.
  receipt_date: string | null;
  date_confidence: number | null;
}

// Uploads a photo of the till's printed daily summary receipt and runs it
// through AWS Textract's AnalyzeExpense (the same API Scan receipt uses,
// since this is also a receipt-shaped printout -- an itemized list under
// a store name/date, not a bordered grid the way a count sheet is).
// Returns Textract's raw read of each line plus the receipt's date, with
// no matching to a Recipe and no Sale/SaleLine created -- matching,
// review, and the actual import all happen client-side in
// ScanEodSales.tsx, mirroring Scan receipt's own pattern. Confirmed
// against a real Peggy's Coffee and Tea (Vienna) receipt to read every
// line correctly.
export async function scanEndOfDaySales(accessToken: string, file: File): Promise<ScannedEodSales> {
  const formData = new FormData();
  formData.append("image", await shrinkImage(file));
  // No Content-Type header here on purpose -- the browser sets the
  // multipart boundary itself when the body is a FormData; setting it
  // by hand breaks the upload.
  const res = await fetch(`${API_URL}/api/ledger/scan-eod-sales/`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: formData,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error((body && typeof body === "object" && body.detail) || "Could not scan that receipt.");
  }
  return res.json();
}

// Layer: the AI how-to help chat (feature key "ai_help_chat"). The answer comes
// from the SAWIS help text only; `answered` is false when nothing in the help
// matched (the answer is then a fixed "I could not find that" message).
export interface HelpAssistantReply {
  answer: string;
  answered: boolean;
  sources: { id: string; q: string; topic: string }[];
}

export async function askHelpAssistant(accessToken: string, question: string): Promise<HelpAssistantReply> {
  const res = await fetch(`${API_URL}/api/helpchat/ask/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ question }),
  });
  if (!res.ok) {
    let detail = "";
    try {
      detail = (await res.json()).detail ?? "";
    } catch {
      /* no body */
    }
    throw new Error(detail || "The help assistant could not answer. Try again in a minute.");
  }
  return res.json();
}

// ---- Roles and permissions (Settings > Roles; Admin only) ----

export interface PermissionRow {
  key: string;
  title: string;
  hint: string;
  // "money" shows costs or prices, "danger" removes records, "lock" is Admin only, "always" every role keeps.
  flags: string[];
  requires: string | null;
  locked: boolean;
  always: boolean;
}

export interface PermissionArea {
  id: string;
  name: string;
  sub: string;
  keys: PermissionRow[];
}

export interface PermissionCatalog {
  areas: PermissionArea[];
  always: string[];
  locked: string[];
}

export interface RolePerson {
  membership: string;
  user: string;
  name: string;
  location: string | null;
}

export interface RoleRow {
  id: string;
  name: string;
  description: string;
  // admin / manager / finance / staff for the built-in roles, empty for roles the Admin made.
  key: string;
  is_builtin: boolean;
  permissions: string[];
  permission_count: number;
  people: RolePerson[];
  // What "Reset to default" puts back (built-in roles only).
  default_permissions: string[] | null;
}

async function roleFailure(res: Response, fallback: string): Promise<Error> {
  const body = await res.json().catch(() => null);
  if (body && typeof body === "object") {
    const first = Object.values(body)[0];
    const detail = Array.isArray(first) ? first[0] : first;
    if (typeof detail === "string" && detail) return new Error(detail);
  }
  return new Error(fallback);
}

function roleHeaders(accessToken: string) {
  return { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` };
}

export async function fetchRoles(accessToken: string): Promise<RoleRow[]> {
  return authedFetchAllPages<RoleRow>("/api/tenancy/roles/", accessToken);
}

export async function fetchPermissionCatalog(accessToken: string): Promise<PermissionCatalog> {
  return authedFetch("/api/tenancy/permission-catalog/", accessToken);
}

export async function createRole(
  accessToken: string,
  input: { name: string; description?: string; start_from?: string | null; permissions?: string[] }
): Promise<RoleRow> {
  const res = await fetch(`${API_URL}/api/tenancy/roles/`, { method: "POST", headers: roleHeaders(accessToken), body: JSON.stringify(input) });
  if (!res.ok) throw await roleFailure(res, "Could not create the role.");
  return res.json();
}

export async function updateRole(
  accessToken: string,
  id: string,
  patch: { name?: string; description?: string; permissions?: string[] }
): Promise<RoleRow> {
  const res = await fetch(`${API_URL}/api/tenancy/roles/${id}/`, { method: "PATCH", headers: roleHeaders(accessToken), body: JSON.stringify(patch) });
  if (!res.ok) throw await roleFailure(res, "Could not save the role.");
  return res.json();
}

// People who still have the role are moved to `moveTo` first, so nobody is left without a role.
export async function deleteRole(accessToken: string, id: string, moveTo?: string): Promise<void> {
  const q = moveTo ? `?move_to=${encodeURIComponent(moveTo)}` : "";
  const res = await fetch(`${API_URL}/api/tenancy/roles/${id}/${q}`, { method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw await roleFailure(res, "Could not delete the role.");
}

export async function resetRole(accessToken: string, id: string): Promise<RoleRow> {
  const res = await fetch(`${API_URL}/api/tenancy/roles/${id}/reset/`, { method: "POST", headers: roleHeaders(accessToken) });
  if (!res.ok) throw await roleFailure(res, "Could not reset the role.");
  return res.json();
}

// ---------------------------------------------------------------------------
// Data export controls (see apps/tenancy/dataexport.py on the backend and YourDataPanel.tsx): who may take the
// whole catalogue out, the log of exports, requests to the SAWIS team, and the bell notices for admins.
// ---------------------------------------------------------------------------

export interface ExportRequestRow {
  id: string;
  created_at: string;
  kind: "export" | "setup";
  kind_label: string;
  by: string;
  note: string;
  status: "pending" | "preparing" | "sent";
  status_label: string;
  due_on: string;
  team_note: string;
}

export interface ExportLogRow {
  id: string;
  when: string;
  who: string;
  kind: "full" | "team";
  kind_label: string;
  items: number;
  recipes: number;
}

export interface DataExportState {
  is_sawis_team: boolean;
  // Only a SAWIS team login can download the whole catalogue; everyone else asks SAWIS.
  can_team_export: boolean;
  message: string;
  promise_days: number;
  can_request: boolean;
  requests: ExportRequestRow[];
  // Only the owner and the SAWIS team see the log (null for everyone else).
  log: ExportLogRow[] | null;
}

export interface AdminNotice {
  id: string;
  kind: string;
  text: string;
  created_at: string;
}

async function dataExportError(res: Response, fallback: string): Promise<Error> {
  const body = await res.json().catch(() => null);
  if (body && typeof body === "object") {
    const messages = Object.values(body).map((v) => (Array.isArray(v) ? v.join(", ") : String(v)));
    if (messages.length) return new Error(messages.join(" · "));
  }
  return new Error(fallback);
}

export async function fetchDataExport(accessToken: string): Promise<DataExportState> {
  const res = await fetch(`${API_URL}/api/tenancy/data-export/`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw await dataExportError(res, "Could not load your data settings.");
  return res.json();
}

// The server's yes or no before the browser builds the full file. On yes it has already checked the password and
// written the export log (and told the other admins), so call this only when the file is about to be made.
export async function requestExportPermit(accessToken: string, password: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/tenancy/data-export/permit/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) throw await dataExportError(res, "You cannot export right now.");
}

export async function createExportRequest(accessToken: string, kind: "export" | "setup", note: string): Promise<ExportRequestRow> {
  const res = await fetch(`${API_URL}/api/tenancy/data-export/requests/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ kind, note }),
  });
  if (!res.ok) throw await dataExportError(res, "Could not send the request.");
  return res.json();
}

export async function fetchAdminNotices(accessToken: string): Promise<AdminNotice[]> {
  const res = await fetch(`${API_URL}/api/tenancy/admin-notices/`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) return [];
  return res.json();
}
