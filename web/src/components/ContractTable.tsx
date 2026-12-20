import type { Row } from '../api.ts';
import { chance, GOLD, money, pct, profitClass, RARITY_COLORS, rarityName, shortCollection, signedMoney, signedPct, wearText } from '../format.ts';
import { Thumb } from './EvaluationView.tsx';

export type SortKey = 'roi' | 'profit' | 'pProfit' | 'cost' | 'ev' | 'best' | 'target';

export function ContractKind({ row }: { row: Pick<Row, 'type' | 'inputRarity' | 'stattrak'> }) {
  const from = RARITY_COLORS[row.inputRarity];
  const knife = row.type === 'knife';
  const to = knife ? GOLD : RARITY_COLORS[Math.min(row.inputRarity + 1, 5)];
  return (
    <span className="kind">
      <span className="rarity-dot" style={{ background: from }} />
      <span className="kind-text">
        {rarityName(row.inputRarity)} → {knife ? '★ Knife/Gloves' : rarityName((row.inputRarity + 1) as Row['inputRarity'])}
      </span>
      <span className="rarity-dot" style={{ background: to }} />
      {row.stattrak && <span className="badge st">ST</span>}
    </span>
  );
}

function SortTh({ k, label, sort, dir, onSort, title }: { k: SortKey; label: string; sort: SortKey; dir: 'asc' | 'desc'; onSort: (k: SortKey) => void; title?: string }) {
  const active = sort === k;
  return (
    <th className={`num sortable ${active ? 'active' : ''}`} onClick={() => onSort(k)} title={title} aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      {label}
      <span className="sort-arrow">{active ? (dir === 'asc' ? '▲' : '▼') : ''}</span>
    </th>
  );
}

export function ContractTable({
  rows,
  sort,
  dir,
  onSort,
  onOpen,
  selectedId,
  showTarget,
}: {
  rows: Row[];
  sort: SortKey;
  dir: 'asc' | 'desc';
  onSort: (k: SortKey) => void;
  onOpen: (id: string) => void;
  selectedId: string | null;
  showTarget?: boolean;
}) {
  const p = { sort, dir, onSort };
  return (
    <div className="table-scroll">
      <table className="grid contracts">
        <thead>
          <tr>
            <th>Contract</th>
            <th>Inputs</th>
            <SortTh k="cost" label="Cost" {...p} />
            <SortTh k="ev" label="EV" title="Expected value after the sell fee" {...p} />
            <SortTh k="profit" label="Profit" title="Expected profit" {...p} />
            <SortTh k="roi" label="ROI" {...p} />
            <SortTh k="pProfit" label="P(profit)" title="Chance the outcome is worth more than the inputs cost" {...p} />
            {showTarget && <SortTh k="target" label="Target" title="Chance of the targeted item" {...p} />}
            <SortTh k="best" label="Best outcome" {...p} />
            <th title="Share of EV resting on prices without recent sales">Prices</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={`clickable ${selectedId === r.id ? 'selected' : ''}`} onClick={() => onOpen(r.id)}>
              <td>
                <ContractKind row={r} />
                {r.isNew && <span className="badge new">new</span>}
              </td>
              <td>
                <div className="inputs-cell">
                  <span className="thumbs">
                    {r.inputs.slice(0, 3).map((i, idx) => (
                      <Thumb key={idx} src={i.image} />
                    ))}
                  </span>
                  <span className="cols">
                    {r.collections.map((c) => (
                      <span key={c.id} className="col-chip">
                        <b>{c.count}×</b> {shortCollection(c.name)}
                      </span>
                    ))}
                    {r.inputs.some((i) => i.souvenir) && <span className="badge sv">Souvenir</span>}
                  </span>
                </div>
              </td>
              <td className="num">{money(r.cost)}</td>
              <td className="num">{money(r.evNet)}</td>
              <td className={`num ${profitClass(r.profit)}`}>{signedMoney(r.profit)}</td>
              <td className={`num strong ${profitClass(r.roi)}`}>{signedPct(r.roi)}</td>
              <td className="num">{pct(r.pProfit, 0)}</td>
              {showTarget && <td className="num">{r.targetChance != null ? `${chance(r.targetChance)} ${wearText(r.targetWear ?? null)}` : '—'}</td>}
              <td>
                <div className="item best">
                  <Thumb src={r.best.image} />
                  <span>
                    <span className="best-name">{r.best.name}</span>
                    <span className="muted small">
                      {' '}
                      {r.best.wear != null ? wearText(r.best.wear) : ''} {money(r.best.net)} · {chance(r.best.probability)}
                    </span>
                  </span>
                </div>
              </td>
              <td>
                <span className={`conf ${r.unverifiedShare <= 0.001 ? 'sales' : r.unverifiedShare <= 0.25 ? 'listing' : 'estimate'}`} title={`${pct(r.unverifiedShare, 0)} of EV from prices without recent sales`}>
                  {r.unverifiedShare <= 0.001 ? 'sales' : `${pct(r.unverifiedShare, 0)} est.`}
                </span>
                {r.warnings.length > 0 && (
                  <span className="warn-dot" title={r.warnings.join('\n')}>
                    {r.warnings.length}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
