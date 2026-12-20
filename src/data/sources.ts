// Downloads and caches skin metadata (ByMykel CSGO-API) and market prices (Skinport public API).
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildCatalog } from '../engine/catalog.ts';
import { priceKey } from '../engine/pricing.ts';
import type { Catalog, PriceBook, PriceEntry } from '../engine/types.ts';

export const DATA_DIR = path.resolve(import.meta.dirname, '../../data');
const CACHE_DIR = path.join(DATA_DIR, 'cache');

const BYMYKEL = 'https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en';
const SKINPORT_ITEMS = 'https://api.skinport.com/v1/items?app_id=730&currency=USD&tradable=0';
const SKINPORT_SALES = 'https://api.skinport.com/v1/sales/history?app_id=730&currency=USD';

/** Metadata changes only when Valve ships new items. */
const CATALOG_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** Skinport caches these endpoints for 5 minutes and allows 8 requests per 5 minutes. */
export const PRICES_MIN_AGE_MS = 5 * 60 * 1000;

async function ageMs(file: string): Promise<number> {
  try {
    const s = await stat(file);
    return Date.now() - s.mtimeMs;
  } catch {
    return Infinity;
  }
}

async function fetchJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const res = await fetch(url, { headers: { 'User-Agent': 'cscalc-tradeup-analyzer/0.1', ...headers }, signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`${url} answered ${res.status} ${res.statusText}`);
  return res.json();
}

/** Read a cached file, or download it when it is older than maxAge (falling back to the stale copy on error). */
async function cached(name: string, url: string, maxAgeMs: number, force: boolean, headers?: Record<string, string>): Promise<unknown> {
  await mkdir(CACHE_DIR, { recursive: true });
  const file = path.join(CACHE_DIR, name);
  const age = await ageMs(file);
  if (!force && age < maxAgeMs) return JSON.parse(await readFile(file, 'utf8'));
  try {
    const data = await fetchJson(url, headers);
    await writeFile(file, JSON.stringify(data));
    return data;
  } catch (err) {
    if (age < Infinity) {
      console.warn(`[data] ${name}: download failed (${(err as Error).message}); using the cached copy.`);
      return JSON.parse(await readFile(file, 'utf8'));
    }
    throw err;
  }
}

export async function loadCatalog(force = false): Promise<Catalog> {
  const [skins, crates, collections] = await Promise.all([
    cached('skins.json', `${BYMYKEL}/skins.json`, CATALOG_MAX_AGE_MS, force),
    cached('crates.json', `${BYMYKEL}/crates.json`, CATALOG_MAX_AGE_MS, force),
    cached('collections.json', `${BYMYKEL}/collections.json`, CATALOG_MAX_AGE_MS, force),
  ]);
  return buildCatalog({ skins: skins as never[], crates: crates as never[], collections: collections as never[] });
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function buildPriceBook(items: any[], sales: any[], fetchedAt: number): PriceBook {
  const entries: Record<string, PriceEntry> = {};
  const get = (name: string, version: string | null) => {
    const key = priceKey(name, version);
    let e = entries[key];
    if (!e) {
      e = { min: null, suggested: null, median7: null, median30: null, median90: null, vol7: 0, vol30: 0, vol90: 0, qty: 0, url: null };
      entries[key] = e;
    }
    return e;
  };
  for (const it of items ?? []) {
    if (!it?.market_hash_name) continue;
    const e = get(it.market_hash_name, it.version ?? null);
    e.min = num(it.min_price);
    e.suggested = num(it.suggested_price);
    e.qty = Number(it.quantity) || 0;
    e.url = it.item_page ?? null;
  }
  for (const it of sales ?? []) {
    if (!it?.market_hash_name) continue;
    const e = get(it.market_hash_name, it.version ?? null);
    e.median7 = num(it.last_7_days?.median);
    e.median30 = num(it.last_30_days?.median);
    e.median90 = num(it.last_90_days?.median);
    e.vol7 = Number(it.last_7_days?.volume) || 0;
    e.vol30 = Number(it.last_30_days?.volume) || 0;
    e.vol90 = Number(it.last_90_days?.volume) || 0;
    if (!e.url) e.url = it.item_page ?? null;
  }
  return { source: 'Skinport', currency: 'USD', fetchedAt, entries };
}

function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : v == null ? NaN : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Skinport listings and 7/30-day sales, re-downloaded when the cached copy is older than maxAgeMs.
 * The age is never allowed below 5 minutes: Skinport caches these endpoints for that long and
 * allows 8 requests per 5 minutes.
 */
export async function loadPrices(maxAgeMs = 10 * 60 * 1000): Promise<PriceBook> {
  const headers = { 'Accept-Encoding': 'br' };
  const age = Math.max(maxAgeMs, PRICES_MIN_AGE_MS);
  const items = await cached('skinport-items.json', SKINPORT_ITEMS, age, false, headers);
  const sales = await cached('skinport-sales.json', SKINPORT_SALES, age, false, headers);
  const fetchedAt = Date.now() - (await ageMs(path.join(CACHE_DIR, 'skinport-items.json')));
  return buildPriceBook(items as never[], sales as never[], fetchedAt);
}
