// The site's data layer. Loads the data GitHub Actions publishes (data/*.json), checks for new runs,
// and runs the trade-up engine in the browser for details, the calculator, target searches and
// custom settings.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { evaluateContract } from '../../src/engine/contract.ts';
import type { GenerateOptions } from '../../src/engine/generator.ts';
import { buildItems } from '../../src/engine/items.ts';
import type { Items } from '../../src/engine/items.ts';
import { Pricer, steamListingUrl } from '../../src/engine/pricing.ts';
import { specsOf } from '../../src/engine/query.ts';
import type { Row } from '../../src/engine/query.ts';
import { decodeBook } from '../../src/engine/snapshot.ts';
import type { SiteMeta, SiteSnapshot } from '../../src/engine/snapshot.ts';
import type { Catalog, ContractInputSpec, ContractType, Evaluation, PriceBook, Settings } from '../../src/engine/types.ts';
import type { WorkerRequest, WorkerResponse } from './worker.ts';

export type Links = Record<string, { steam: string; skinport: string | null }>;
export type EvaluationWithLinks = Evaluation & { links: Links };
export interface Detail {
  summary: Row;
  evaluation: Evaluation;
  links: Links;
}

interface Site {
  loading: boolean;
  error: string | null;
  meta: SiteMeta | null;
  catalog: Catalog | null;
  /** Contracts shown in the list: the published run, or a run with your own settings. */
  rows: Row[];
  /** Settings in effect. */
  settings: Settings;
  /** True when your own settings are in effect (contracts were regenerated in this browser). */
  custom: boolean;
  generating: { fraction: number; label: string } | null;
  items: Items | null;
  refresh: () => Promise<void>;
  saveSettings: (s: Settings | null) => void;
  evaluate: (type: ContractType, stattrak: boolean, specs: ContractInputSpec[]) => EvaluationWithLinks | null;
  detail: (id: string) => Detail | null;
  target: (t: NonNullable<GenerateOptions['target']>) => Promise<Row[]>;
}

const SiteContext = createContext<Site | null>(null);
const SETTINGS_KEY = 'cscalc.settings.v1';
const POLL_MS = 2 * 60_000;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url.split('?')[0]}: ${res.status} ${res.statusText}`);
  return res.json() as Promise<T>;
}

function loadCustomSettings(): Settings | null {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null');
  } catch {
    return null;
  }
}

/** Put image URLs back (the published rows leave them out; the catalog has them). */
function withImages(rows: Row[], catalog: Catalog): Row[] {
  const img = (id: string) => catalog.skins[id]?.image ?? catalog.rareItems[id]?.image ?? '';
  for (const r of rows) {
    for (const i of r.inputs) if (!i.image) i.image = img(i.skinId);
    if (!r.best.image) r.best.image = img(r.best.itemId);
  }
  return rows;
}

export function SiteProvider({ children }: { children: ReactNode }) {
  const [meta, setMeta] = useState<SiteMeta | null>(null);
  const [snapshot, setSnapshot] = useState<SiteSnapshot | null>(null);
  const [book, setBook] = useState<PriceBook | null>(null);
  const [siteRows, setSiteRows] = useState<Row[]>([]);
  const [customRows, setCustomRows] = useState<Row[] | null>(null);
  const [customSettings, setCustomSettings] = useState<Settings | null>(loadCustomSettings);
  const [generating, setGenerating] = useState<{ fraction: number; label: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const workerRef = useRef<Worker | null>(null);
  const pending = useRef(new Map<number, { resolve: (rows: Row[]) => void; reject: (e: Error) => void; progress?: boolean }>());
  const nextId = useRef(1);
  const extraRows = useRef(new Map<string, Row>());
  const versionRef = useRef<string | null>(null);

  // ---- worker ----
  const worker = useCallback((): Worker => {
    if (!workerRef.current) {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<WorkerResponse>) => {
        const msg = e.data;
        const p = pending.current.get(msg.id);
        if (!p) return;
        if (msg.kind === 'progress') {
          if (p.progress) setGenerating({ fraction: msg.fraction, label: msg.label });
        } else if (msg.kind === 'done') {
          pending.current.delete(msg.id);
          p.resolve(msg.rows);
        } else {
          pending.current.delete(msg.id);
          p.reject(new Error(msg.message));
        }
      };
      workerRef.current = w;
    }
    return workerRef.current;
  }, []);

  const call = useCallback(
    (req: Omit<Extract<WorkerRequest, { kind: 'generate' }>, 'id'> | Omit<Extract<WorkerRequest, { kind: 'target' }>, 'id'>, progress = false) =>
      new Promise<Row[]>((resolve, reject) => {
        const id = nextId.current++;
        pending.current.set(id, { resolve, reject, progress });
        worker().postMessage({ ...req, id } as WorkerRequest);
      }),
    [worker],
  );

  // ---- loading ----
  const loadVersion = useCallback(
    async (m: SiteMeta) => {
      const v = encodeURIComponent(m.version);
      const [snap, rows] = await Promise.all([getJson<SiteSnapshot>(`data/snapshot.json?v=${v}`), getJson<Row[]>(`data/contracts.json?v=${v}`)]);
      const b = decodeBook(snap);
      worker().postMessage({ kind: 'init', snapshot: snap } satisfies WorkerRequest);
      versionRef.current = m.version;
      setSnapshot(snap);
      setBook(b);
      setSiteRows(withImages(rows, snap.catalog));
      setMeta(m);
    },
    [worker],
  );

  const refresh = useCallback(async () => {
    try {
      const m = await getJson<SiteMeta>(`data/meta.json?t=${Date.now()}`);
      if (m.version !== versionRef.current) await loadVersion(m);
      else setMeta(m);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [loadVersion]);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), POLL_MS);
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  useEffect(() => () => workerRef.current?.terminate(), []);

  // ---- settings ----
  const custom = !!customSettings && !!meta && JSON.stringify(customSettings) !== JSON.stringify(meta.settings);
  const settings: Settings | null = custom ? customSettings : (meta?.settings ?? null);

  // Your own settings: regenerate in the browser whenever the data or the settings change.
  useEffect(() => {
    if (!custom || !snapshot || !customSettings) {
      setCustomRows(null);
      return;
    }
    let alive = true;
    setGenerating({ fraction: 0, label: 'Starting' });
    call({ kind: 'generate', settings: customSettings }, true)
      .then((rows) => alive && setCustomRows(rows))
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setGenerating(null));
    return () => {
      alive = false;
    };
  }, [custom, snapshot, customSettings, call]);

  const saveSettings = useCallback((s: Settings | null) => {
    if (s) localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    else localStorage.removeItem(SETTINGS_KEY);
    setCustomSettings(s);
  }, []);

  // ---- engine in the browser ----
  const catalog = snapshot?.catalog ?? null;
  const pricer = useMemo(() => (catalog && book && settings ? new Pricer(catalog, book, settings) : null), [catalog, book, settings]);
  const items = useMemo(() => (catalog && book && settings ? buildItems(catalog, new Pricer(catalog, book, { ...settings, requireListedInputs: false })) : null), [catalog, book, settings]);

  const linksFor = useCallback(
    (ev: Evaluation): Links => {
      const names = [...ev.inputs.map((i) => i.marketName), ...ev.outcomes.map((o) => o.marketName)];
      return Object.fromEntries(names.map((m) => [m, { steam: steamListingUrl(m), skinport: book?.entries[m]?.url ?? null }]));
    },
    [book],
  );

  const evaluate = useCallback(
    (type: ContractType, stattrak: boolean, specs: ContractInputSpec[]) => {
      if (!catalog || !pricer) return null;
      const ev = evaluateContract(catalog, pricer, type, stattrak, specs);
      return { ...ev, links: linksFor(ev) };
    },
    [catalog, pricer, linksFor],
  );

  const rows = custom ? (customRows ?? []) : siteRows;
  const rowById = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);

  const detail = useCallback(
    (id: string): Detail | null => {
      const summary = rowById.get(id) ?? extraRows.current.get(id);
      if (!summary || !catalog || !pricer) return null;
      const evaluation = evaluateContract(catalog, pricer, summary.type, summary.stattrak, specsOf(summary));
      return { summary, evaluation, links: linksFor(evaluation) };
    },
    [rowById, catalog, pricer, linksFor],
  );

  const target = useCallback(
    async (t: NonNullable<GenerateOptions['target']>) => {
      if (!settings) throw new Error('Data is still loading.');
      const found = await call({ kind: 'target', settings, target: t, limit: 1000 });
      if (extraRows.current.size > 20000) extraRows.current.clear();
      for (const r of found) extraRows.current.set(r.id, r);
      return found;
    },
    [call, settings],
  );

  const value: Site = {
    loading,
    error,
    meta,
    catalog,
    rows,
    settings: settings ?? (meta?.settings as Settings),
    custom,
    generating,
    items,
    refresh,
    saveSettings,
    evaluate,
    detail,
    target,
  };
  return <SiteContext.Provider value={value}>{children}</SiteContext.Provider>;
}

export function useSite(): Site {
  const s = useContext(SiteContext);
  if (!s) throw new Error('useSite outside SiteProvider');
  return s;
}
