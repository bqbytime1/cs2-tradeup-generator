import type { Wear } from './types.ts';

/** Wear tier lower bounds: FN [0, .07), MW [.07, .15), FT [.15, .38), WW [.38, .45), BS [.45, 1]. */
export const WEAR_BOUNDS = [0, 0.07, 0.15, 0.38, 0.45, 1] as const;
/** The four boundaries between tiers. */
export const WEAR_CUTS = [0.07, 0.15, 0.38, 0.45] as const;

export function wearOf(float: number): Wear {
  if (float < 0.07) return 0;
  if (float < 0.15) return 1;
  if (float < 0.38) return 2;
  if (float < 0.45) return 3;
  return 4;
}

/** The wear tiers a skin with this float range can have. */
export function wearsFor(min: number, max: number): Wear[] {
  const out: Wear[] = [];
  for (let w = 0; w < 5; w++) {
    const lo = WEAR_BOUNDS[w];
    const hi = WEAR_BOUNDS[w + 1];
    // A tier is possible when its range overlaps [min, max]. The tier's own lower bound must be
    // below max (a skin whose max is 0.07 can only be FN) and its upper bound above min.
    if ((w === 0 || lo < max) && hi > min) out.push(w as Wear);
  }
  return out;
}

/** The float band [lo, hi] that a skin can have within a wear tier, or null if the tier is impossible. */
export function wearBand(min: number, max: number, wear: Wear): [number, number] | null {
  const lo = Math.max(WEAR_BOUNDS[wear], min);
  const hi = Math.min(WEAR_BOUNDS[wear + 1], max);
  if (hi <= lo) return null;
  return [lo, hi];
}

/** Position of a float within the skin's own float range, 0..1. CS2 averages these, not raw floats. */
export function normalize(float: number, min: number, max: number): number {
  if (max <= min) return 0;
  return (float - min) / (max - min);
}

/** The output float for an average normalized input float, as an IEEE single (CS2 stores floats as float32). */
export function outputFloat(avgNorm: number, min: number, max: number): number {
  return Math.fround(min + avgNorm * (max - min));
}

/**
 * The average normalized input float at which an output with this float range crosses each wear
 * boundary. An output's wear gets worse once avgNorm >= the returned value.
 */
export function breakpointsFor(min: number, max: number): number[] {
  if (max <= min) return [];
  const out: number[] = [];
  for (const cut of WEAR_CUTS) {
    const t = (cut - min) / (max - min);
    if (t > 0 && t < 1) out.push(t);
  }
  return out;
}

/** Whether a float sits within 1e-6 of a wear boundary, where float32 rounding could change the tier. */
export function isBorderline(float: number): boolean {
  for (const cut of WEAR_CUTS) if (Math.abs(float - cut) < 1e-6) return true;
  return false;
}
