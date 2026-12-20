import { useEffect, useMemo, useState } from 'react';
import { filterContracts, sortContracts } from '../../../src/engine/query.ts';
import type { ContractQuery } from '../../../src/engine/query.ts';
import { RARITY_SHORT } from '../../../src/engine/types.ts';
import { useSite } from '../site.tsx';
import { ContractTable } from './ContractTable.tsx';
import type { SortKey } from './ContractTable.tsx';

interface Filters {
  type: 'all' | 'standard' | 'knife';
  rarity: string;
  stattrak: 'any' | 'yes' | 'no';
  minRoi: string;
  minPProfit: string;
  minCost: string;
  maxCost: string;
  confidence: 'any' | 'mostly' | 'all';
  souvenir: 'any' | 'no';
  q: string;
  bestPerMix: boolean;
  newOnly: boolean;
  sort: SortKey;
  dir: 'asc' | 'desc';
}

const DEFAULTS: Filters = {
  type: 'all',
  rarity: 'all',
  stattrak: 'any',
  minRoi: '',
  minPProfit: '',
  minCost: '',
  maxCost: '',
  confidence: 'mostly',
  souvenir: 'any',
  q: '',
  bestPerMix: true,
  newOnly: false,
  sort: 'roi',
  dir: 'desc',
};

const KEY = 'cscalc.filters.v1';
const PAGE = 100;

function loadFilters(): Filters {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
}

const num = (v: string) => (v.trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export function toQuery(f: Filters): ContractQuery {
  return {
    type: f.type,
    rarity: f.rarity === 'all' ? null : Number(f.rarity),
    stattrak: f.stattrak,
    minRoi: num(f.minRoi) == null ? null : num(f.minRoi)! / 100,
    minPProfit: num(f.minPProfit) == null ? null : num(f.minPProfit)! / 100,
    minCost: num(f.minCost),
    maxCost: num(f.maxCost),
    maxUnverified: f.confidence === 'mostly' ? 0.25 : f.confidence === 'all' ? 0.001 : null,
    noSouvenirs: f.souvenir === 'no',
    text: f.q,
    bestPerMix: f.bestPerMix,
    newOnly: f.newOnly,
    sort: f.sort,
    dir: f.dir,
  };
}

export function ContractsView({ onOpen, selectedId }: { onOpen: (id: string) => void; selectedId: string | null }) {
  const site = useSite();
  const [f, setF] = useState<Filters>(loadFilters);
  const [shown, setShown] = useState(PAGE);
  const [qInput, setQInput] = useState(f.q);

  useEffect(() => localStorage.setItem(KEY, JSON.stringify(f)), [f]);
  useEffect(() => {
    const t = setTimeout(() => setF((old) => (old.q === qInput ? old : { ...old, q: qInput })), 200);
    return () => clearTimeout(t);
  }, [qInput]);
  useEffect(() => setShown(PAGE), [f]);

  const all = useMemo(() => {
    const q = toQuery(f);
    return sortContracts(filterContracts(site.rows, q), q);
  }, [site.rows, f]);
  const rows = all.slice(0, shown);
  const total = all.length;
  const loading = site.loading || (site.custom && !!site.generating);
  const stats = site.meta?.stats;

  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setF((old) => ({ ...old, [k]: v }));
  const onSort = (k: SortKey) => setF((old) => ({ ...old, sort: k, dir: old.sort === k && old.dir === 'desc' ? 'asc' : 'desc' }));

  return (
    <div className="view">
      <div className="filters">
        <label>
          <span>Contract</span>
          <select value={f.type} onChange={(e) => set('type', e.target.value as Filters['type'])}>
            <option value="all">All</option>
            <option value="standard">10 skins → next rarity</option>
            <option value="knife">5 Coverts → knife/gloves</option>
          </select>
        </label>
        <label>
          <span>Input rarity</span>
          <select value={f.rarity} onChange={(e) => set('rarity', e.target.value)}>
            <option value="all">All</option>
            {RARITY_SHORT.map((r, i) => (
              <option key={r} value={i}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>StatTrak</span>
          <select value={f.stattrak} onChange={(e) => set('stattrak', e.target.value as Filters['stattrak'])}>
            <option value="any">Both</option>
            <option value="no">Normal only</option>
            <option value="yes">StatTrak only</option>
          </select>
        </label>
        <label>
          <span>Prices</span>
          <select value={f.confidence} onChange={(e) => set('confidence', e.target.value as Filters['confidence'])} title="How much of the expected value may rest on prices without recent sales">
            <option value="any">Any</option>
            <option value="mostly">Mostly sales-backed</option>
            <option value="all">Sales-backed only</option>
          </select>
        </label>
        <label className="narrow">
          <span>Min ROI %</span>
          <input type="number" inputMode="decimal" value={f.minRoi} placeholder="any" onChange={(e) => set('minRoi', e.target.value)} />
        </label>
        <label className="narrow">
          <span>Min P(profit) %</span>
          <input type="number" inputMode="decimal" value={f.minPProfit} placeholder="any" onChange={(e) => set('minPProfit', e.target.value)} />
        </label>
        <label className="narrow">
          <span>Cost from $</span>
          <input type="number" inputMode="decimal" value={f.minCost} placeholder="0" onChange={(e) => set('minCost', e.target.value)} />
        </label>
        <label className="narrow">
          <span>to $</span>
          <input type="number" inputMode="decimal" value={f.maxCost} placeholder="any" onChange={(e) => set('maxCost', e.target.value)} />
        </label>
        <label className="grow">
          <span>Search</span>
          <input type="search" value={qInput} placeholder="Collection, input or outcome" onChange={(e) => setQInput(e.target.value)} />
        </label>
        <div className="checks">
          <label className="check" title="Show only the best contract for each collection mix">
            <input type="checkbox" checked={f.bestPerMix} onChange={(e) => set('bestPerMix', e.target.checked)} /> Best per mix
          </label>
          <label className="check" title="Skip contracts that use Souvenir inputs">
            <input type="checkbox" checked={f.souvenir === 'no'} onChange={(e) => set('souvenir', e.target.checked ? 'no' : 'any')} /> No Souvenirs
          </label>
          <label className="check" title="Only contracts that appeared in the latest run">
            <input type="checkbox" checked={f.newOnly} onChange={(e) => set('newOnly', e.target.checked)} /> New only
          </label>
          <button className="btn ghost" onClick={() => { setF(DEFAULTS); setQInput(''); }}>
            Reset
          </button>
        </div>
      </div>

      <div className="result-bar">
        <span>
          {loading ? (site.custom ? 'Generating with your settings…' : 'Loading…') : `${total.toLocaleString()} contract${total === 1 ? '' : 's'}`}
          {!loading && !site.custom && stats && (
            <span className="muted">
              {' '}
              · from {stats.contractsKept.toLocaleString()} kept of {stats.contractsEvaluated.toLocaleString()} evaluated
            </span>
          )}
          {!loading && site.custom && <span className="muted"> · generated in your browser with your settings</span>}
        </span>
        {site.error && <span className="neg">{site.error}</span>}
      </div>

      {rows.length === 0 ? (
        <div className="empty">{loading ? 'Loading contracts…' : 'No contracts match these filters.'}</div>
      ) : (
        <ContractTable rows={rows} sort={f.sort} dir={f.dir} onSort={onSort} onOpen={onOpen} selectedId={selectedId} />
      )}
      {rows.length < total && (
        <div className="more">
          <button className="btn" onClick={() => setShown((n) => n + PAGE)}>
            Show {Math.min(PAGE, total - rows.length)} more
          </button>
        </div>
      )}
    </div>
  );
}
