// Market names and price lookup for inputs (what you pay) and outputs (what an outcome is worth).
import type { Catalog, PriceBook, PriceConfidence, PriceEntry, RareItem, Settings, Skin, Wear } from './types.ts';
import { WEAR_NAMES } from './types.ts';

const GEM_PHASES = new Set(['Ruby', 'Sapphire', 'Black Pearl', 'Emerald']);
/** Sales a median needs before it is trusted. */
const MIN_SALES = 3;

export function weaponMarketName(skin: Skin, wear: Wear, stattrak: boolean, souvenir = false): string {
  const prefix = souvenir ? 'Souvenir ' : stattrak ? 'StatTrak™ ' : '';
  return `${prefix}${skin.name} (${WEAR_NAMES[wear]})`;
}

export function rareMarketName(item: RareItem, wear: Wear | null, stattrak: boolean): string {
  const rest = item.name.replace(/^★\s*/, '');
  const base = `★ ${stattrak ? 'StatTrak™ ' : ''}${rest}`;
  return item.vanilla || wear == null ? base : `${base} (${WEAR_NAMES[wear]})`;
}

export function priceKey(marketName: string, phase?: string | null): string {
  return phase ? `${marketName}#${phase}` : marketName;
}

export function steamListingUrl(marketName: string): string {
  return `https://steamcommunity.com/market/listings/730/${encodeURIComponent(marketName)}`;
}

/** What an input costs: the lowest live listing, or (when allowed) a reference price. */
export function inputPrice(entry: PriceEntry | undefined, settings: Settings): { price: number; listed: boolean } | null {
  if (!entry) return null;
  if (entry.min != null && entry.qty > 0) return { price: entry.min, listed: true };
  if (settings.requireListedInputs) return null;
  const ref = entry.suggested ?? entry.median7 ?? entry.median30;
  return ref != null ? { price: ref, listed: false } : null;
}

export interface Valued {
  value: number | null;
  confidence: PriceConfidence;
}

/**
 * What an output is worth before fees. A sales median (at least 3 sales) is preferred; the chosen
 * source decides which. With no such sales, the lower of the lowest listing and Skinport's
 * suggested price is used, since a lone high listing or estimate is rarely a price anyone pays.
 */
export function outputValue(entry: PriceEntry | undefined, settings: Settings): Valued {
  if (!entry) return { value: null, confidence: 'none' };
  const sales =
    (entry.vol7 >= MIN_SALES ? entry.median7 : null) ??
    (entry.vol30 >= MIN_SALES ? entry.median30 : null) ??
    (entry.vol90 >= MIN_SALES ? entry.median90 : null);
  const listing = entry.qty > 0 ? entry.min : null;
  const suggested = entry.suggested;
  switch (settings.outputPriceSource) {
    case 'median7':
      if (sales != null) return { value: sales, confidence: 'sales' };
      break;
    case 'suggested':
      if (suggested != null && sales != null) return { value: suggested, confidence: 'sales' };
      if (sales != null) return { value: sales, confidence: 'sales' };
      break;
    case 'lowest':
      if (listing != null && sales != null) return { value: Math.min(listing, sales * 1.5), confidence: 'sales' };
      if (sales != null) return { value: sales, confidence: 'sales' };
      break;
  }
  if (listing != null && suggested != null) {
    return listing <= suggested ? { value: listing, confidence: 'listing' } : { value: suggested, confidence: 'estimate' };
  }
  if (listing != null) return { value: listing, confidence: 'listing' };
  if (suggested != null) return { value: suggested, confidence: 'estimate' };
  return { value: null, confidence: 'none' };
}

export interface InputQuote {
  price: number;
  listed: boolean;
  qty: number;
  marketName: string;
}

export interface OutputQuote {
  value: number | null;
  confidence: PriceConfidence;
  volume30: number;
  marketName: string;
}

/** Price lookups for one price book and one set of settings, cached. */
export class Pricer {
  readonly catalog: Catalog;
  readonly book: PriceBook;
  readonly settings: Settings;
  /** Fraction of an output's value kept after the sell fee. */
  readonly keep: number;
  private readonly outCache = new Map<string, OutputQuote>();

  constructor(catalog: Catalog, book: PriceBook, settings: Settings) {
    this.catalog = catalog;
    this.book = book;
    this.settings = settings;
    this.keep = 1 - Math.min(Math.max(settings.sellFeePct, 0), 100) / 100;
  }

  input(skin: Skin, wear: Wear, stattrak: boolean, souvenir = false): InputQuote | null {
    if (stattrak && !skin.stattrak) return null;
    if (souvenir && (stattrak || !skin.souvenir)) return null;
    const marketName = weaponMarketName(skin, wear, stattrak, souvenir);
    const entry = this.book.entries[priceKey(marketName)];
    const q = inputPrice(entry, this.settings);
    if (!q) return null;
    return { ...q, qty: entry?.qty ?? 0, marketName };
  }

  /**
   * A value without recent sales is capped at the best sales-backed value of a better wear of the
   * same item: a Well-Worn copy is not worth more than a Field-Tested one that actually sells.
   */
  private cappedValue(keyFor: (w: Wear) => string, wear: Wear): Valued & { volume30: number } {
    const entry = this.book.entries[keyFor(wear)];
    const own = outputValue(entry, this.settings);
    const volume30 = entry?.vol30 ?? 0;
    if (own.value == null || own.confidence === 'sales') return { ...own, volume30 };
    let cap: number | null = null;
    for (let w = 0; w < wear; w++) {
      const better = outputValue(this.book.entries[keyFor(w as Wear)], this.settings);
      if (better.confidence === 'sales' && better.value != null) cap = Math.max(cap ?? 0, better.value);
    }
    return { value: cap != null ? Math.min(own.value, cap) : own.value, confidence: own.confidence, volume30 };
  }

  weaponOutput(skin: Skin, wear: Wear, stattrak: boolean): OutputQuote {
    const marketName = weaponMarketName(skin, wear, stattrak);
    const cached = this.outCache.get(marketName);
    if (cached) return cached;
    const v = this.cappedValue((w) => priceKey(weaponMarketName(skin, w, stattrak)), wear);
    const quote: OutputQuote = { value: v.value, confidence: v.confidence, volume30: v.volume30, marketName };
    this.outCache.set(marketName, quote);
    return quote;
  }

  /** A knife or glove finish. Doppler finishes are valued as a chance-weighted mix of their phases. */
  rareOutput(item: RareItem, wear: Wear | null, stattrak: boolean): OutputQuote {
    const marketName = rareMarketName(item, wear, stattrak);
    const cached = this.outCache.get(marketName);
    if (cached) return cached;
    let quote: OutputQuote;
    if (item.vanilla || wear == null) {
      const entry = this.book.entries[priceKey(marketName)];
      const v = outputValue(entry, this.settings);
      quote = { value: v.value, confidence: v.confidence, volume30: entry?.vol30 ?? 0, marketName };
    } else if (item.phases.length === 0) {
      const v = this.cappedValue((w) => priceKey(rareMarketName(item, w, stattrak)), wear);
      quote = { value: v.value, confidence: v.confidence, volume30: v.volume30, marketName };
    } else {
      const weights = phaseWeights(item.phases, this.settings.dopplerGemChance);
      let total = 0;
      let weightSum = 0;
      let salesWeight = 0;
      let volume = 0;
      for (const phase of item.phases) {
        const v = this.cappedValue((w) => priceKey(rareMarketName(item, w, stattrak), phase), wear);
        volume += v.volume30;
        if (v.value == null) continue;
        total += v.value * weights[phase];
        weightSum += weights[phase];
        if (v.confidence === 'sales') salesWeight += weights[phase];
      }
      quote = {
        value: weightSum > 0 ? total / weightSum : null,
        confidence: weightSum === 0 ? 'none' : salesWeight >= 0.9 * weightSum ? 'sales' : 'estimate',
        volume30: volume,
        marketName,
      };
    }
    this.outCache.set(marketName, quote);
    return quote;
  }
}

/** Chance of each Doppler phase: every gem gets gemChance, Phases 1-4 share what is left. */
export function phaseWeights(phases: string[], gemChance: number): Record<string, number> {
  const gems = phases.filter((p) => GEM_PHASES.has(p));
  const normal = phases.filter((p) => !GEM_PHASES.has(p));
  const out: Record<string, number> = {};
  if (normal.length === 0) {
    for (const p of gems) out[p] = 1 / gems.length;
    return out;
  }
  const g = gems.length ? Math.min(Math.max(gemChance, 0), 1 / gems.length) : 0;
  const rest = Math.max(0, 1 - g * gems.length);
  for (const p of gems) out[p] = g;
  for (const p of normal) out[p] = rest / normal.length;
  return out;
}
