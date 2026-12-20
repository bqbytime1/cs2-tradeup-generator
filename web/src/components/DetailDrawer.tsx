import { useEffect, useMemo } from 'react';
import type { Detail } from '../api.ts';
import { ago, shortCollection } from '../format.ts';
import { useSite } from '../site.tsx';
import { ContractKind } from './ContractTable.tsx';
import { EvaluationView } from './EvaluationView.tsx';

export function DetailDrawer({ id, onClose, onOpenInCalculator }: { id: string; onClose: () => void; onOpenInCalculator: (d: Detail) => void }) {
  const site = useSite();
  const detail = useMemo(() => site.detail(id), [site.detail, id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <aside className="drawer" aria-label="Contract details">
      <div className="drawer-head">
        <div>
          {detail ? (
            <>
              <ContractKind row={detail.summary} />
              <div className="drawer-sub">
                {detail.summary.collections.map((c) => `${c.count}× ${shortCollection(c.name)}`).join(' · ')}
                {detail.summary.firstSeen && <span className="muted"> · first seen {ago(detail.summary.firstSeen)}</span>}
              </div>
            </>
          ) : (
            <span className="muted">{site.loading ? 'Loading…' : 'Contract not found'}</span>
          )}
        </div>
        <div className="drawer-actions">
          {detail && (
            <button className="btn" onClick={() => onOpenInCalculator(detail)} title="Edit floats and prices of this contract">
              Open in calculator
            </button>
          )}
          <button className="btn icon" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
      </div>
      <div className="drawer-body">
        {!detail && !site.loading && <p className="notice">This contract is no longer in the latest run. Prices changed since it was found.</p>}
        {detail && <EvaluationView ev={detail.evaluation} links={detail.links} />}
        {detail && (
          <p className="hint">
            Input floats are assumed from each input's wear tier (Settings → Assumed float within a wear tier). Before buying, check each listing's real float against the Max float column, or enter the real floats in the calculator.
          </p>
        )}
      </div>
    </aside>
  );
}
