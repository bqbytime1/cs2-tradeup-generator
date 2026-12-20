// Runs the generator in the browser, off the main thread: custom-settings regeneration and target searches.
import { generate } from '../../src/engine/generator.ts';
import type { GenerateOptions } from '../../src/engine/generator.ts';
import { Pricer } from '../../src/engine/pricing.ts';
import type { Row } from '../../src/engine/query.ts';
import { decodeBook } from '../../src/engine/snapshot.ts';
import type { SiteSnapshot } from '../../src/engine/snapshot.ts';
import type { Catalog, PriceBook, Settings } from '../../src/engine/types.ts';

export type WorkerRequest =
  | { kind: 'init'; snapshot: SiteSnapshot }
  | { kind: 'generate'; id: number; settings: Settings }
  | { kind: 'target'; id: number; settings: Settings; target: NonNullable<GenerateOptions['target']>; limit: number };

export type WorkerResponse =
  | { kind: 'progress'; id: number; fraction: number; label: string }
  | { kind: 'done'; id: number; rows: Row[]; durationMs: number }
  | { kind: 'error'; id: number; message: string };

let catalog: Catalog | null = null;
let book: PriceBook | null = null;

const post = (msg: WorkerResponse) => (self as unknown as Worker).postMessage(msg);

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  if (msg.kind === 'init') {
    catalog = msg.snapshot.catalog;
    book = decodeBook(msg.snapshot);
    return;
  }
  if (!catalog || !book) {
    post({ kind: 'error', id: msg.id, message: 'Data is still loading.' });
    return;
  }
  try {
    let last = 0;
    const result = generate(catalog, new Pricer(catalog, book, msg.settings), msg.settings, {
      target: msg.kind === 'target' ? msg.target : undefined,
      limit: msg.kind === 'target' ? msg.limit : undefined,
      onProgress: (fraction, label) => {
        const now = performance.now();
        if (now - last < 80 && fraction < 1) return;
        last = now;
        post({ kind: 'progress', id: msg.id, fraction, label });
      },
    });
    const rows: Row[] = result.contracts.map((c) => ({ ...c.summary, firstSeen: null, isNew: false }));
    post({ kind: 'done', id: msg.id, rows, durationMs: result.stats.durationMs });
  } catch (err) {
    post({ kind: 'error', id: msg.id, message: (err as Error).message });
  }
};
