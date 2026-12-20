// Builds the static site's data: downloads skin data and prices, generates every contract, and writes
// web/public/data/{meta,snapshot,contracts}.json. Run by GitHub Actions on a schedule (`npm run data`).
// SITE_URL (the live site) lets new contracts be marked and first-seen times carry over between runs.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadCatalog, loadPrices, PRICES_MIN_AGE_MS } from '../data/sources.ts';
import { generate } from '../engine/generator.ts';
import { Pricer } from '../engine/pricing.ts';
import type { Row } from '../engine/query.ts';
import { encodePrices } from '../engine/snapshot.ts';
import type { SiteMeta, SiteSnapshot } from '../engine/snapshot.ts';
import { DEFAULT_SETTINGS } from '../engine/types.ts';

const OUT = path.resolve(import.meta.dirname, '../../web/public/data');
const SCHEDULE_MINUTES = Number(process.env.SCHEDULE_MINUTES ?? 15);
const SITE_URL = (process.env.SITE_URL ?? '').replace(/\/+$/, '');

async function previousRun(): Promise<{ firstSeen: Map<string, number>; ids: Set<string> } | null> {
  if (!SITE_URL) return null;
  try {
    const res = await fetch(`${SITE_URL}/data/contracts.json?t=${Date.now()}`, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return null;
    const rows = (await res.json()) as Row[];
    const firstSeen = new Map<string, number>();
    for (const r of rows) if (r.firstSeen) firstSeen.set(r.id, r.firstSeen);
    return { firstSeen, ids: new Set(rows.map((r) => r.id)) };
  } catch {
    return null;
  }
}

const t0 = Date.now();
const [catalog, book, prev] = await Promise.all([loadCatalog(), loadPrices(PRICES_MIN_AGE_MS), previousRun()]);
const settings = { ...DEFAULT_SETTINGS };
const pricer = new Pricer(catalog, book, settings);
const result = generate(catalog, pricer, settings);
const now = Date.now();

// Contracts as the table needs them. Images and outcome lists are dropped (the browser has the catalog).
const rows: Row[] = result.contracts.map(({ summary }) => {
  const { outcomeIds: _drop, ...rest } = summary;
  return {
    ...rest,
    outcomeIds: [],
    inputs: summary.inputs.map((i) => ({ ...i, image: '' })),
    best: { ...summary.best, image: '' },
    firstSeen: prev?.firstSeen.get(summary.id) ?? now,
    isNew: !!prev && !prev.ids.has(summary.id),
  };
});

const version = String(now);
const prices = encodePrices(book, catalog);
const snapshot: SiteSnapshot = {
  version,
  generatedAt: now,
  pricesFetchedAt: Math.round(book.fetchedAt),
  source: book.source,
  currency: book.currency,
  catalog,
  prices,
};
const meta: SiteMeta = {
  version,
  generatedAt: now,
  pricesFetchedAt: Math.round(book.fetchedAt),
  source: book.source,
  scheduleMinutes: SCHEDULE_MINUTES,
  settings,
  stats: result.stats,
  counts: {
    skins: Object.keys(catalog.skins).length,
    collections: Object.keys(catalog.collections).length,
    prices: Object.keys(prices).length,
    contracts: rows.length,
  },
};

await mkdir(OUT, { recursive: true });
// Six decimals are plenty for money and chances, and keep the files small. Input floats stay exact so
// the browser re-evaluates a contract to the same result.
const round = (key: string, v: unknown) => (key !== 'float' && typeof v === 'number' && !Number.isInteger(v) ? Number(v.toFixed(6)) : v);
const write = async (name: string, data: unknown) => {
  const text = JSON.stringify(data, name === 'snapshot.json' ? undefined : round);
  await writeFile(path.join(OUT, name), text);
  return `${name} ${(text.length / 1024 / 1024).toFixed(2)} MB`;
};
const sizes = await Promise.all([write('snapshot.json', snapshot), write('contracts.json', rows), write('meta.json', meta)]);
console.log(
  `[data] ${rows.length} contracts (${result.stats.profitable} profitable, ${rows.filter((r) => r.isNew).length} new) in ${now - t0} ms · ${sizes.join(' · ')}`,
);
