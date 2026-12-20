import type { Evaluation, Outcome } from '../../../src/engine/types.ts';
import { WEAR_NAMES } from '../../../src/engine/types.ts';
import { chance, floatText, GOLD, money, pct, profitClass, RARITY_COLORS, shortCollection, signedMoney, signedPct, wearText } from '../format.ts';

const CUTS = [0.07, 0.15, 0.38, 0.45];

function steamUrl(marketName: string): string {
  return `https://steamcommunity.com/market/listings/730/${encodeURIComponent(marketName)}`;
}

export function MarketLinks({ name, links }: { name: string; links?: Record<string, { steam: string; skinport: string | null }> }) {
  const l = links?.[name];
  return (
    <span className="links">
      <a href={l?.steam ?? steamUrl(name)} target="_blank" rel="noreferrer" title="Steam Community Market">
        Steam
      </a>
      {l?.skinport && (
        <a href={l.skinport} target="_blank" rel="noreferrer" title="Skinport listing">
          Skinport
        </a>
      )}
    </span>
  );
}

export function Thumb({ src, kind }: { src: string; kind?: string }) {
  if (!src) return <span className={`thumb empty ${kind ?? ''}`} />;
  return <img className="thumb" src={src} alt="" loading="lazy" />;
}

const CONFIDENCE_TEXT: Record<Outcome['confidence'], string> = {
  sales: 'Median of recent sales',
  listing: 'No recent sales: lowest listing',
  estimate: "No recent sales: Skinport's estimate",
  none: 'No price found: valued at $0',
};

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="tile">
      <div className="tile-label">{label}</div>
      <div className={`tile-value ${tone ?? ''}`}>{value}</div>
      {sub && <div className="tile-sub">{sub}</div>}
    </div>
  );
}

/** Where the contract's average normalized float sits, and where each outcome changes wear. */
export function FloatBar({ ev }: { ev: Evaluation }) {
  const marks: { t: number; label: string }[] = [];
  for (const o of ev.outcomes) {
    if (!o.range) continue;
    const [min, max] = o.range;
    if (max <= min) continue;
    CUTS.forEach((cut, i) => {
      const t = (cut - min) / (max - min);
      if (t > 0 && t < 1) marks.push({ t, label: `${o.name}: ${WEAR_NAMES[i]} → ${WEAR_NAMES[i + 1]} at ${t.toFixed(4)}` });
    });
  }
  const avg = Math.min(Math.max(ev.avgNorm, 0), 1);
  const head = ev.maxAvgNorm ?? 1;
  return (
    <div className="floatbar-wrap">
      <div className="floatbar" role="img" aria-label={`Average normalized float ${avg.toFixed(4)}`}>
        <div className="floatbar-head" style={{ left: `${avg * 100}%`, width: `${Math.max(0, head - avg) * 100}%` }} />
        {marks.map((m, i) => (
          <div key={i} className="floatbar-mark" style={{ left: `${m.t * 100}%` }} title={m.label} />
        ))}
        <div className="floatbar-avg" style={{ left: `${avg * 100}%` }} title={`Average ${avg.toFixed(4)}`} />
      </div>
      <div className="floatbar-scale">
        <span>0</span>
        <span>0.25</span>
        <span>0.5</span>
        <span>0.75</span>
        <span>1</span>
      </div>
    </div>
  );
}

export function EvaluationView({
  ev,
  links,
  showInputs = true,
}: {
  ev: Evaluation;
  links?: Record<string, { steam: string; skinport: string | null }>;
  showInputs?: boolean;
}) {
  const headroom = ev.maxAvgNorm != null ? ev.maxAvgNorm - ev.avgNorm : null;
  const grouped = new Map<string, { input: Evaluation['inputs'][number]; count: number }>();
  for (const inp of ev.inputs) {
    const key = `${inp.skinId}|${inp.float}|${inp.souvenir}|${inp.price}`;
    const g = grouped.get(key);
    if (g) g.count++;
    else grouped.set(key, { input: inp, count: 1 });
  }
  const outColor = ev.type === 'knife' ? GOLD : ev.inputRarity != null ? RARITY_COLORS[Math.min(ev.inputRarity + 1, 5)] : undefined;

  return (
    <div className="evaluation">
      {ev.errors.length > 0 && (
        <ul className="notice error">
          {ev.errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      )}

      <div className="tiles">
        <Tile label="Input cost" value={money(ev.cost)} />
        <Tile label="Expected value" value={money(ev.evNet)} sub={`${money(ev.evGross)} before fees`} />
        <Tile label="Expected profit" value={signedMoney(ev.profit)} tone={profitClass(ev.profit)} />
        <Tile label="Return" value={signedPct(ev.roi)} tone={profitClass(ev.roi)} />
        <Tile label="Chance of profit" value={pct(ev.pProfit, 0)} sub={`σ ${money(ev.stdev)}`} />
      </div>

      <section className="section">
        <h3>Float</h3>
        <p className="float-line">
          Average normalized float <b className="mono">{floatText(ev.avgNorm)}</b>
          {headroom != null && headroom < 1e-4 ? (
            <>
              {' '}
              · at the edge: any higher input float drops an outcome a tier (inputs at the top of their wear tier still qualify)
            </>
          ) : headroom != null ? (
            <>
              {' '}
              · every outcome keeps its wear while the average stays below <b className="mono">{floatText(ev.maxAvgNorm)}</b> (headroom <span className="mono">{headroom.toFixed(4)}</span>)
            </>
          ) : (
            <> · no outcome can drop a wear tier</>
          )}
          {ev.upgradeAvgNorm != null && ev.upgradeEvNet != null && (
            <>
              {' '}
              · below <b className="mono">{floatText(ev.upgradeAvgNorm)}</b> an outcome upgrades (EV {money(ev.upgradeEvNet)})
            </>
          )}
        </p>
        <FloatBar ev={ev} />
        <p className="hint">
          Each input counts as its position within its own float range, (float − min) ÷ (max − min). Outputs land at min + average × (max − min). Ticks mark where an outcome changes wear.
        </p>
      </section>

      {showInputs && ev.inputs.length > 0 && (
        <section className="section">
          <h3>Inputs</h3>
          <div className="table-scroll">
            <table className="grid">
              <thead>
                <tr>
                  <th className="num">Qty</th>
                  <th>Item</th>
                  <th>Collection</th>
                  <th>Wear</th>
                  <th className="num" title="Float assumed for this input">Float</th>
                  <th className="num" title="Highest float this input can have (others unchanged) before an outcome drops a tier">Max float</th>
                  <th className="num">Price</th>
                  <th className="num" title="Listings on Skinport right now">Listed</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {[...grouped.values()].map(({ input: i, count }, idx) => (
                  <tr key={idx}>
                    <td className="num">{count}×</td>
                    <td className="item-cell">
                      <div className="item">
                        <Thumb src={i.image} />
                        <span className="item-name" title={i.name}>
                          {ev.stattrak && <span className="badge st">ST</span>}
                          {i.souvenir && <span className="badge sv">Souvenir</span>}
                          {i.name}
                        </span>
                      </div>
                    </td>
                    <td className="muted">{shortCollection(i.collectionName)}</td>
                    <td>{wearText(i.wear)}</td>
                    <td className="num mono">{floatText(i.float)}</td>
                    <td className="num mono">{floatText(i.maxFloat)}</td>
                    <td className="num">
                      {money(i.price)}
                      {!i.listed && i.price != null && <span className="muted small"> ref</span>}
                    </td>
                    <td className="num muted">{i.qty}</td>
                    <td>
                      <MarketLinks name={i.marketName} links={links} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {ev.outcomes.length > 0 && (
        <section className="section">
          <h3>
            Outcomes <span className="muted">({ev.outcomes.length})</span>
          </h3>
          <div className="table-scroll">
            <table className="grid">
              <thead>
                <tr>
                  <th>Chance</th>
                  <th>Item</th>
                  <th className="num">Float</th>
                  <th>Wear</th>
                  <th className="num">Value</th>
                  <th className="num" title="Value after the sell fee">Net</th>
                  <th className="num" title="Net value minus the contract's cost">vs cost</th>
                  <th>Price basis</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {ev.outcomes.map((o) => {
                  const diff = o.net - ev.cost;
                  return (
                    <tr key={o.itemId}>
                      <td>
                        <div className="chance">
                          <div className="chance-bar" style={{ width: `${Math.min(100, o.probability * 100)}%`, background: outColor }} />
                          <span>{chance(o.probability)}</span>
                        </div>
                      </td>
                      <td className="item-cell">
                        <div className="item">
                          <Thumb src={o.image} kind={o.kind} />
                          <span className="item-text">
                            <span className="item-name" title={o.name}>
                              {ev.stattrak && <span className="badge st">ST</span>}
                              {o.name}
                            </span>
                            <span className="item-sub">{shortCollection(o.collectionName)}</span>
                          </span>
                        </div>
                      </td>
                      <td className="num mono">
                        {floatText(o.float)}
                        {o.borderline && (
                          <span className="warn-dot" title="Within 1e-6 of a wear boundary">
                            !
                          </span>
                        )}
                      </td>
                      <td>{o.wear == null ? <span className="muted">vanilla</span> : wearText(o.wear)}</td>
                      <td className="num">{money(o.value)}</td>
                      <td className="num">{money(o.net)}</td>
                      <td className={`num ${profitClass(diff)}`}>{signedMoney(diff)}</td>
                      <td>
                        <span className={`conf ${o.confidence}`} title={CONFIDENCE_TEXT[o.confidence]}>
                          {o.confidence}
                        </span>
                        <span className="muted small"> {o.volume30}/mo</span>
                      </td>
                      <td>
                        <MarketLinks name={o.marketName} links={links} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {ev.warnings.length > 0 && (
        <ul className="notice warn">
          {ev.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
