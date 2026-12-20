import { useEffect, useMemo, useState } from 'react';
import type { EvaluationWithLinks, ItemSkin } from '../api.ts';
import type { ContractType } from '../../../src/engine/types.ts';
import { floatText, money, RARITY_COLORS, rarityName, shortCollection, wearText } from '../format.ts';
import { useSite } from '../site.tsx';
import { EvaluationView } from './EvaluationView.tsx';
import { ItemPicker } from './ItemPicker.tsx';
import type { PickerItem } from './ItemPicker.tsx';

export interface CalcPreset {
  type: ContractType;
  stattrak: boolean;
  inputs: { skinId: string; float: number; souvenir?: boolean }[];
}

interface CalcRow {
  skinId: string | null;
  float: string;
  souvenir: boolean;
  price: string;
}

const emptyRow = (): CalcRow => ({ skinId: null, float: '', souvenir: false, price: '' });
const KEY = 'cscalc.calculator.v1';

function wearOfFloat(f: number): number {
  return f < 0.07 ? 0 : f < 0.15 ? 1 : f < 0.38 ? 2 : f < 0.45 ? 3 : 4;
}

function loadSaved(): { type: ContractType; stattrak: boolean; rows: CalcRow[] } {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s && Array.isArray(s.rows)) return s;
  } catch {
    /* ignore */
  }
  return { type: 'standard', stattrak: false, rows: Array.from({ length: 10 }, emptyRow) };
}

export function CalculatorView({ preset, onPresetUsed }: { preset: CalcPreset | null; onPresetUsed: () => void }) {
  const site = useSite();
  const items = site.items;
  const saved = useMemo(loadSaved, []);
  const [type, setType] = useState<ContractType>(saved.type);
  const [stattrak, setStattrak] = useState(saved.stattrak);
  const [rows, setRows] = useState<CalcRow[]>(saved.rows);
  const n = type === 'knife' ? 5 : 10;

  useEffect(() => {
    if (!preset) return;
    setType(preset.type);
    setStattrak(preset.stattrak);
    const size = preset.type === 'knife' ? 5 : 10;
    const next: CalcRow[] = preset.inputs.slice(0, size).map((i) => ({ skinId: i.skinId, float: String(Number(i.float.toFixed(6))), souvenir: !!i.souvenir, price: '' }));
    while (next.length < size) next.push(emptyRow());
    setRows(next);
    onPresetUsed();
  }, [preset, onPresetUsed]);

  useEffect(() => {
    setRows((r) => {
      if (r.length === n) return r;
      const next = r.slice(0, n);
      while (next.length < n) next.push(emptyRow());
      return next;
    });
  }, [n]);

  useEffect(() => localStorage.setItem(KEY, JSON.stringify({ type, stattrak, rows })), [type, stattrak, rows]);

  const skinById = useMemo(() => new Map((items?.skins ?? []).map((s) => [s.id, s])), [items]);
  const colById = useMemo(() => new Map((items?.collections ?? []).map((c) => [c.id, c])), [items]);
  const firstRarity = rows.map((r) => (r.skinId ? skinById.get(r.skinId)?.rarity : undefined)).find((r) => r != null);

  const options = useMemo<PickerItem[]>(() => {
    if (!items) return [];
    return items.skins
      .filter((s) => (type === 'knife' ? s.rarity === 5 && colById.get(s.collectionId)?.hasPool : s.rarity <= 4))
      .filter((s) => !stattrak || s.stattrak)
      .filter((s) => firstRarity == null || type === 'knife' || s.rarity === firstRarity)
      .map((s) => ({
        id: s.id,
        name: s.name,
        sub: `${rarityName(s.rarity)} · ${shortCollection(colById.get(s.collectionId)?.name ?? '')} · ${s.min}–${s.max}`,
        image: s.image,
        color: RARITY_COLORS[s.rarity],
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [items, type, stattrak, firstRarity, colById]);

  const priceFor = (skin: ItemSkin | undefined, row: CalcRow): number | null => {
    if (!skin) return null;
    const f = Number(row.float);
    if (row.float === '' || !Number.isFinite(f)) return null;
    const table = row.souvenir ? skin.prices.sv : stattrak ? skin.prices.st : skin.prices.n;
    return table?.[wearOfFloat(f)] ?? null;
  };

  // Evaluate whenever the inputs change (in the browser, so this is instant).
  const ev = useMemo<EvaluationWithLinks | null>(() => {
    const inputs = rows
      .filter((r) => r.skinId && r.float !== '' && Number.isFinite(Number(r.float)))
      .map((r) => ({
        skinId: r.skinId!,
        float: Number(r.float),
        ...(r.souvenir && !stattrak ? { souvenir: true } : {}),
        ...(r.price !== '' && Number.isFinite(Number(r.price)) ? { price: Number(r.price) } : {}),
      }));
    if (inputs.length === 0) return null;
    return site.evaluate(type, stattrak, inputs);
  }, [rows, type, stattrak, site.evaluate]);

  const update = (i: number, patch: Partial<CalcRow>) => setRows((r) => r.map((row, j) => (j === i ? { ...row, ...patch } : row)));
  const filled = rows.filter((r) => r.skinId).length;

  const fillDown = () => {
    const src = [...rows].reverse().find((r) => r.skinId);
    if (!src) return;
    setRows((r) => r.map((row) => (row.skinId ? row : { ...src })));
  };

  return (
    <div className="view calc">
      <div className="calc-head">
        <div className="seg" role="radiogroup" aria-label="Contract type">
          <button className={type === 'standard' ? 'on' : ''} onClick={() => setType('standard')} role="radio" aria-checked={type === 'standard'}>
            10 skins → next rarity
          </button>
          <button className={type === 'knife' ? 'on' : ''} onClick={() => setType('knife')} role="radio" aria-checked={type === 'knife'}>
            5 Coverts → knife/gloves
          </button>
        </div>
        <label className="check">
          <input type="checkbox" checked={stattrak} onChange={(e) => setStattrak(e.target.checked)} /> StatTrak™
        </label>
        <span className="muted">
          {filled}/{n} inputs
        </span>
        <span className="spacer" />
        <button className="btn" onClick={fillDown} disabled={filled === 0 || filled === n} title="Copy the last filled row into every empty row">
          Fill empty rows
        </button>
        <button className="btn ghost" onClick={() => setRows(Array.from({ length: n }, emptyRow))}>
          Clear
        </button>
      </div>

      <div className="calc-grid">
        <div className="calc-inputs">
          <table className="grid calc-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Skin</th>
                <th className="num">Float</th>
                <th>Wear</th>
                {!stattrak && <th title="Souvenir copy (allowed in normal contracts since May 2026)">Souv.</th>}
                <th className="num">Price</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => {
                const skin = row.skinId ? skinById.get(row.skinId) : undefined;
                const f = Number(row.float);
                const hasFloat = row.float !== '' && Number.isFinite(f);
                const outOfRange = skin && hasFloat && (f < skin.min || f > skin.max);
                const book = priceFor(skin, row);
                return (
                  <tr key={i}>
                    <td className="muted">{i + 1}</td>
                    <td className="picker-cell">
                      <ItemPicker
                        items={options}
                        value={row.skinId}
                        placeholder={items ? 'Search skin…' : 'Loading…'}
                        onChange={(id) => {
                          const s = id ? skinById.get(id) : undefined;
                          update(i, { skinId: id, souvenir: false, float: row.float === '' && s ? String(s.max) : row.float });
                        }}
                      />
                    </td>
                    <td className="num">
                      <input
                        className={`float-input ${outOfRange ? 'bad' : ''}`}
                        type="number"
                        step="0.0001"
                        min={skin?.min ?? 0}
                        max={skin?.max ?? 1}
                        value={row.float}
                        placeholder={skin ? `${skin.min}–${skin.max}` : '0.0000'}
                        onChange={(e) => update(i, { float: e.target.value })}
                        title={skin ? `Float range ${skin.min}–${skin.max}` : undefined}
                      />
                    </td>
                    <td>{hasFloat ? wearText(wearOfFloat(f) as 0) : <span className="muted">—</span>}</td>
                    {!stattrak && (
                      <td>
                        <input type="checkbox" disabled={!skin?.souvenir} checked={row.souvenir} onChange={(e) => update(i, { souvenir: e.target.checked })} aria-label="Souvenir" />
                      </td>
                    )}
                    <td className="num">
                      <input
                        className="price-input"
                        type="number"
                        step="0.01"
                        min="0"
                        value={row.price}
                        placeholder={book != null ? money(book).replace('$', '') : '—'}
                        onChange={(e) => update(i, { price: e.target.value })}
                        title="Leave empty to use the current lowest listing"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="hint">
            Enter each input's exact float (from its inspect link or listing) for an exact prediction. Leave a price empty to use the lowest current listing for that wear.
            {ev && ev.inputs.length > 0 && (
              <>
                {' '}
                Average normalized float: <b className="mono">{floatText(ev.avgNorm)}</b>.
              </>
            )}
          </p>
        </div>

        <div className="calc-result">
          {ev ? <EvaluationView ev={ev} links={ev.links} /> : <div className="empty">Pick skins and floats to see every outcome, its predicted float and wear, and the expected value.</div>}
        </div>
      </div>
    </div>
  );
}
