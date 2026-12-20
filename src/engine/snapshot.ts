// The data a static deployment ships to the browser: the catalog plus only the prices the engine can look up.
import { priceKey, rareMarketName, weaponMarketName } from './pricing.ts';
import type { Catalog, GenerationStats, PriceBook, PriceEntry, Settings } from './types.ts';
import { wearsFor } from './wear.ts';

/** [min, suggested, median7, median30, median90, vol7, vol30, vol90, qty] */
export type PriceRow = [number | null, number | null, number | null, number | null, number | null, number, number, number, number];

export interface SiteSnapshot {
  version: string;
  generatedAt: number;
  pricesFetchedAt: number;
  source: string;
  currency: string;
  catalog: Catalog;
  prices: Record<string, PriceRow>;
}

export interface SiteMeta {
  version: string;
  generatedAt: number;
  pricesFetchedAt: number;
  source: string;
  /** Minutes between scheduled updates. */
  scheduleMinutes: number;
  settings: Settings;
  stats: GenerationStats;
  counts: { skins: number; collections: number; prices: number; contracts: number };
}

/** Every price key the engine can ask for, given the catalog. */
export function relevantPriceKeys(catalog: Catalog): string[] {
  const keys: string[] = [];
  for (const s of Object.values(catalog.skins)) {
    if (s.kind !== 'weapon') continue;
    for (const w of wearsFor(s.minFloat, s.maxFloat)) {
      keys.push(priceKey(weaponMarketName(s, w, false)));
      if (s.stattrak) keys.push(priceKey(weaponMarketName(s, w, true)));
      if (s.souvenir) keys.push(priceKey(weaponMarketName(s, w, false, true)));
    }
  }
  for (const r of Object.values(catalog.rareItems)) {
    const sts = r.stattrak ? [false, true] : [false];
    for (const st of sts) {
      if (r.vanilla) {
        keys.push(priceKey(rareMarketName(r, null, st)));
        continue;
      }
      for (const w of wearsFor(r.minFloat, r.maxFloat)) {
        const name = rareMarketName(r, w, st);
        if (r.phases.length) for (const p of r.phases) keys.push(priceKey(name, p));
        else keys.push(priceKey(name));
      }
    }
  }
  return keys;
}

export function encodePrices(book: PriceBook, catalog: Catalog): Record<string, PriceRow> {
  const out: Record<string, PriceRow> = {};
  const r2 = (v: number | null) => (v == null ? null : Math.round(v * 100) / 100);
  for (const key of relevantPriceKeys(catalog)) {
    const e = book.entries[key];
    if (!e) continue;
    out[key] = [r2(e.min), r2(e.suggested), r2(e.median7), r2(e.median30), r2(e.median90), e.vol7, e.vol30, e.vol90, e.qty];
  }
  return out;
}

export function decodeBook(snap: Pick<SiteSnapshot, 'prices' | 'source' | 'currency' | 'pricesFetchedAt'>): PriceBook {
  const entries: Record<string, PriceEntry> = {};
  for (const [key, r] of Object.entries(snap.prices)) {
    const [name, phase] = key.split('#');
    entries[key] = {
      min: r[0],
      suggested: r[1],
      median7: r[2],
      median30: r[3],
      median90: r[4],
      vol7: r[5],
      vol30: r[6],
      vol90: r[7],
      qty: r[8],
      url: skinportUrl(name, phase),
    };
  }
  return { source: snap.source, currency: snap.currency, fetchedAt: snap.pricesFetchedAt, entries };
}

/** Skinport's item page for a market name (and Doppler phase). */
export function skinportUrl(marketName: string, phase?: string | null): string {
  const slug = (t: string) =>
    t
      .toLowerCase()
      .replace(/[™★]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  return `https://skinport.com/item/${slug(marketName)}${phase ? `+${slug(phase)}` : ''}`;
}
