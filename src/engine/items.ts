// Skin and knife lists for the pickers (calculator and target search), with input prices per wear.
import type { Pricer } from './pricing.ts';
import type { Catalog, Rarity } from './types.ts';
import { wearsFor } from './wear.ts';

export interface ItemSkin {
  id: string;
  name: string;
  rarity: Rarity;
  collectionId: string;
  min: number;
  max: number;
  stattrak: boolean;
  souvenir: boolean;
  image: string;
  prices: { n: (number | null)[]; st: (number | null)[] | null; sv: (number | null)[] | null };
}

export interface ItemRare {
  id: string;
  name: string;
  kind: 'knife' | 'gloves';
  stattrak: boolean;
  image: string;
  vanilla: boolean;
}

export interface Items {
  collections: { id: string; name: string; caseName: string | null; hasPool: boolean }[];
  skins: ItemSkin[];
  rare: ItemRare[];
}

/** pricer should allow unlisted inputs so every known price shows. */
export function buildItems(catalog: Catalog, pricer: Pricer): Items {
  const row = (sid: string, st: boolean, sv: boolean) => {
    const sk = catalog.skins[sid];
    const out: (number | null)[] = [null, null, null, null, null];
    for (const w of wearsFor(sk.minFloat, sk.maxFloat)) out[w] = pricer.input(sk, w, st, sv)?.price ?? null;
    return out;
  };
  const collections = Object.values(catalog.collections).map((c) => ({ id: c.id, name: c.name, caseName: c.caseName, hasPool: c.rarePool.length > 0 }));
  const skins: ItemSkin[] = [];
  for (const s of Object.values(catalog.skins)) {
    if (s.kind !== 'weapon' || s.rarity == null || !s.collectionId || !catalog.collections[s.collectionId]) continue;
    skins.push({
      id: s.id,
      name: s.name,
      rarity: s.rarity,
      collectionId: s.collectionId,
      min: s.minFloat,
      max: s.maxFloat,
      stattrak: s.stattrak,
      souvenir: s.souvenir,
      image: s.image,
      prices: { n: row(s.id, false, false), st: s.stattrak ? row(s.id, true, false) : null, sv: s.souvenir ? row(s.id, false, true) : null },
    });
  }
  const rare = Object.values(catalog.rareItems).map((r) => ({ id: r.key, name: r.name, kind: r.kind, stattrak: r.stattrak, image: r.image, vanilla: r.vanilla }));
  return { collections, skins, rare };
}
