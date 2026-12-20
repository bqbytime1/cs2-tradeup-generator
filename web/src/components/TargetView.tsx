import { useMemo, useState } from 'react';
import { SORTS } from '../../../src/engine/query.ts';
import type { Row } from '../api.ts';
import type { Wear } from '../../../src/engine/types.ts';
import { WEAR_NAMES } from '../../../src/engine/types.ts';
import { chance, GOLD, money, RARITY_COLORS, rarityName, shortCollection } from '../format.ts';
import { useSite } from '../site.tsx';
import { ContractTable } from './ContractTable.tsx';
import type { SortKey } from './ContractTable.tsx';
import { ItemPicker } from './ItemPicker.tsx';
import type { PickerItem } from './ItemPicker.tsx';

export function TargetView({ onOpen, selectedId }: { onOpen: (id: string) => void; selectedId: string | null }) {
  const site = useSite();
  const items = site.items;
  const [itemId, setItemId] = useState<string | null>(null);
  const [st, setSt] = useState<'any' | 'no' | 'yes'>('any');
  const [maxWear, setMaxWear] = useState<string>('any');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey | 'perDollar'>('perDollar');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');

  const options = useMemo<PickerItem[]>(() => {
    if (!items) return [];
    const colName = new Map(items.collections.map((c) => [c.id, c.name]));
    const skins = items.skins
      .filter((s) => s.rarity >= 1)
      .map((s) => ({ id: s.id, name: s.name, sub: `${rarityName(s.rarity)} · ${shortCollection(colName.get(s.collectionId) ?? '')}`, image: s.image, color: RARITY_COLORS[s.rarity] }));
    const rare = items.rare.map((r) => ({ id: r.id, name: r.name, sub: r.kind === 'gloves' ? 'Gloves · 5-Covert contract' : 'Knife · 5-Covert contract', image: r.image, color: GOLD }));
    return [...rare, ...skins].sort((a, b) => a.name.localeCompare(b.name));
  }, [items]);

  const search = async () => {
    if (!itemId) return;
    setBusy(true);
    setError(null);
    try {
      const found = await site.target({
        itemId,
        ...(st === 'any' ? {} : { stattrak: st === 'yes' }),
        ...(maxWear === 'any' ? {} : { maxWear: Number(maxWear) as Wear }),
      });
      setRows(found);
    } catch (e) {
      setError((e as Error).message);
      setRows(null);
    } finally {
      setBusy(false);
    }
  };

  const sorted = useMemo(() => {
    if (!rows) return [];
    const f = SORTS[sort];
    const d = dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => d * (f(a) - f(b)));
  }, [rows, sort, dir]);

  const best = sorted[0];

  return (
    <div className="view">
      <div className="target-form">
        <label className="grow">
          <span>Item you want</span>
          <ItemPicker items={options} value={itemId} onChange={setItemId} placeholder={items ? 'Search a skin, knife or gloves…' : 'Loading items…'} />
        </label>
        <label>
          <span>StatTrak</span>
          <select value={st} onChange={(e) => setSt(e.target.value as typeof st)}>
            <option value="any">Either</option>
            <option value="no">Normal</option>
            <option value="yes">StatTrak</option>
          </select>
        </label>
        <label>
          <span>Wear at least</span>
          <select value={maxWear} onChange={(e) => setMaxWear(e.target.value)}>
            <option value="any">Any wear</option>
            {WEAR_NAMES.slice(0, 4).map((w, i) => (
              <option key={w} value={i}>
                {w}
                {i > 0 ? ' or better' : ''}
              </option>
            ))}
          </select>
        </label>
        <button className="btn primary" disabled={!itemId || busy} onClick={search}>
          {busy ? 'Searching…' : 'Find contracts'}
        </button>
      </div>
      <p className="hint">
        Searches every contract of one or two collections that can produce this item, keeping those that land it in the wear you ask for. Sorted by chance of the item per dollar spent.
      </p>

      {error && <p className="notice error">{error}</p>}
      {rows && rows.length === 0 && <div className="empty">No contract can produce this item with current listings{maxWear !== 'any' ? ' in that wear' : ''}.</div>}
      {rows && rows.length > 0 && (
        <>
          <div className="result-bar">
            <span>
              {rows.length} contracts
              {best?.targetChance != null && (
                <span className="muted">
                  {' '}
                  · top pick: {chance(best.targetChance)} for {money(best.cost)}
                </span>
              )}
            </span>
            <label className="inline">
              Sort{' '}
              <select
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as typeof sort);
                  setDir('desc');
                }}
              >
                <option value="perDollar">Chance per dollar</option>
                <option value="target">Chance of target</option>
                <option value="roi">ROI</option>
                <option value="profit">Profit</option>
                <option value="cost">Cost</option>
              </select>
            </label>
          </div>
          <ContractTable
            rows={sorted}
            sort={sort === 'perDollar' ? 'target' : sort}
            dir={dir}
            onSort={(k) => {
              if (k === sort) setDir(dir === 'desc' ? 'asc' : 'desc');
              else {
                setSort(k);
                setDir('desc');
              }
            }}
            onOpen={onOpen}
            selectedId={selectedId}
            showTarget
          />
        </>
      )}
    </div>
  );
}
