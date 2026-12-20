// Builds the skin catalog (skins, collections, rarity ladders, knife/glove pools) from ByMykel's CSGO-API JSON.
import type { Catalog, Collection, RareItem, Rarity, Skin } from './types.ts';

const RARITY_IDS: Record<string, Rarity> = {
  rarity_common_weapon: 0,
  rarity_uncommon_weapon: 1,
  rarity_rare_weapon: 2,
  rarity_mythical_weapon: 3,
  rarity_legendary_weapon: 4,
  rarity_ancient_weapon: 5,
};

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface RawData {
  skins: any[];
  crates: any[];
  collections: any[];
}

function kindOf(raw: any): Skin['kind'] {
  if (raw.category?.id === 'sfui_invpanel_filter_gloves') return 'gloves';
  if (typeof raw.name === 'string' && raw.name.startsWith('★')) return 'knife';
  return 'weapon';
}

export function buildCatalog(raw: RawData): Catalog {
  const skins: Record<string, Skin> = {};
  for (const s of raw.skins) {
    if (!s || typeof s.id !== 'string' || typeof s.name !== 'string') continue;
    const kind = kindOf(s);
    const rarityId: string = s.rarity?.id ?? '';
    let rarity: Rarity | null = null;
    if (kind === 'weapon') {
      if (!(rarityId in RARITY_IDS)) continue; // contraband and anything unknown
      rarity = RARITY_IDS[rarityId];
    }
    const vanilla = s.min_float == null || s.max_float == null;
    skins[s.id] = {
      id: s.id,
      name: s.name,
      weapon: s.weapon?.name ?? s.name,
      finish: s.pattern?.name ?? '',
      kind,
      rarity,
      minFloat: vanilla ? 0 : Number(s.min_float),
      maxFloat: vanilla ? 0 : Number(s.max_float),
      stattrak: !!s.stattrak,
      souvenir: !!s.souvenir,
      collectionId: s.collections?.[0]?.id ?? null,
      image: s.image ?? '',
      ...(s.phase ? { phase: String(s.phase) } : {}),
    };
  }

  const cratesById = new Map<string, any>();
  for (const c of raw.crates) if (c?.id) cratesById.set(c.id, c);

  const rareItems: Record<string, RareItem> = {};
  const collections: Record<string, Collection> = {};

  for (const col of raw.collections) {
    if (!col?.id) continue;
    const byRarity: string[][] = [[], [], [], [], [], []];
    collections[col.id] = {
      id: col.id,
      name: col.name ?? col.id,
      image: col.image ?? '',
      caseName: null,
      byRarity,
      rarePool: [],
    };
    const caseCrate = (col.crates ?? [])
      .map((c: any) => cratesById.get(c.id))
      .find((c: any) => c && c.type === 'Case');
    if (!caseCrate) continue;
    collections[col.id].caseName = caseCrate.name;
    const pool = new Set<string>();
    for (const r of caseCrate.contains_rare ?? []) {
      const skin: Skin | undefined = skins[r.id];
      const name: string = skin?.name ?? r.name;
      if (!name) continue;
      // Doppler phases share a name, so the key is the finish name and phases are merged.
      const key = name;
      pool.add(key);
      const existing = rareItems[key];
      const phase: string | undefined = skin?.phase ?? r.phase;
      if (existing) {
        if (phase && !existing.phases.includes(phase)) existing.phases.push(phase);
        continue;
      }
      const kind: 'knife' | 'gloves' = skin?.kind === 'gloves' || r.rarity?.id === 'rarity_ancient' ? 'gloves' : 'knife';
      const vanilla = !skin || (skin.minFloat === 0 && skin.maxFloat === 0);
      rareItems[key] = {
        key,
        name,
        weapon: skin?.weapon ?? name.replace('★ ', '').split(' | ')[0],
        kind,
        minFloat: skin?.minFloat ?? 0,
        maxFloat: skin?.maxFloat ?? 0,
        vanilla: vanilla && !name.includes(' | '),
        phases: phase ? [phase] : [],
        // Gloves never come in StatTrak. Knives do, including vanilla ones.
        stattrak: kind === 'knife' ? (skin ? skin.stattrak : true) : false,
        image: skin?.image ?? r.image ?? '',
      };
    }
    collections[col.id].rarePool = [...pool];
  }

  for (const s of Object.values(skins)) {
    if (s.kind !== 'weapon' || s.rarity == null || !s.collectionId) continue;
    const col = collections[s.collectionId];
    if (!col) continue;
    col.byRarity[s.rarity].push(s.id);
  }

  // Drop collections with no weapon skins (sticker, charm and agent collections).
  for (const [id, col] of Object.entries(collections)) {
    if (col.byRarity.every((r) => r.length === 0)) delete collections[id];
  }

  return { builtAt: Date.now(), skins, rareItems, collections };
}

/** The skins a contract of this rarity draws from for one collection. */
export function standardOutputs(catalog: Catalog, collectionId: string, inputRarity: Rarity, stattrak: boolean): Skin[] {
  if (inputRarity >= 5) return [];
  const col = catalog.collections[collectionId];
  if (!col) return [];
  return col.byRarity[inputRarity + 1]
    .map((id) => catalog.skins[id])
    .filter((s) => s && (!stattrak || s.stattrak));
}

/** The knife/glove pool a 5-Covert contract draws from for one collection. StatTrak contracts drop gloves. */
export function knifeOutputs(catalog: Catalog, collectionId: string, stattrak: boolean): RareItem[] {
  const col = catalog.collections[collectionId];
  if (!col) return [];
  return col.rarePool.map((k) => catalog.rareItems[k]).filter((r) => r && (!stattrak || r.stattrak));
}
