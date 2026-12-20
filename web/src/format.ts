import { RARITY_SHORT, WEAR_SHORT } from '../../src/engine/types.ts';
import type { Rarity, Wear } from '../../src/engine/types.ts';

export const RARITY_COLORS = ['#b0c3d9', '#5e98d9', '#4b69ff', '#8847ff', '#d32ce6', '#eb4b4b'];
export const GOLD = '#e4ae39';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usdBig = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

export function money(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return Math.abs(n) >= 10000 ? usdBig.format(n) : usd.format(n);
}

export function signedMoney(n: number): string {
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${money(Math.abs(n))}`;
}

export function pct(n: number | null | undefined, digits = 1): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return `${(n * 100).toFixed(digits)}%`;
}

export function signedPct(n: number, digits = 1): string {
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n * 100).toFixed(digits)}%`;
}

export function chance(p: number): string {
  const v = p * 100;
  if (v >= 10) return `${v.toFixed(0)}%`;
  if (v >= 1) return `${v.toFixed(1)}%`;
  return `${v.toFixed(2)}%`;
}

const WEAR_CUTS = [0.07, 0.15, 0.38, 0.45];

/** A float with 4 decimals, or 6 when 4 would round it onto a wear boundary (0.149999 is not 0.1500). */
export function floatText(f: number | null | undefined, digits = 4): string {
  if (f == null || !Number.isFinite(f)) return '—';
  const short = f.toFixed(digits);
  const rounded = Number(short);
  for (const cut of WEAR_CUTS) {
    if ((f < cut && rounded >= cut) || (f >= cut && rounded < cut)) return f.toFixed(6);
  }
  return short;
}

export function wearText(w: Wear | null | undefined): string {
  return w == null ? '—' : WEAR_SHORT[w];
}

export function rarityName(r: Rarity): string {
  return RARITY_SHORT[r];
}

export function ago(ts: number | null | undefined, now = Date.now()): string {
  if (!ts) return 'never';
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

export function until(ts: number | null | undefined, now = Date.now()): string {
  if (!ts) return '—';
  const s = Math.max(0, Math.round((ts - now) / 1000));
  if (s < 60) return `${s}s`;
  return `${Math.round(s / 60)} min`;
}

export function profitClass(n: number): string {
  return n > 0 ? 'pos' : n < 0 ? 'neg' : '';
}

/** Trim the "The … Collection" wrapper for compact display. */
export function shortCollection(name: string): string {
  return name.replace(/^The /, '').replace(/ Collection$/, '');
}
