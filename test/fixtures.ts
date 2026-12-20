// A small synthetic catalog and price book for engine tests.
import type { Catalog, Collection, PriceBook, PriceEntry, RareItem, Rarity, Skin } from '../src/engine/types.ts';
import { DEFAULT_SETTINGS } from '../src/engine/types.ts';
import type { Settings } from '../src/engine/types.ts';
import { priceKey, rareMarketName, weaponMarketName } from '../src/engine/pricing.ts';
import { wearsFor } from '../src/engine/wear.ts';

export function skin(id: string, rarity: Rarity, collectionId: string, min = 0, max = 1, extra: Partial<Skin> = {}): Skin {
  return {
    id,
    name: `Gun | ${id}`,
    weapon: 'Gun',
    finish: id,
    kind: 'weapon',
    rarity,
    minFloat: min,
    maxFloat: max,
    stattrak: true,
    souvenir: false,
    collectionId,
    image: '',
    ...extra,
  };
}

export function collection(id: string, skins: Skin[], rarePool: string[] = [], caseName: string | null = null): Collection {
  const byRarity: string[][] = [[], [], [], [], [], []];
  for (const s of skins) if (s.rarity != null) byRarity[s.rarity].push(s.id);
  return { id, name: `The ${id} Collection`, image: '', caseName, byRarity, rarePool };
}

export function makeCatalog(skins: Skin[], collections: Collection[], rareItems: RareItem[] = []): Catalog {
  return {
    builtAt: 0,
    skins: Object.fromEntries(skins.map((s) => [s.id, s])),
    collections: Object.fromEntries(collections.map((c) => [c.id, c])),
    rareItems: Object.fromEntries(rareItems.map((r) => [r.key, r])),
  };
}

export function entry(min: number | null, opts: Partial<PriceEntry> = {}): PriceEntry {
  return {
    min,
    suggested: min,
    median7: min,
    median30: min,
    median90: min,
    vol7: 10,
    vol30: 40,
    vol90: 100,
    qty: min == null ? 0 : 50,
    url: null,
    ...opts,
  };
}

export function book(entries: Record<string, PriceEntry>): PriceBook {
  return { source: 'test', currency: 'USD', fetchedAt: 0, entries };
}

/** Price every wear of a weapon skin with a function of the wear index. */
export function priceSkin(
  entries: Record<string, PriceEntry>,
  s: Skin,
  price: (wear: number) => number | null,
  opts: { stattrak?: boolean; souvenir?: boolean; entry?: Partial<PriceEntry> } = {},
): void {
  for (const w of wearsFor(s.minFloat, s.maxFloat)) {
    entries[priceKey(weaponMarketName(s, w, !!opts.stattrak, !!opts.souvenir))] = entry(price(w), opts.entry);
  }
}

export function priceRare(entries: Record<string, PriceEntry>, r: RareItem, price: number, stattrak = false): void {
  if (r.vanilla) {
    entries[priceKey(rareMarketName(r, null, stattrak))] = entry(price);
    return;
  }
  for (const w of wearsFor(r.minFloat, r.maxFloat)) {
    const name = rareMarketName(r, w, stattrak);
    if (r.phases.length) for (const p of r.phases) entries[priceKey(name, p)] = entry(price);
    else entries[priceKey(name)] = entry(price);
  }
}

export function settings(over: Partial<Settings> = {}): Settings {
  return { ...DEFAULT_SETTINGS, sellFeePct: 0, ...over };
}
