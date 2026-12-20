// Shared types for the trade-up engine, the server and the web UI.

export type Rarity = 0 | 1 | 2 | 3 | 4 | 5;
export const RARITY_NAMES = [
  'Consumer Grade',
  'Industrial Grade',
  'Mil-Spec Grade',
  'Restricted',
  'Classified',
  'Covert',
] as const;
export const RARITY_SHORT = ['Consumer', 'Industrial', 'Mil-Spec', 'Restricted', 'Classified', 'Covert'] as const;

export type Wear = 0 | 1 | 2 | 3 | 4;
export const WEAR_NAMES = ['Factory New', 'Minimal Wear', 'Field-Tested', 'Well-Worn', 'Battle-Scarred'] as const;
export const WEAR_SHORT = ['FN', 'MW', 'FT', 'WW', 'BS'] as const;

export type ItemKind = 'weapon' | 'knife' | 'gloves';

/** standard = 10 items of one rarity into the next; knife = 5 Coverts into a knife or gloves. */
export type ContractType = 'standard' | 'knife';

/** A weapon finish, knife finish or glove finish. Doppler phases are separate skins. */
export interface Skin {
  id: string;
  /** Display name, e.g. "AK-47 | Redline" or "★ Karambit | Doppler". */
  name: string;
  weapon: string;
  finish: string;
  kind: ItemKind;
  /** 0-5 for weapon skins; null for knives and gloves. */
  rarity: Rarity | null;
  minFloat: number;
  maxFloat: number;
  /** A StatTrak version exists. */
  stattrak: boolean;
  souvenir: boolean;
  collectionId: string | null;
  image: string;
  phase?: string;
}

/** One entry of a case's knife/glove pool. Doppler phases are merged into one finish. */
export interface RareItem {
  /** The finish name without phase, e.g. "★ Karambit | Doppler". */
  key: string;
  name: string;
  weapon: string;
  kind: 'knife' | 'gloves';
  minFloat: number;
  maxFloat: number;
  /** Vanilla knives have no finish and no float. */
  vanilla: boolean;
  phases: string[];
  stattrak: boolean;
  image: string;
}

export interface Collection {
  id: string;
  name: string;
  image: string;
  /** The weapon case of this collection, if any. Only case collections have a knife/glove pool. */
  caseName: string | null;
  /** Skin ids by rarity index 0-5. */
  byRarity: string[][];
  /** RareItem keys of the case's knife/glove pool. */
  rarePool: string[];
}

export interface Catalog {
  builtAt: number;
  skins: Record<string, Skin>;
  rareItems: Record<string, RareItem>;
  collections: Record<string, Collection>;
}

export interface PriceEntry {
  /** Lowest current listing. */
  min: number | null;
  suggested: number | null;
  median7: number | null;
  median30: number | null;
  median90: number | null;
  vol7: number;
  vol30: number;
  vol90: number;
  /** Number of current listings. */
  qty: number;
  url: string | null;
}

export interface PriceBook {
  source: string;
  currency: string;
  fetchedAt: number;
  /** Keyed by market hash name, plus "#<phase>" for Doppler phases. */
  entries: Record<string, PriceEntry>;
}

export type OutputPriceSource = 'median7' | 'suggested' | 'lowest';

export interface Settings {
  /** Fee taken when an output is sold, in percent. Applied to every output value. */
  sellFeePct: number;
  /** How outputs are valued. median7 = median sale price over the last 7 days. */
  outputPriceSource: OutputPriceSource;
  /** Only use inputs that have a live listing (bought at the lowest listing price). */
  requireListedInputs: boolean;
  /**
   * Where in its wear tier an input's float is assumed to be: 1 = the top of the tier (the worst
   * float, which the cheapest listing of that wear always satisfies), 0 = the bottom of the tier.
   */
  floatPosition: number;
  /** Keep generated contracts whose ROI is at least this (e.g. -0.25 = -25 %). */
  minRoiFloor: number;
  /** Most contracts kept per generation run. */
  maxResults: number;
  /** How often prices are refreshed and contracts regenerated, in minutes (5 minimum). */
  refreshMinutes: number;
  includeNormal: boolean;
  includeStattrak: boolean;
  includeStandard: boolean;
  includeKnife: boolean;
  /** Ignore inputs that cost more than this per item. 0 = no limit. */
  maxInputPrice: number;
  /** Chance of each Doppler gem phase (Ruby, Sapphire, Black Pearl, Emerald); the rest is split over Phases 1-4. */
  dopplerGemChance: number;
  /** Buy at most as many copies of an input as are listed. */
  respectListingQuantity: boolean;
  /** Use Souvenir inputs in normal contracts (allowed since the 2026-05-22 update; the output is a normal item). */
  includeSouvenirInputs: boolean;
  /** Collections (by name) never used as inputs. */
  excludedCollections: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  sellFeePct: 8,
  outputPriceSource: 'median7',
  requireListedInputs: true,
  floatPosition: 1,
  minRoiFloor: -0.5,
  maxResults: 5000,
  refreshMinutes: 10,
  includeNormal: true,
  includeStattrak: true,
  includeStandard: true,
  includeKnife: true,
  maxInputPrice: 0,
  dopplerGemChance: 0.02,
  respectListingQuantity: true,
  includeSouvenirInputs: true,
  // Armory "Limited Edition" items sit outside the normal collection ladder; whether the game accepts
  // them in a contract is unconfirmed, so they are left out unless removed from this list.
  excludedCollections: ['Limited Edition Item'],
};

/** How an output's value was found. sales = a median of at least 3 sales; listing = the lowest listing; estimate = Skinport's suggested price. */
export type PriceConfidence = 'sales' | 'listing' | 'estimate' | 'none';

// ---------- Evaluation ----------

export interface ContractInputSpec {
  skinId: string;
  float: number;
  /** A Souvenir copy (normal contracts only). */
  souvenir?: boolean;
  /** Price paid. If omitted, the price book's input price for that wear is used. */
  price?: number;
}

export interface EvaluatedInput {
  skinId: string;
  name: string;
  souvenir: boolean;
  collectionId: string;
  collectionName: string;
  float: number;
  wear: Wear;
  norm: number;
  price: number | null;
  listed: boolean;
  qty: number;
  /** Highest float this input could have, others unchanged, before any outcome drops a wear tier. */
  maxFloat: number | null;
  marketName: string;
  image: string;
}

export interface Outcome {
  /** Skin id (standard) or RareItem key (knife). */
  itemId: string;
  name: string;
  kind: ItemKind;
  collectionId: string;
  collectionName: string;
  probability: number;
  float: number | null;
  wear: Wear | null;
  /** The output's float range; null for vanilla knives. */
  range: [number, number] | null;
  /** Value before the sell fee. null when no price is known. */
  value: number | null;
  /** Value after the sell fee (0 when unpriced). */
  net: number;
  confidence: PriceConfidence;
  volume30: number;
  /** Output float within 1e-6 of a wear boundary. */
  borderline: boolean;
  marketName: string;
  image: string;
}

export interface Evaluation {
  valid: boolean;
  errors: string[];
  warnings: string[];
  type: ContractType;
  stattrak: boolean;
  inputRarity: Rarity | null;
  inputs: EvaluatedInput[];
  outcomes: Outcome[];
  avgNorm: number;
  /** The contract's average normalized float can rise to (below) this before an outcome drops a tier. */
  maxAvgNorm: number | null;
  /** Lowering the average normalized float below this would upgrade an outcome. */
  upgradeAvgNorm: number | null;
  upgradeEvNet: number | null;
  cost: number;
  evGross: number;
  evNet: number;
  profit: number;
  roi: number;
  pProfit: number;
  stdev: number;
  unpricedProbability: number;
  /** Share of the net EV that rests on prices without recent sales (listings or estimates). */
  unverifiedShare: number;
}

// ---------- Generated contracts ----------

export interface ContractSummary {
  id: string;
  type: ContractType;
  stattrak: boolean;
  inputRarity: Rarity;
  collections: { id: string; name: string; count: number }[];
  inputs: { skinId: string; name: string; souvenir: boolean; wear: Wear; float: number; price: number; count: number; listed: boolean; qty: number; image: string }[];
  cost: number;
  evNet: number;
  evGross: number;
  profit: number;
  roi: number;
  pProfit: number;
  avgNorm: number;
  maxAvgNorm: number | null;
  unverifiedShare: number;
  outcomeCount: number;
  best: { itemId: string; name: string; wear: Wear | null; net: number; probability: number; image: string };
  worst: { name: string; wear: Wear | null; net: number; probability: number };
  warnings: string[];
  /** Item ids of every outcome, for target filtering. */
  outcomeIds: string[];
  /** Set by a targeted search: chance and predicted wear of the target item. */
  targetChance?: number;
  targetWear?: Wear | null;
}

export interface GenerationStats {
  startedAt: number;
  finishedAt: number;
  durationMs: number;
  groups: number;
  pairsConsidered: number;
  pairsSearched: number;
  contractsEvaluated: number;
  contractsKept: number;
  profitable: number;
}
