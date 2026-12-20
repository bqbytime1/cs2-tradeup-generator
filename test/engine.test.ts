import { describe, expect, it } from 'vitest';
import { evaluateContract } from '../src/engine/contract.ts';
import { assumedFloat, buildFrontiers, generate, pruneCandidates, reconstruct } from '../src/engine/generator.ts';
import type { Candidate } from '../src/engine/generator.ts';
import { outputValue, phaseWeights, priceKey, Pricer, rareMarketName, weaponMarketName } from '../src/engine/pricing.ts';
import type { ContractInputSpec, PriceEntry, RareItem, Wear } from '../src/engine/types.ts';
import { breakpointsFor, normalize, outputFloat, wearOf, wearsFor } from '../src/engine/wear.ts';
import { book, collection, entry, makeCatalog, priceRare, priceSkin, settings, skin } from './fixtures.ts';

describe('wear and float math', () => {
  it('assigns wear tiers at the CS2 boundaries', () => {
    expect(wearOf(0.0699999)).toBe(0);
    expect(wearOf(0.07)).toBe(1);
    expect(wearOf(0.15)).toBe(2);
    expect(wearOf(0.38)).toBe(3);
    expect(wearOf(0.45)).toBe(4);
    expect(wearOf(1)).toBe(4);
  });

  it('lists the wears a float range allows', () => {
    expect(wearsFor(0, 0.08)).toEqual([0, 1]);
    expect(wearsFor(0, 0.07)).toEqual([0]);
    expect(wearsFor(0.1, 0.7)).toEqual([1, 2, 3, 4]);
    expect(wearsFor(0.06, 0.8)).toEqual([0, 1, 2, 3, 4]);
  });

  it('normalizes floats to the skin range (CS2 formula)', () => {
    expect(normalize(0.01, 0, 0.08)).toBeCloseTo(0.125, 12);
    expect(normalize(0.35, 0.1, 0.6)).toBeCloseTo(0.5, 12);
    expect(outputFloat(0.5, 0, 0.8)).toBe(Math.fround(0.4));
  });

  it('finds the average normalized floats where an output changes wear', () => {
    expect(breakpointsFor(0, 1)).toEqual([0.07, 0.15, 0.38, 0.45]);
    const b = breakpointsFor(0.1, 0.7);
    expect(b).toHaveLength(3);
    expect(b[0]).toBeCloseTo(0.05 / 0.6, 12);
    expect(b[2]).toBeCloseTo(0.35 / 0.6, 12);
  });

  it('keeps assumed floats inside their tier', () => {
    const f = assumedFloat(0, 1, 1, 1)!;
    expect(wearOf(f)).toBe(1);
    expect(f).toBeGreaterThan(0.1499);
    expect(assumedFloat(0, 1, 1, 0)).toBe(0.07);
    expect(assumedFloat(0.1, 0.7, 0, 1)).toBeNull();
  });
});

// Collection A: inputs a1 (0-1), a2 (0.1-0.6); outputs A1 (0-1), A2 (0-0.5). Collection B: b1 -> B1 (0-0.8).
function standardFixture() {
  const a1 = skin('a1', 2, 'A');
  const a2 = skin('a2', 2, 'A', 0.1, 0.6);
  const A1 = skin('A1', 3, 'A');
  const A2 = skin('A2', 3, 'A', 0, 0.5);
  const b1 = skin('b1', 2, 'B');
  const B1 = skin('B1', 3, 'B', 0, 0.8);
  const lone = skin('c1', 2, 'C', 0, 1, { stattrak: false });
  const cov = skin('cov', 5, 'C');
  const catalog = makeCatalog(
    [a1, a2, A1, A2, b1, B1, lone, cov],
    [collection('A', [a1, a2, A1, A2]), collection('B', [b1, B1]), collection('C', [lone, cov])],
  );
  const e: Record<string, PriceEntry> = {};
  priceSkin(e, a1, (w) => [3, 1, 0.9, 0.85, 0.8][w]);
  priceSkin(e, a2, () => 0.5);
  priceSkin(e, b1, () => 0.8);
  priceSkin(e, A1, (w) => (w === 2 ? 10 : 15));
  priceSkin(e, A2, (w) => (w === 1 ? 20 : 25));
  priceSkin(e, B1, (w) => (w === 2 ? 5 : 7));
  return { catalog, book: book(e) };
}

describe('evaluateContract (standard)', () => {
  const { catalog, book: prices } = standardFixture();
  const pricer = new Pricer(catalog, prices, settings());
  const specs: ContractInputSpec[] = [
    ...Array.from({ length: 5 }, () => ({ skinId: 'a1', float: 0.1 })),
    ...Array.from({ length: 3 }, () => ({ skinId: 'a2', float: 0.35 })),
    ...Array.from({ length: 2 }, () => ({ skinId: 'b1', float: 0.3 })),
  ];
  const ev = evaluateContract(catalog, pricer, 'standard', false, specs);

  it('is valid', () => {
    expect(ev.errors).toEqual([]);
    expect(ev.valid).toBe(true);
  });

  it('weights outcomes by collection share, split evenly within a collection', () => {
    const p = Object.fromEntries(ev.outcomes.map((o) => [o.itemId, o.probability]));
    expect(p.A1).toBeCloseTo(0.4, 12);
    expect(p.A2).toBeCloseTo(0.4, 12);
    expect(p.B1).toBeCloseTo(0.2, 12);
    expect(ev.outcomes.reduce((s, o) => s + o.probability, 0)).toBeCloseTo(1, 12);
  });

  it('predicts output floats from the average normalized input float', () => {
    expect(ev.avgNorm).toBeCloseTo(0.26, 12);
    const o = Object.fromEntries(ev.outcomes.map((x) => [x.itemId, x]));
    expect(o.A1.float).toBeCloseTo(0.26, 6);
    expect(o.A1.wear).toBe(2);
    expect(o.A2.float).toBeCloseTo(0.13, 6);
    expect(o.A2.wear).toBe(1);
    expect(o.B1.float).toBeCloseTo(0.208, 6);
    expect(o.B1.wear).toBe(2);
  });

  it('computes cost, EV, profit and chance of profit', () => {
    expect(ev.cost).toBeCloseTo(5 * 1 + 3 * 0.5 + 2 * 0.8, 9);
    expect(ev.evNet).toBeCloseTo(0.4 * 10 + 0.4 * 20 + 0.2 * 5, 9);
    expect(ev.profit).toBeCloseTo(13 - 8.1, 9);
    expect(ev.pProfit).toBeCloseTo(0.8, 12);
  });

  it('reports float headroom', () => {
    expect(ev.maxAvgNorm).toBeCloseTo(0.3, 12); // A2 becomes Field-Tested at 0.30
    expect(ev.upgradeAvgNorm).toBeCloseTo(0.1875, 12); // B1 becomes Minimal Wear below 0.1875
    const a1 = ev.inputs.find((i) => i.skinId === 'a1')!;
    expect(a1.maxFloat).toBeCloseTo(0.5, 9);
  });

  it('applies the sell fee to output values', () => {
    const p8 = new Pricer(catalog, prices, settings({ sellFeePct: 8 }));
    const ev8 = evaluateContract(catalog, p8, 'standard', false, specs);
    expect(ev8.evNet).toBeCloseTo(13 * 0.92, 9);
    expect(ev8.evGross).toBeCloseTo(13, 9);
  });
});

describe('contract rules', () => {
  const { catalog, book: prices } = standardFixture();
  const pricer = new Pricer(catalog, prices, settings());
  const ten = (id: string, float = 0.2) => Array.from({ length: 10 }, () => ({ skinId: id, float }));

  it('needs exactly 10 inputs', () => {
    const ev = evaluateContract(catalog, pricer, 'standard', false, ten('a1').slice(0, 9));
    expect(ev.valid).toBe(false);
    expect(ev.errors.join()).toMatch(/exactly 10/);
  });

  it('rejects mixed rarities', () => {
    const ev = evaluateContract(catalog, pricer, 'standard', false, [...ten('a1').slice(0, 9), { skinId: 'A1', float: 0.2 }]);
    expect(ev.errors.join()).toMatch(/every input must be/);
  });

  it('rejects non-StatTrak skins in a StatTrak contract and Souvenirs in StatTrak', () => {
    expect(evaluateContract(catalog, pricer, 'standard', true, ten('c1')).errors.join()).toMatch(/no StatTrak/);
    const sv = evaluateContract(catalog, pricer, 'standard', true, ten('a1').map((s) => ({ ...s, souvenir: true })));
    expect(sv.errors.join()).toMatch(/Souvenir items can't go into a StatTrak/);
  });

  it('rejects collections with no next-rarity skins', () => {
    const ev = evaluateContract(catalog, pricer, 'standard', false, ten('c1'));
    expect(ev.errors.join()).toMatch(/has no Restricted skins/);
  });

  it('keeps Coverts out of 10-item contracts and floats inside the skin range', () => {
    expect(evaluateContract(catalog, pricer, 'standard', false, ten('cov')).errors.join()).toMatch(/5-item knife/);
    expect(evaluateContract(catalog, pricer, 'standard', false, ten('a2', 0.9)).errors.join()).toMatch(/outside/);
  });
});

function knifeFixture() {
  const fade: RareItem = { key: '★ Kn | Fade', name: '★ Kn | Fade', weapon: 'Kn', kind: 'knife', minFloat: 0, maxFloat: 0.08, vanilla: false, phases: [], stattrak: true, image: '' };
  const vanilla: RareItem = { key: '★ Kn', name: '★ Kn', weapon: 'Kn', kind: 'knife', minFloat: 0, maxFloat: 0, vanilla: true, phases: [], stattrak: true, image: '' };
  const glove: RareItem = { key: '★ Gl | X', name: '★ Gl | X', weapon: 'Gl', kind: 'gloves', minFloat: 0.06, maxFloat: 0.8, vanilla: false, phases: [], stattrak: false, image: '' };
  const k1 = skin('k1', 5, 'K');
  const g1 = skin('g1', 5, 'G');
  const catalog = makeCatalog(
    [k1, g1],
    [collection('K', [k1], [fade.key, vanilla.key, glove.key], 'K Case'), collection('G', [g1], [glove.key], 'G Case')],
    [fade, vanilla, glove],
  );
  const e: Record<string, PriceEntry> = {};
  priceSkin(e, k1, () => 50);
  priceSkin(e, k1, () => 60, { stattrak: true });
  priceSkin(e, g1, () => 40);
  priceSkin(e, g1, () => 45, { stattrak: true });
  priceRare(e, fade, 600);
  priceRare(e, fade, 900, true);
  priceRare(e, vanilla, 300);
  priceRare(e, vanilla, 400, true);
  priceRare(e, glove, 150);
  return { catalog, book: book(e) };
}

describe('5-Covert knife/glove contracts', () => {
  const { catalog, book: prices } = knifeFixture();
  const pricer = new Pricer(catalog, prices, settings());
  const five = (id: string, float = 0.5) => Array.from({ length: 5 }, () => ({ skinId: id, float }));

  it('draws evenly from the case pool, with floats mapped to each finish range', () => {
    const ev = evaluateContract(catalog, pricer, 'knife', false, five('k1'));
    expect(ev.valid).toBe(true);
    expect(ev.outcomes).toHaveLength(3);
    for (const o of ev.outcomes) expect(o.probability).toBeCloseTo(1 / 3, 12);
    const o = Object.fromEntries(ev.outcomes.map((x) => [x.itemId, x]));
    expect(o['★ Kn | Fade'].float).toBeCloseTo(0.04, 6);
    expect(o['★ Kn | Fade'].wear).toBe(0);
    expect(o['★ Gl | X'].float).toBeCloseTo(0.43, 6);
    expect(o['★ Gl | X'].wear).toBe(3);
    expect(o['★ Kn'].float).toBeNull();
    expect(ev.cost).toBeCloseTo(250, 9);
    expect(ev.evNet).toBeCloseTo((600 + 300 + 150) / 3, 9);
  });

  it('gives StatTrak knives only (no gloves) for StatTrak inputs', () => {
    const ev = evaluateContract(catalog, pricer, 'knife', true, five('k1'));
    expect(ev.valid).toBe(true);
    expect(ev.outcomes.map((o) => o.itemId).sort()).toEqual(['★ Kn', '★ Kn | Fade']);
    for (const o of ev.outcomes) expect(o.probability).toBeCloseTo(0.5, 12);
    expect(ev.evNet).toBeCloseTo((900 + 400) / 2, 9);
  });

  it("rejects StatTrak Coverts from glove-only cases and contracts that aren't 5 Coverts", () => {
    expect(evaluateContract(catalog, pricer, 'knife', true, five('g1')).errors.join()).toMatch(/only has gloves/);
    expect(evaluateContract(catalog, pricer, 'knife', false, five('k1').slice(0, 4)).errors.join()).toMatch(/exactly 5/);
  });
});

describe('pricing', () => {
  it('splits Doppler phases: gems get their chance, Phases 1-4 the rest', () => {
    const w = phaseWeights(['Ruby', 'Sapphire', 'Black Pearl', 'Phase 1', 'Phase 2', 'Phase 3', 'Phase 4'], 0.02);
    expect(Object.values(w).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(w.Ruby).toBeCloseTo(0.02, 12);
    expect(w['Phase 1']).toBeCloseTo(0.235, 12);
  });

  it('prefers sales medians and falls back to the lower of listing and estimate', () => {
    const s = settings();
    expect(outputValue(entry(10, { median7: 9, vol7: 5 }), s)).toEqual({ value: 9, confidence: 'sales' });
    expect(outputValue(entry(10, { vol7: 0, vol30: 0, vol90: 0, suggested: 50 }), s)).toEqual({ value: 10, confidence: 'listing' });
    expect(outputValue(entry(null, { vol7: 0, vol30: 0, vol90: 0, suggested: 50 }), s)).toEqual({ value: 50, confidence: 'estimate' });
  });

  it('caps a price with no sales at the sales-backed price of a better wear', () => {
    const s = skin('x', 3, 'A');
    const catalog = makeCatalog([s], [collection('A', [s])]);
    const e: Record<string, PriceEntry> = {};
    e[priceKey(weaponMarketName(s, 2, false))] = entry(100, { median7: 100, vol7: 10 });
    e[priceKey(weaponMarketName(s, 3, false))] = entry(null, { suggested: 9000, vol7: 0, vol30: 0, vol90: 0 });
    const pricer = new Pricer(catalog, book(e), settings());
    expect(pricer.weaponOutput(s, 3, false)).toMatchObject({ value: 100, confidence: 'estimate' });
  });

  it('builds market names', () => {
    const s = skin('Redline', 4, 'A');
    expect(weaponMarketName(s, 2, true)).toBe('StatTrak™ Gun | Redline (Field-Tested)');
    expect(weaponMarketName(s, 0, false, true)).toBe('Souvenir Gun | Redline (Factory New)');
    const r: RareItem = { key: '★ Karambit | Fade', name: '★ Karambit | Fade', weapon: 'Karambit', kind: 'knife', minFloat: 0, maxFloat: 0.08, vanilla: false, phases: [], stattrak: true, image: '' };
    expect(rareMarketName(r, 0, true)).toBe('★ StatTrak™ Karambit | Fade (Factory New)');
    expect(rareMarketName({ ...r, name: '★ Karambit', vanilla: true }, null, false)).toBe('★ Karambit');
  });
});

describe('frontiers', () => {
  it('reconstructs every frontier point exactly and respects caps', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const cands: Candidate[] = Array.from({ length: 6 }, (_, i) => ({
      skinId: `s${i}`, souvenir: false, wear: 2 as Wear, price: 0.1 + rnd(), listed: true, qty: 3, cap: 1 + (i % 3), float: 0, norm: rnd(),
    }));
    const fr = buildFrontiers(cands, 10);
    for (let k = 0; k <= 10; k++) {
      const F = fr.final[k];
      for (let i = 1; i < F.length; i++) {
        expect(F[i].s).toBeGreaterThan(F[i - 1].s);
        expect(F[i].c).toBeLessThan(F[i - 1].c);
      }
      for (const [idx, pt] of F.entries()) {
        const picks = reconstruct(fr, k, idx);
        expect(picks).toHaveLength(k);
        const counts = new Map<number, number>();
        for (const p of picks) counts.set(p, (counts.get(p) ?? 0) + 1);
        for (const [ci, n] of counts) expect(n).toBeLessThanOrEqual(cands[ci].cap);
        expect(picks.reduce((s, p) => s + cands[p].norm, 0)).toBeCloseTo(pt.s, 9);
        expect(picks.reduce((s, p) => s + cands[p].price, 0)).toBeCloseTo(pt.c, 9);
      }
    }
  });

  it('only drops candidates that dominating candidates can fully replace', () => {
    const c = (norm: number, price: number, cap: number): Candidate => ({ skinId: 'x', souvenir: false, wear: 2, price, listed: true, qty: cap, cap, float: 0, norm });
    expect(pruneCandidates([c(0.1, 1, 10), c(0.2, 2, 10)], 10)).toHaveLength(1);
    expect(pruneCandidates([c(0.1, 1, 3), c(0.2, 2, 10)], 10)).toHaveLength(2);
  });
});

describe('generator finds the best contract (brute force check)', () => {
  // Two collections, one input skin each, every wear priced. Exhaustively enumerate every
  // 10-input multiset (respecting listing caps) and compare with the generator's best.
  function fixture(qty: (wear: number) => number) {
    const a1 = skin('a1', 2, 'A');
    const A1 = skin('A1', 3, 'A');
    const A2 = skin('A2', 3, 'A', 0, 0.5);
    const b1 = skin('b1', 2, 'B', 0.06, 0.8);
    const B1 = skin('B1', 3, 'B', 0, 0.8);
    const catalog = makeCatalog([a1, A1, A2, b1, B1], [collection('A', [a1, A1, A2]), collection('B', [b1, B1])]);
    const e: Record<string, PriceEntry> = {};
    const withQty = (p: number, w: number) => ({ p, qty: qty(w) });
    for (const [s, prices] of [
      [a1, [5, 2, 0.5, 0.4, 0.3]],
      [b1, [3, 1, 0.2, 0.15, 0.1]],
    ] as const) {
      for (const w of wearsFor(s.minFloat, s.maxFloat)) {
        const { p, qty: q } = withQty(prices[w], w);
        e[priceKey(weaponMarketName(s, w, false))] = entry(p, { qty: q });
      }
    }
    priceSkin(e, A1, (w) => [20, 8, 3, 2, 1.5][w]);
    priceSkin(e, A2, (w) => [4, 2, 1, 0.9, 0.8][w]);
    priceSkin(e, B1, (w) => [6, 3, 1, 0.8, 0.5][w]);
    return { catalog, book: book(e), a1, b1 };
  }

  function bruteBest(qty: (wear: number) => number, respect: boolean) {
    const { catalog, book: prices, a1, b1 } = fixture(qty);
    const s = settings({ includeStattrak: false, includeKnife: false, minRoiFloor: -1, respectListingQuantity: respect, maxResults: 100000 });
    const pricer = new Pricer(catalog, prices, s);
    const types: { skinId: string; float: number; cap: number }[] = [];
    for (const sk of [a1, b1]) {
      for (const w of wearsFor(sk.minFloat, sk.maxFloat)) {
        types.push({ skinId: sk.id, float: assumedFloat(sk.minFloat, sk.maxFloat, w, 1)!, cap: respect ? qty(w) : 10 });
      }
    }
    let bestProfit = -Infinity;
    let bestRoi = -Infinity;
    const counts = new Array(types.length).fill(0);
    const rec = (i: number, left: number) => {
      if (i === types.length) {
        if (left !== 0) return;
        const specs: ContractInputSpec[] = [];
        types.forEach((t, ti) => {
          for (let c = 0; c < counts[ti]; c++) specs.push({ skinId: t.skinId, float: t.float });
        });
        const ev = evaluateContract(catalog, pricer, 'standard', false, specs);
        bestProfit = Math.max(bestProfit, ev.profit);
        bestRoi = Math.max(bestRoi, ev.roi);
        return;
      }
      for (let c = 0; c <= Math.min(left, types[i].cap); c++) {
        counts[i] = c;
        rec(i + 1, left - c);
      }
      counts[i] = 0;
    };
    rec(0, 10);
    const gen = generate(catalog, pricer, s);
    const genProfit = Math.max(...gen.contracts.map((c) => c.summary.profit));
    const genRoi = Math.max(...gen.contracts.map((c) => c.summary.roi));
    return { bestProfit, bestRoi, genProfit, genRoi };
  }

  it('matches the exhaustive optimum with unlimited supply', () => {
    const r = bruteBest(() => 50, false);
    expect(r.genProfit).toBeCloseTo(r.bestProfit, 9);
    expect(r.genRoi).toBeCloseTo(r.bestRoi, 9);
  }, 30000);

  it('matches the exhaustive optimum when listings limit copies', () => {
    const r = bruteBest((w) => [1, 2, 3, 2, 1][w], true);
    expect(r.genProfit).toBeCloseTo(r.bestProfit, 9);
    expect(r.genRoi).toBeCloseTo(r.bestRoi, 9);
  }, 30000);
});
