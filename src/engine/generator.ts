// Generates trade-up contracts. Within one collection only an input's price and normalized float matter
// (the outcome pool is the collection's), so each collection reduces to a small Pareto set of
// (normalized float, price) candidates. For every k, an exact frontier of the cheapest way to buy k
// inputs for each total normalized float is built; contracts of one or two collections are found by
// querying those frontiers at every float level where some outcome changes wear.
import { evaluateContract, INPUT_COUNT, outputDefs } from './contract.ts';
import type { Pricer } from './pricing.ts';
import { breakpointsFor, normalize, outputFloat, wearBand, wearOf, wearsFor } from './wear.ts';
import type {
  Catalog,
  ContractInputSpec,
  ContractSummary,
  ContractType,
  Evaluation,
  GenerationStats,
  Rarity,
  Settings,
  Wear,
} from './types.ts';

const EPS = 1e-9;
/** Frontiers longer than this are thinned (keeps the search fast; loses only near-duplicate trade-offs). */
const MAX_FRONTIER = 400;

export interface Candidate {
  skinId: string;
  souvenir: boolean;
  wear: Wear;
  price: number;
  listed: boolean;
  qty: number;
  /** Most copies that can be bought at this price. */
  cap: number;
  float: number;
  norm: number;
}

export interface FPoint {
  s: number; // total normalized float
  c: number; // total cost
  prev: number; // index of the point it extends, in the previous layer's frontier for k - cand
  cand: number; // copies of this layer's candidate added
}

/** layers[i][k]: cheapest ways to buy k inputs from the first i candidates. The last layer is the answer. */
export interface Frontiers {
  layers: FPoint[][][];
  final: FPoint[][];
}

interface CollectionModel {
  id: string;
  name: string;
  cands: Candidate[];
  frontiers: Frontiers;
  /** Sorted average normalized floats at which an outcome's wear gets worse. */
  breaks: number[];
  /** Mean net output value in each band between breaks (length breaks.length + 1). */
  bandValues: number[];
  maxValue: number;
  outputIds: string[];
}

export interface Group {
  type: ContractType;
  rarity: Rarity;
  stattrak: boolean;
  n: number;
  models: CollectionModel[];
}

export interface GenerateOptions {
  onProgress?: (fraction: number, label: string) => void;
  /** Restrict to contracts that can produce this item (skin id or knife/glove key). */
  target?: { itemId: string; stattrak?: boolean; maxWear?: Wear };
  /** Override the number of contracts kept. */
  limit?: number;
}

export interface GeneratedContract {
  summary: ContractSummary;
  evaluation: Evaluation;
}

export interface GenerationResult {
  contracts: GeneratedContract[];
  stats: GenerationStats;
}

/** Where an input's float is assumed to be within a wear tier, kept strictly inside the tier. */
export function assumedFloat(min: number, max: number, wear: Wear, position: number): number | null {
  const band = wearBand(min, max, wear);
  if (!band) return null;
  const [lo, hi] = band;
  const p = Math.min(Math.max(position, 0), 1);
  const f = lo + p * (hi - lo);
  // The top of a tier belongs to the next tier, so stay just below it.
  return Math.max(lo, Math.min(f, hi - 1e-6));
}

/**
 * Drop candidates that can never be part of a cheapest contract: those beaten on both normalized
 * float and price by candidates that together can supply all n inputs.
 */
export function pruneCandidates(cands: Candidate[], n: number): Candidate[] {
  const sorted = [...cands].sort((a, b) => a.norm - b.norm || a.price - b.price);
  const kept: Candidate[] = [];
  for (const c of sorted) {
    let supply = 0;
    for (const d of kept) if (d.price <= c.price) supply += d.cap;
    if (supply < n) kept.push(c);
  }
  return kept;
}

/** Keep points that are cheaper than every point with a lower total float. Input is sorted by s, then c. */
function paretoSorted(all: FPoint[]): FPoint[] {
  const out: FPoint[] = [];
  let best = Infinity;
  for (const pt of all) {
    if (pt.c < best - 1e-12) {
      out.push(pt);
      best = pt.c;
    }
  }
  return out;
}

/**
 * For every k up to n, the cheapest multisets of k candidates by total normalized float
 * (s ascending, cost strictly descending). Each candidate is used at most `cap` times.
 */
export function buildFrontiers(cands: Candidate[], n: number, maxPoints = MAX_FRONTIER): Frontiers {
  const empty: FPoint[][] = Array.from({ length: n + 1 }, (_, k) => (k === 0 ? [{ s: 0, c: 0, prev: -1, cand: 0 }] : []));
  const layers: FPoint[][][] = [empty];
  for (const cand of cands) {
    const prev = layers[layers.length - 1];
    const q = Math.min(Math.max(cand.cap, 0), n);
    const next: FPoint[][] = [];
    for (let k = 0; k <= n; k++) {
      const all: FPoint[] = [];
      for (let j = 0; j <= Math.min(q, k); j++) {
        const from = prev[k - j];
        for (let pi = 0; pi < from.length; pi++) {
          all.push({ s: from[pi].s + j * cand.norm, c: from[pi].c + j * cand.price, prev: pi, cand: j });
        }
      }
      all.sort((a, b) => a.s - b.s || a.c - b.c);
      let front = paretoSorted(all);
      if (front.length > maxPoints) front = thin(front, Math.max(k, 1), maxPoints);
      next.push(front);
    }
    layers.push(next);
  }
  return { layers, final: layers[layers.length - 1] };
}

/** Keep the cheapest point in each of maxPoints equal slices of the float axis, plus both ends. */
function thin(points: FPoint[], k: number, maxPoints: number): FPoint[] {
  const width = k / maxPoints;
  const out: FPoint[] = [];
  for (let i = 0; i < points.length; i++) {
    const last = i === points.length - 1;
    // Cost falls as s rises, so the last point of a slice is its cheapest.
    if (i === 0 || last || Math.floor(points[i + 1].s / width) !== Math.floor(points[i].s / width)) out.push(points[i]);
  }
  return out;
}

/** Candidate multiset of a final-frontier point, as indexes into cands. */
export function reconstruct(frontiers: Frontiers, k: number, idx: number): number[] {
  const out: number[] = [];
  let kk = k;
  let i = idx;
  for (let layer = frontiers.layers.length - 1; layer > 0; layer--) {
    const pt = frontiers.layers[layer][kk][i];
    for (let t = 0; t < pt.cand; t++) out.push(layer - 1);
    kk -= pt.cand;
    i = pt.prev;
  }
  return out;
}

/** Index of the last point with s < x (frontiers are sorted by s), or -1. */
function lastBelow(points: FPoint[], x: number): number {
  let lo = 0;
  let hi = points.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].s < x) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** Number of breaks at or below avg (each one passed makes some outcome a tier worse). */
function bandIndex(breaks: number[], avg: number): number {
  let lo = 0;
  let hi = breaks.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (breaks[mid] <= avg + EPS) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function valueAt(m: CollectionModel, avg: number): number {
  return m.bandValues[bandIndex(m.breaks, avg)];
}

export function buildGroup(
  catalog: Catalog,
  pricer: Pricer,
  settings: Settings,
  type: ContractType,
  rarity: Rarity,
  stattrak: boolean,
): Group {
  const n = INPUT_COUNT[type];
  const models: CollectionModel[] = [];
  const excluded = new Set(settings.excludedCollections);
  const souvenirs = !stattrak && settings.includeSouvenirInputs;
  for (const col of Object.values(catalog.collections)) {
    if (excluded.has(col.name)) continue;
    const defs = outputDefs(catalog, pricer, type, col.id, rarity, stattrak);
    if (defs.length === 0) continue;
    const raw: Candidate[] = [];
    for (const skinId of col.byRarity[rarity]) {
      const skin = catalog.skins[skinId];
      if (!skin || (stattrak && !skin.stattrak)) continue;
      for (const wear of wearsFor(skin.minFloat, skin.maxFloat)) {
        const float = assumedFloat(skin.minFloat, skin.maxFloat, wear, settings.floatPosition);
        if (float == null || wearOf(float) !== wear) continue;
        for (const souvenir of souvenirs && skin.souvenir ? [false, true] : [false]) {
          const q = pricer.input(skin, wear, stattrak, souvenir);
          if (!q || q.price <= 0) continue;
          if (settings.maxInputPrice > 0 && q.price > settings.maxInputPrice) continue;
          raw.push({
            skinId,
            souvenir,
            wear,
            price: q.price,
            listed: q.listed,
            qty: q.qty,
            cap: settings.respectListingQuantity && q.listed ? Math.max(1, q.qty) : n,
            float,
            norm: normalize(float, skin.minFloat, skin.maxFloat),
          });
        }
      }
    }
    const cands = pruneCandidates(raw, n);
    if (cands.length === 0) continue;

    const breakSet = new Set<number>();
    for (const d of defs) if (!d.vanilla) for (const t of breakpointsFor(d.min, d.max)) breakSet.add(t);
    const breaks = [...breakSet].sort((a, b) => a - b);
    const bandValues: number[] = [];
    for (let j = 0; j <= breaks.length; j++) {
      const lo = j === 0 ? 0 : breaks[j - 1];
      const hi = j === breaks.length ? 1 : breaks[j];
      const rep = (lo + hi) / 2;
      let sum = 0;
      for (const d of defs) {
        const float = d.vanilla ? null : outputFloat(rep, d.min, d.max);
        const q = d.quote(float == null ? null : wearOf(float));
        sum += (q.value ?? 0) * pricer.keep;
      }
      bandValues.push(sum / defs.length);
    }
    models.push({
      id: col.id,
      name: col.name,
      cands,
      frontiers: buildFrontiers(cands, n),
      breaks,
      bandValues,
      maxValue: Math.max(...bandValues),
      outputIds: defs.map((d) => d.itemId),
    });
  }
  return { type, rarity, stattrak, n, models };
}

interface Found {
  group: Group;
  a: number; // model index
  b: number; // model index, -1 for a single collection
  k: number; // inputs from a
  ia: number;
  ib: number;
  cost: number;
  ev: number;
  roi: number;
  profit: number;
}

/** Keeps the best `size` items by a score. */
class TopK<T> {
  private items: { score: number; item: T }[] = [];
  private readonly size: number;
  threshold = -Infinity;
  constructor(size: number) {
    this.size = Math.max(1, size);
  }
  add(score: number, item: T): void {
    if (score <= this.threshold) return;
    this.items.push({ score, item });
    if (this.items.length >= this.size * 2) this.compact();
  }
  private compact(): void {
    this.items.sort((x, y) => y.score - x.score);
    this.items.length = Math.min(this.items.length, this.size);
    if (this.items.length === this.size) this.threshold = this.items[this.size - 1].score;
  }
  values(): T[] {
    this.compact();
    return this.items.map((x) => x.item);
  }
}

function groupsFor(settings: Settings): { type: ContractType; rarity: Rarity; stattrak: boolean }[] {
  const out: { type: ContractType; rarity: Rarity; stattrak: boolean }[] = [];
  const sts = [...(settings.includeNormal ? [false] : []), ...(settings.includeStattrak ? [true] : [])];
  for (const st of sts) {
    if (settings.includeStandard) for (let r = 0; r <= 4; r++) out.push({ type: 'standard', rarity: r as Rarity, stattrak: st });
    if (settings.includeKnife) out.push({ type: 'knife', rarity: 5, stattrak: st });
  }
  return out;
}

export function generate(catalog: Catalog, pricer: Pricer, settings: Settings, opts: GenerateOptions = {}): GenerationResult {
  const startedAt = Date.now();
  const limit = Math.max(10, opts.limit ?? settings.maxResults);
  const target = opts.target;
  let groupSpecs = groupsFor(settings);
  if (target) groupSpecs = targetGroups(catalog, target.itemId, target.stattrak);

  // Each group (rarity × StatTrak × contract type) keeps its own best contracts, so cheap
  // high-ROI trade-ups never crowd knife or Covert contracts out of the results.
  const perGroup = Math.max(100, Math.ceil(limit / Math.max(groupSpecs.length, 1)));
  let byRoi = new TopK<Found>(Math.ceil(perGroup * 0.6));
  let byProfit = new TopK<Found>(Math.ceil(perGroup * 0.4));
  const byTarget = new TopK<Found>(limit);
  const kept: Found[] = [];
  let pairsConsidered = 0;
  let pairsSearched = 0;
  let evaluated = 0;
  const floor = target ? -Infinity : settings.minRoiFloor;

  const consider = (f: Found, targetChance: number) => {
    evaluated++;
    if (target) {
      if (targetChance > 0) byTarget.add(targetChance / Math.max(f.cost, 0.01), f);
      return;
    }
    if (f.roi < floor) return;
    byRoi.add(f.roi, f);
    byProfit.add(f.profit, f);
  };

  for (const [gi, spec] of groupSpecs.entries()) {
    opts.onProgress?.(gi / groupSpecs.length, label(spec));
    byRoi = new TopK<Found>(Math.ceil(perGroup * 0.6));
    byProfit = new TopK<Found>(Math.ceil(perGroup * 0.4));
    const group = buildGroup(catalog, pricer, settings, spec.type, spec.rarity, spec.stattrak);
    const { models, n } = group;
    const isTarget = (m: CollectionModel) => !!target && m.outputIds.includes(target.itemId);
    const chanceFrom = (m: CollectionModel, k: number) => (isTarget(m) ? k / n / m.outputIds.length : 0);
    const targetOk = (m: CollectionModel, avg: number) => {
      if (!target || target.maxWear == null || !isTarget(m)) return true;
      return targetWear(catalog, target.itemId, avg) <= target.maxWear;
    };

    // One collection.
    for (let a = 0; a < models.length; a++) {
      const m = models[a];
      if (target && !isTarget(m)) continue;
      const F = m.frontiers.final[n];
      const seen = new Set<number>();
      for (const t of [...m.breaks, Infinity]) {
        const idx = lastBelow(F, t === Infinity ? Infinity : n * t - EPS);
        if (idx < 0 || seen.has(idx)) continue;
        seen.add(idx);
        const avg = F[idx].s / n;
        if (!targetOk(m, avg)) continue;
        const ev = valueAt(m, avg);
        const cost = F[idx].c;
        consider({ group, a, b: -1, k: n, ia: idx, ib: -1, cost, ev, roi: ev / cost - 1, profit: ev - cost }, chanceFrom(m, n));
      }
    }

    // Two collections, best upper bound first so thresholds rise early.
    const jobs: { a: number; b: number; k: number; ubRoi: number; ubProfit: number }[] = [];
    for (let a = 0; a < models.length; a++) {
      for (let b = a + 1; b < models.length; b++) {
        if (target && !isTarget(models[a]) && !isTarget(models[b])) continue;
        for (let k = 1; k < n; k++) {
          const FA = models[a].frontiers.final[k];
          const FB = models[b].frontiers.final[n - k];
          if (FA.length === 0 || FB.length === 0) continue; // not enough listings for this split
          const evMax = (k * models[a].maxValue + (n - k) * models[b].maxValue) / n;
          const costMin = FA[FA.length - 1].c + FB[FB.length - 1].c;
          jobs.push({ a, b, k, ubRoi: evMax / costMin - 1, ubProfit: evMax - costMin });
        }
      }
    }
    pairsConsidered += jobs.length;
    if (!target) jobs.sort((x, y) => y.ubRoi - x.ubRoi);
    for (const job of jobs) {
      if (!target) {
        if (job.ubRoi < floor) break;
        if (job.ubRoi <= byRoi.threshold && job.ubProfit <= byProfit.threshold) continue;
      }
      pairsSearched++;
      const A = models[job.a];
      const B = models[job.b];
      const FA = A.frontiers.final[job.k];
      const FB = B.frontiers.final[n - job.k];
      const levels = mergeBreaks(A.breaks, B.breaks);
      const seen = new Set<number>();
      for (const t of levels) {
        const x = t === Infinity ? Infinity : n * t - EPS;
        let best = Infinity;
        let bi = -1;
        let bj = -1;
        for (let i = 0; i < FA.length; i++) {
          if (FA[i].s >= x) break;
          const j = lastBelow(FB, x - FA[i].s);
          if (j < 0) continue;
          const c = FA[i].c + FB[j].c;
          if (c < best) {
            best = c;
            bi = i;
            bj = j;
          }
        }
        if (bi < 0) continue;
        const key = bi * 100000 + bj;
        if (seen.has(key)) continue;
        seen.add(key);
        const avg = (FA[bi].s + FB[bj].s) / n;
        if (!targetOk(A, avg) || !targetOk(B, avg)) continue;
        const ev = (job.k * valueAt(A, avg) + (n - job.k) * valueAt(B, avg)) / n;
        consider(
          { group, a: job.a, b: job.b, k: job.k, ia: bi, ib: bj, cost: best, ev, roi: ev / best - 1, profit: ev - best },
          chanceFrom(A, job.k) + chanceFrom(B, n - job.k),
        );
      }
    }
    if (!target) kept.push(...byRoi.values(), ...byProfit.values());
  }
  opts.onProgress?.(1, 'Evaluating');

  const found = target ? byTarget.values() : dedupe(kept);
  const contracts: GeneratedContract[] = [];
  const ids = new Set<string>();
  for (const f of found) {
    const gc = materialize(catalog, pricer, f, target?.itemId);
    if (!gc || ids.has(gc.summary.id)) continue;
    ids.add(gc.summary.id);
    contracts.push(gc);
  }
  if (target) contracts.sort((x, y) => (y.summary.targetChance ?? 0) / y.summary.cost - (x.summary.targetChance ?? 0) / x.summary.cost);
  else contracts.sort((x, y) => y.summary.roi - x.summary.roi);

  const finishedAt = Date.now();
  return {
    contracts,
    stats: {
      startedAt,
      finishedAt,
      durationMs: finishedAt - startedAt,
      groups: groupSpecs.length,
      pairsConsidered,
      pairsSearched,
      contractsEvaluated: evaluated,
      contractsKept: contracts.length,
      profitable: contracts.filter((c) => c.summary.profit > 0).length,
    },
  };
}

function label(spec: { type: ContractType; rarity: Rarity; stattrak: boolean }): string {
  const names = ['Consumer', 'Industrial', 'Mil-Spec', 'Restricted', 'Classified', 'Covert'];
  return `${spec.stattrak ? 'StatTrak ' : ''}${spec.type === 'knife' ? 'Covert → knife/gloves' : `${names[spec.rarity]} → ${names[spec.rarity + 1]}`}`;
}

function mergeBreaks(a: number[], b: number[]): number[] {
  const set = new Set<number>([...a, ...b]);
  return [...[...set].sort((x, y) => x - y), Infinity];
}

function dedupe(list: Found[]): Found[] {
  const seen = new Set<string>();
  const out: Found[] = [];
  for (const f of list) {
    const key = `${f.group.type}|${f.group.rarity}|${f.group.stattrak}|${f.a}|${f.b}|${f.k}|${f.ia}|${f.ib}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
  }
  return out;
}

/** The groups that can produce a target item. */
function targetGroups(catalog: Catalog, itemId: string, stattrak?: boolean): { type: ContractType; rarity: Rarity; stattrak: boolean }[] {
  const sts = stattrak == null ? [false, true] : [stattrak];
  const skin = catalog.skins[itemId];
  if (skin && skin.kind === 'weapon' && skin.rarity != null && skin.rarity > 0) {
    return sts.filter((st) => !st || skin.stattrak).map((st) => ({ type: 'standard', rarity: (skin.rarity! - 1) as Rarity, stattrak: st }));
  }
  const rare = catalog.rareItems[itemId];
  if (rare) return sts.filter((st) => !st || rare.stattrak).map((st) => ({ type: 'knife', rarity: 5, stattrak: st }));
  return [];
}

function targetWear(catalog: Catalog, itemId: string, avg: number): Wear {
  const skin = catalog.skins[itemId];
  const rare = catalog.rareItems[itemId];
  const min = skin?.minFloat ?? rare?.minFloat ?? 0;
  const max = skin?.maxFloat ?? rare?.maxFloat ?? 0;
  if (rare?.vanilla) return 0;
  return wearOf(outputFloat(avg, min, max));
}

/** Contract id: a short hash of type, StatTrak and the input multiset. */
export function contractId(type: ContractType, stattrak: boolean, specs: ContractInputSpec[]): string {
  const parts = specs.map((s) => `${s.skinId}${s.souvenir ? 'S' : ''}@${Number(s.float).toFixed(6)}`).sort();
  const text = `${type}|${stattrak ? 1 : 0}|${parts.join(',')}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

function materialize(catalog: Catalog, pricer: Pricer, f: Found, targetId?: string): GeneratedContract | null {
  const { group } = f;
  const specs: ContractInputSpec[] = [];
  const addFrom = (m: CollectionModel, k: number, idx: number) => {
    for (const ci of reconstruct(m.frontiers, k, idx)) {
      const c = m.cands[ci];
      specs.push({ skinId: c.skinId, float: c.float, ...(c.souvenir ? { souvenir: true } : {}) });
    }
  };
  addFrom(group.models[f.a], f.k, f.ia);
  if (f.b >= 0) addFrom(group.models[f.b], group.n - f.k, f.ib);
  const evaluation = evaluateContract(catalog, pricer, group.type, group.stattrak, specs);
  if (!evaluation.valid) return null;
  return { summary: summarize(evaluation, specs, targetId), evaluation };
}

export function summarize(ev: Evaluation, specs: ContractInputSpec[], targetId?: string): ContractSummary {
  const cols = new Map<string, { id: string; name: string; count: number }>();
  const inputs = new Map<string, ContractSummary['inputs'][number]>();
  for (const inp of ev.inputs) {
    const c = cols.get(inp.collectionId) ?? { id: inp.collectionId, name: inp.collectionName, count: 0 };
    c.count++;
    cols.set(inp.collectionId, c);
    const key = `${inp.skinId}@${inp.float}@${inp.souvenir}`;
    const e = inputs.get(key);
    if (e) e.count++;
    else
      inputs.set(key, {
        skinId: inp.skinId,
        name: inp.name,
        wear: inp.wear,
        float: inp.float,
        price: inp.price ?? 0,
        count: 1,
        listed: inp.listed,
        qty: inp.qty,
        image: inp.image,
        souvenir: inp.souvenir,
      });
  }
  const outs = ev.outcomes;
  const best = outs[0];
  const worst = outs[outs.length - 1];
  const target = targetId ? outs.find((o) => o.itemId === targetId) : undefined;
  return {
    id: contractId(ev.type, ev.stattrak, specs),
    type: ev.type,
    stattrak: ev.stattrak,
    inputRarity: ev.inputRarity ?? 0,
    collections: [...cols.values()].sort((a, b) => b.count - a.count),
    inputs: [...inputs.values()].sort((a, b) => b.count - a.count),
    cost: ev.cost,
    evNet: ev.evNet,
    evGross: ev.evGross,
    profit: ev.profit,
    roi: ev.roi,
    pProfit: ev.pProfit,
    avgNorm: ev.avgNorm,
    maxAvgNorm: ev.maxAvgNorm,
    unverifiedShare: ev.unverifiedShare,
    outcomeCount: outs.length,
    best: { itemId: best?.itemId ?? '', name: best?.name ?? '', wear: best?.wear ?? null, net: best?.net ?? 0, probability: best?.probability ?? 0, image: best?.image ?? '' },
    worst: { name: worst?.name ?? '', wear: worst?.wear ?? null, net: worst?.net ?? 0, probability: worst?.probability ?? 0 },
    warnings: ev.warnings,
    outcomeIds: outs.map((o) => o.itemId),
    ...(target ? { targetChance: target.probability, targetWear: target.wear } : {}),
  };
}
