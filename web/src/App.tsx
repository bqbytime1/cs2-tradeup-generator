import { useCallback, useEffect, useState } from 'react';
import type { Detail } from './api.ts';
import { useSite } from './site.tsx';
import { CalculatorView } from './components/CalculatorView.tsx';
import type { CalcPreset } from './components/CalculatorView.tsx';
import { ContractsView } from './components/ContractsView.tsx';
import { DetailDrawer } from './components/DetailDrawer.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { TargetView } from './components/TargetView.tsx';
import { ago, until } from './format.ts';

type Tab = 'contracts' | 'target' | 'calculator' | 'settings';
const TABS: { id: Tab; label: string }[] = [
  { id: 'contracts', label: 'Contracts' },
  { id: 'target', label: 'Target an item' },
  { id: 'calculator', label: 'Calculator' },
  { id: 'settings', label: 'Settings' },
];

function tabFromHash(): Tab {
  const h = location.hash.replace('#', '') as Tab;
  return TABS.some((t) => t.id === h) ? h : 'contracts';
}

/** Re-render every few seconds so relative times stay current. */
function useTick(ms: number): void {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

export function App() {
  const site = useSite();
  const { meta } = site;
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [checking, setChecking] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [preset, setPreset] = useState<CalcPreset | null>(null);
  useTick(5000);

  useEffect(() => {
    const onHash = () => {
      setTab(tabFromHash());
      setOpenId(null);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = (t: Tab) => {
    location.hash = t;
    setTab(t);
    setOpenId(null);
  };

  const openInCalculator = useCallback((d: Detail) => {
    setPreset({
      type: d.evaluation.type,
      stattrak: d.evaluation.stattrak,
      inputs: d.evaluation.inputs.map((i) => ({ skinId: i.skinId, float: i.float, souvenir: i.souvenir })),
    });
    setOpenId(null);
    location.hash = 'calculator';
    setTab('calculator');
  }, []);
  const clearPreset = useCallback(() => setPreset(null), []);
  const closeDrawer = useCallback(() => setOpenId(null), []);

  const profitable = site.rows.reduce((n, r) => n + (r.profit > 0 ? 1 : 0), 0);
  const nextAt = meta ? meta.generatedAt + meta.scheduleMinutes * 60_000 : null;
  const overdue = nextAt != null && Date.now() > nextAt + 5 * 60_000;
  const checkNow = async () => {
    setChecking(true);
    await site.refresh();
    setChecking(false);
  };
  return (
    <div className={`app ${openId ? 'with-drawer' : ''}`}>
      <header className="topbar">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">
            <rect width="32" height="32" rx="7" fill="#1d232c" />
            <path d="M8 22l6-6 4 4 7-9" stroke="#3ccf8e" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>CS2 Trade-Up Generator</span>
        </div>
        <nav className="tabs" aria-label="Sections">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => go(t.id)} aria-current={tab === t.id ? 'page' : undefined}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="status">
          {!meta ? (
            site.error ? (
              <span className="neg" title={site.error}>
                Couldn't load data
              </span>
            ) : (
              <span className="muted">Loading…</span>
            )
          ) : site.generating ? (
            <span className="running">
              <span className="progress">
                <span style={{ width: `${Math.round(site.generating.fraction * 100)}%` }} />
              </span>
              {site.generating.label || 'Generating'}…
            </span>
          ) : (
            <span className="muted" title={`Contracts generated ${new Date(meta.generatedAt).toLocaleString()} from Skinport prices fetched ${new Date(meta.pricesFetchedAt).toLocaleString()}.`}>
              <b className="pos">{profitable.toLocaleString()}</b> profitable of {site.rows.length.toLocaleString()}
              {site.custom && <span className="tag">your settings</span>} ·{' '}
              <span className={Date.now() - meta.pricesFetchedAt > 60 * 60_000 ? 'warn' : undefined}>prices {ago(meta.pricesFetchedAt)}</span> ·{' '}
              {overdue ? 'next update overdue' : `next update in ~${until(nextAt)}`}
            </span>
          )}
          <button className="btn small" disabled={checking} onClick={() => void checkNow()} title="Check for a newer price update (the site updates on a schedule)">
            {checking ? 'Checking…' : 'Check now'}
          </button>
        </div>
      </header>

      <main className="main">
        {tab === 'contracts' && <ContractsView onOpen={setOpenId} selectedId={openId} />}
        {tab === 'target' && <TargetView onOpen={setOpenId} selectedId={openId} />}
        {tab === 'calculator' && <CalculatorView preset={preset} onPresetUsed={clearPreset} />}
        {tab === 'settings' && <SettingsView />}
      </main>

      <footer className="footer">
        An analysis tool: it never buys, sells or trades skins. Prices from{' '}
        <a href="https://skinport.com" target="_blank" rel="noreferrer">
          Skinport
        </a>
        , skin data from{' '}
        <a href="https://github.com/ByMykel/CSGO-API" target="_blank" rel="noreferrer">
          ByMykel CSGO-API
        </a>
        . Not affiliated with Valve. Expected values are estimates, not promises.
      </footer>

      {openId && <DetailDrawer id={openId} onClose={closeDrawer} onOpenInCalculator={openInCalculator} />}
    </div>
  );
}
