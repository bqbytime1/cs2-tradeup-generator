// Filtering, sorting and paging of generated contracts (runs in the browser).
import type { ContractSummary } from './types.ts';

export type Row = ContractSummary & { firstSeen: number | null; isNew: boolean };

export interface ContractQuery {
  type?: 'all' | 'standard' | 'knife';
  rarity?: number | null;
  stattrak?: 'any' | 'yes' | 'no';
  minRoi?: number | null;
  minProfit?: number | null;
  minPProfit?: number | null;
  minCost?: number | null;
  maxCost?: number | null;
  maxUnverified?: number | null;
  noSouvenirs?: boolean;
  text?: string;
  newOnly?: boolean;
  bestPerMix?: boolean;
  sort?: SortKey;
  dir?: 'asc' | 'desc';
}

export type SortKey = 'roi' | 'profit' | 'pProfit' | 'cost' | 'ev' | 'best' | 'target' | 'perDollar';

export const SORTS: Record<SortKey, (s: ContractSummary) => number> = {
  roi: (s) => s.roi,
  profit: (s) => s.profit,
  pProfit: (s) => s.pProfit,
  cost: (s) => s.cost,
  ev: (s) => s.evNet,
  best: (s) => s.best.net,
  target: (s) => s.targetChance ?? 0,
  perDollar: (s) => (s.targetChance ?? 0) / Math.max(s.cost, 0.01),
};

export function filterContracts<T extends Row>(list: T[], q: ContractQuery): T[] {
  const text = (q.text ?? '').trim().toLowerCase();
  const terms = text ? text.split(/\s+/) : [];
  return list.filter((s) => {
    if (q.type && q.type !== 'all' && s.type !== q.type) return false;
    if (q.rarity != null && s.inputRarity !== q.rarity) return false;
    if (q.stattrak === 'yes' && !s.stattrak) return false;
    if (q.stattrak === 'no' && s.stattrak) return false;
    if (q.minRoi != null && s.roi < q.minRoi) return false;
    if (q.minProfit != null && s.profit < q.minProfit) return false;
    if (q.minPProfit != null && s.pProfit < q.minPProfit) return false;
    if (q.minCost != null && s.cost < q.minCost) return false;
    if (q.maxCost != null && s.cost > q.maxCost) return false;
    if (q.maxUnverified != null && s.unverifiedShare > q.maxUnverified) return false;
    if (q.noSouvenirs && s.inputs.some((i) => i.souvenir)) return false;
    if (q.newOnly && !s.isNew) return false;
    if (terms.length) {
      const hay = `${s.collections.map((c) => c.name).join(' ')} ${s.inputs.map((i) => i.name).join(' ')} ${s.best.name}`.toLowerCase();
      if (!terms.every((t) => hay.includes(t))) return false;
    }
    return true;
  });
}

export function sortContracts<T extends Row>(list: T[], q: ContractQuery): T[] {
  const f = SORTS[q.sort ?? 'roi'] ?? SORTS.roi;
  const dir = q.dir === 'asc' ? 1 : -1;
  let sorted = [...list].sort((a, b) => dir * (f(a) - f(b)));
  if (q.bestPerMix) {
    const seen = new Set<string>();
    sorted = sorted.filter((s) => {
      const mix = `${s.type}|${s.stattrak}|${s.inputRarity}|${s.collections.map((c) => c.id).sort().join('+')}`;
      if (seen.has(mix)) return false;
      seen.add(mix);
      return true;
    });
  }
  return sorted;
}

/** The input specs of a contract, rebuilt from its summary. */
export function specsOf(s: Pick<ContractSummary, 'inputs'>): { skinId: string; float: number; souvenir?: boolean }[] {
  const out: { skinId: string; float: number; souvenir?: boolean }[] = [];
  for (const i of s.inputs) for (let n = 0; n < i.count; n++) out.push({ skinId: i.skinId, float: i.float, ...(i.souvenir ? { souvenir: true } : {}) });
  return out;
}
