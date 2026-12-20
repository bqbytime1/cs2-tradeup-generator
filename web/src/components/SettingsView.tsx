import { useEffect, useState } from 'react';
import type { Settings } from '../api.ts';
import { ago, until } from '../format.ts';
import { useSite } from '../site.tsx';

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <div className="field-label">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </div>
      <div className="field-control">{children}</div>
    </div>
  );
}

/** Keep numbers in sensible ranges (they arrive from free-typed inputs). */
function clean(s: Settings, excludedText: string): Settings {
  const clamp = (v: number, lo: number, hi: number, d: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  return {
    ...s,
    sellFeePct: clamp(s.sellFeePct, 0, 50, 8),
    dopplerGemChance: clamp(s.dopplerGemChance, 0, 0.25, 0.02),
    floatPosition: clamp(s.floatPosition, 0, 1, 1),
    maxInputPrice: clamp(s.maxInputPrice, 0, 1e6, 0),
    minRoiFloor: clamp(s.minRoiFloor, -1, 10, -0.5),
    maxResults: Math.round(clamp(s.maxResults, 100, 20000, 5000)),
    excludedCollections: excludedText
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean),
  };
}

export function SettingsView() {
  const site = useSite();
  const { meta } = site;
  const siteSettings = meta?.settings ?? null;
  const current = site.settings ?? null;
  const [s, setS] = useState<Settings | null>(current);
  const [excludedText, setExcludedText] = useState(current?.excludedCollections.join('\n') ?? '');
  const [msg, setMsg] = useState<string | null>(null);

  // Fill the form once the data has loaded.
  useEffect(() => {
    if (!s && current) {
      setS(current);
      setExcludedText(current.excludedCollections.join('\n'));
    }
  }, [s, current]);

  if (!s || !siteSettings || !current) return <div className="view empty">Loading settings…</div>;

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  const next = clean(s, excludedText);
  const dirty = JSON.stringify(next) !== JSON.stringify(current);

  const flash = (text: string) => {
    setMsg(text);
    setTimeout(() => setMsg(null), 5000);
  };
  const save = () => {
    const same = JSON.stringify(next) === JSON.stringify(siteSettings);
    site.saveSettings(same ? null : next);
    setS(next);
    setExcludedText(next.excludedCollections.join('\n'));
    flash(same ? 'These are the site defaults: showing the published contracts.' : 'Saved in this browser. Contracts are being regenerated with your settings.');
  };
  const restore = () => {
    site.saveSettings(null);
    setS(siteSettings);
    setExcludedText(siteSettings.excludedCollections.join('\n'));
    flash('Back to the site defaults and the published contracts.');
  };
  const stats = meta?.stats;

  return (
    <div className="view settings">
      <div className="settings-grid">
        <section className="card">
          <h3>Valuation</h3>
          <Field label="Sell fee" hint="Taken from every outcome's value. Skinport charges sellers about 8%, Steam about 15%.">
            <input type="number" step="0.5" min="0" max="50" value={s.sellFeePct} onChange={(e) => set('sellFeePct', Number(e.target.value))} /> %
          </Field>
          <Field label="Output value" hint="Prices with fewer than 3 sales fall back to the lower of the lowest listing and Skinport's estimate.">
            <select value={s.outputPriceSource} onChange={(e) => set('outputPriceSource', e.target.value as Settings['outputPriceSource'])}>
              <option value="median7">Median sale price (7 days, then 30, then 90)</option>
              <option value="suggested">Skinport suggested price</option>
              <option value="lowest">Lowest current listing</option>
            </select>
          </Field>
          <Field label="Doppler gem chance" hint="Chance of each gem phase (Ruby, Sapphire, Black Pearl, Emerald). Phases 1–4 share the rest. Valve publishes no exact odds.">
            <input type="number" step="0.005" min="0" max="0.25" value={s.dopplerGemChance} onChange={(e) => set('dopplerGemChance', Number(e.target.value))} />
          </Field>
        </section>

        <section className="card">
          <h3>Inputs</h3>
          <Field label="Assumed float within a wear tier" hint="1 = the top of the tier, which the cheapest listing of that wear always meets. 0 = the bottom (optimistic: low-float copies cost more).">
            <input type="range" min="0" max="1" step="0.05" value={s.floatPosition} onChange={(e) => set('floatPosition', Number(e.target.value))} />
            <span className="mono">{s.floatPosition.toFixed(2)}</span>
          </Field>
          <Field label="Only listed inputs" hint="Buy inputs at their lowest live listing. Off: unlisted inputs use a reference price.">
            <input type="checkbox" checked={s.requireListedInputs} onChange={(e) => set('requireListedInputs', e.target.checked)} />
          </Field>
          <Field label="Respect listing counts" hint="Never plan to buy more copies of an input than are listed.">
            <input type="checkbox" checked={s.respectListingQuantity} onChange={(e) => set('respectListingQuantity', e.target.checked)} />
          </Field>
          <Field label="Souvenir inputs" hint="Since the 22 May 2026 update, Souvenirs can go into normal contracts; the result is a normal item.">
            <input type="checkbox" checked={s.includeSouvenirInputs} onChange={(e) => set('includeSouvenirInputs', e.target.checked)} />
          </Field>
          <Field label="Max price per input" hint="0 = no limit.">
            $ <input type="number" min="0" step="1" value={s.maxInputPrice} onChange={(e) => set('maxInputPrice', Number(e.target.value))} />
          </Field>
          <Field label="Excluded collections" hint="One per line. Inputs from these are never used. Armory “Limited Edition Item” is excluded by default because it isn't confirmed to be accepted.">
            <textarea rows={3} value={excludedText} onChange={(e) => setExcludedText(e.target.value)} />
          </Field>
        </section>

        <section className="card">
          <h3>Generation</h3>
          <Field label="Contract types">
            <label className="check">
              <input type="checkbox" checked={s.includeStandard} onChange={(e) => set('includeStandard', e.target.checked)} /> 10 skins → next rarity
            </label>
            <label className="check">
              <input type="checkbox" checked={s.includeKnife} onChange={(e) => set('includeKnife', e.target.checked)} /> 5 Coverts → knife/gloves
            </label>
          </Field>
          <Field label="Quality">
            <label className="check">
              <input type="checkbox" checked={s.includeNormal} onChange={(e) => set('includeNormal', e.target.checked)} /> Normal
            </label>
            <label className="check">
              <input type="checkbox" checked={s.includeStattrak} onChange={(e) => set('includeStattrak', e.target.checked)} /> StatTrak™
            </label>
          </Field>
          <Field label="Keep contracts with ROI from" hint="Worse contracts are discarded during the search.">
            <input type="number" step="5" min="-100" value={Math.round(s.minRoiFloor * 100)} onChange={(e) => set('minRoiFloor', Number(e.target.value) / 100)} /> %
          </Field>
          <Field label="Contracts kept per run" hint="Split across rarities, StatTrak and contract types.">
            <input type="number" step="500" min="100" max="20000" value={s.maxResults} onChange={(e) => set('maxResults', Number(e.target.value))} />
          </Field>
        </section>

        <section className="card">
          <h3>Data</h3>
          <dl className="kv">
            <dt>Prices</dt>
            <dd>
              {meta?.source ?? '—'} · {meta?.counts.prices.toLocaleString() ?? 0} items · fetched {ago(meta?.pricesFetchedAt)}
            </dd>
            <dt>Skin data</dt>
            <dd>
              ByMykel CSGO-API · {meta?.counts.skins.toLocaleString() ?? 0} skins in {meta?.counts.collections ?? 0} collections
            </dd>
            <dt>Last run</dt>
            <dd>
              {ago(meta?.generatedAt)}
              {stats && ` · ${stats.durationMs} ms · ${stats.contractsEvaluated.toLocaleString()} evaluated · ${stats.pairsSearched.toLocaleString()} of ${stats.pairsConsidered.toLocaleString()} collection pairs searched`}
            </dd>
            <dt>Next run</dt>
            <dd>
              {meta ? `in about ${until(meta.generatedAt + meta.scheduleMinutes * 60_000)}` : '—'}
              <span className="muted"> · prices are re-downloaded and contracts regenerated every {meta?.scheduleMinutes ?? 15} minutes</span>
            </dd>
          </dl>
          <p className="hint">
            Your settings stay in this browser. With settings other than the site's, contracts are regenerated on your device each time new prices arrive. This tool only analyses: it never buys, sells or trades anything.
          </p>
        </section>
      </div>

      <div className="settings-actions">
        <button className="btn primary" disabled={!dirty} onClick={save}>
          Save and regenerate
        </button>
        <button className="btn ghost" disabled={!site.custom && !dirty} onClick={restore}>
          Restore site defaults
        </button>
        {site.custom && !msg && <span className="muted">Using your own settings.</span>}
        {msg && <span className="pos">{msg}</span>}
      </div>
    </div>
  );
}
