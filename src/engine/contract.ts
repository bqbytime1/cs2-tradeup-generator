// Evaluates one concrete trade-up contract: rule checks, outcome odds, output floats and wears, EV and risk.
import { knifeOutputs, standardOutputs } from './catalog.ts';
import type { OutputQuote, Pricer } from './pricing.ts';
import { breakpointsFor, isBorderline, normalize, outputFloat, wearOf } from './wear.ts';
import type {
  Catalog,
  ContractInputSpec,
  ContractType,
  EvaluatedInput,
  Evaluation,
  Outcome,
  Rarity,
  Wear,
} from './types.ts';
import { RARITY_NAMES } from './types.ts';

export const INPUT_COUNT: Record<ContractType, number> = { standard: 10, knife: 5 };
const FLOAT_EPS = 1e-9;

interface OutputDef {
  itemId: string;
  name: string;
  kind: Outcome['kind'];
  min: number;
  max: number;
  vanilla: boolean;
  image: string;
  quote: (wear: Wear | null) => OutputQuote;
}

/** The outcome pool of one collection for a contract. */
export function outputDefs(
  catalog: Catalog,
  pricer: Pricer,
  type: ContractType,
  collectionId: string,
  inputRarity: Rarity,
  stattrak: boolean,
): OutputDef[] {
  if (type === 'standard') {
    return standardOutputs(catalog, collectionId, inputRarity, stattrak).map((s) => ({
      itemId: s.id,
      name: s.name,
      kind: s.kind,
      min: s.minFloat,
      max: s.maxFloat,
      vanilla: false,
      image: s.image,
      quote: (wear: Wear | null) => pricer.weaponOutput(s, wear ?? 0, stattrak),
    }));
  }
  return knifeOutputs(catalog, collectionId, stattrak).map((r) => ({
    itemId: r.key,
    name: r.name,
    kind: r.kind,
    min: r.minFloat,
    max: r.maxFloat,
    vanilla: r.vanilla,
    image: r.image,
    quote: (wear: Wear | null) => pricer.rareOutput(r, wear, stattrak),
  }));
}

/** Outcomes for a mix of collections at a given average normalized float. */
export function outcomesAt(
  catalog: Catalog,
  pricer: Pricer,
  pools: Map<string, OutputDef[]>,
  counts: Map<string, number>,
  total: number,
  avgNorm: number,
): Outcome[] {
  const merged = new Map<string, Outcome>();
  for (const [colId, count] of counts) {
    const defs = pools.get(colId) ?? [];
    if (defs.length === 0) continue;
    const p = count / total / defs.length;
    const colName = catalog.collections[colId]?.name ?? colId;
    for (const d of defs) {
      const existing = merged.get(d.itemId);
      if (existing) {
        existing.probability += p;
        continue;
      }
      const float = d.vanilla ? null : outputFloat(avgNorm, d.min, d.max);
      const wear = float == null ? null : wearOf(float);
      const q = d.quote(wear);
      merged.set(d.itemId, {
        itemId: d.itemId,
        name: d.name,
        kind: d.kind,
        collectionId: colId,
        collectionName: colName,
        probability: p,
        float,
        wear,
        range: d.vanilla ? null : [d.min, d.max],
        value: q.value,
        net: (q.value ?? 0) * pricer.keep,
        confidence: q.confidence,
        volume30: q.volume30,
        borderline: float != null && isBorderline(float),
        marketName: q.marketName,
        image: d.image,
      });
    }
  }
  return [...merged.values()].sort((a, b) => b.net - a.net || b.probability - a.probability);
}

function evOf(outcomes: Outcome[]): number {
  let ev = 0;
  for (const o of outcomes) ev += o.probability * o.net;
  return ev;
}

export function evaluateContract(
  catalog: Catalog,
  pricer: Pricer,
  type: ContractType,
  stattrak: boolean,
  specs: ContractInputSpec[],
): Evaluation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const need = INPUT_COUNT[type];
  if (specs.length !== need) errors.push(`A ${type === 'knife' ? 'knife/glove' : 'standard'} contract needs exactly ${need} inputs (has ${specs.length}).`);

  const inputs: EvaluatedInput[] = [];
  let inputRarity: Rarity | null = null;
  const counts = new Map<string, number>();
  const norms: number[] = [];
  const ranges: { min: number; max: number }[] = [];
  let unlistedCount = 0;
  const excludedWarned = new Set<string>();

  for (const [i, spec] of specs.entries()) {
    const skin = catalog.skins[spec.skinId];
    if (!skin) {
      errors.push(`Input ${i + 1}: unknown skin.`);
      continue;
    }
    if (skin.kind !== 'weapon' || skin.rarity == null) {
      errors.push(`Input ${i + 1}: ${skin.name} is not a weapon skin and can't be traded up.`);
      continue;
    }
    if (inputRarity == null) inputRarity = skin.rarity;
    else if (skin.rarity !== inputRarity) errors.push(`Input ${i + 1}: ${skin.name} is ${RARITY_NAMES[skin.rarity]}; every input must be ${RARITY_NAMES[inputRarity]}.`);
    if (stattrak && !skin.stattrak) errors.push(`Input ${i + 1}: ${skin.name} has no StatTrak version.`);
    const souvenir = !!spec.souvenir;
    if (souvenir && stattrak) errors.push(`Input ${i + 1}: Souvenir items can't go into a StatTrak contract.`);
    if (souvenir && !skin.souvenir) errors.push(`Input ${i + 1}: ${skin.name} has no Souvenir version.`);
    const col = skin.collectionId ? catalog.collections[skin.collectionId] : undefined;
    if (!col) {
      errors.push(`Input ${i + 1}: ${skin.name} belongs to no collection and can't be traded up.`);
      continue;
    }
    if (pricer.settings.excludedCollections.includes(col.name) && !excludedWarned.has(col.name)) {
      excludedWarned.add(col.name);
      warnings.push(`${col.name} is on the excluded list; the game may not accept these items in a contract.`);
    }
    let float = Number(spec.float);
    if (!Number.isFinite(float)) float = skin.maxFloat;
    if (float < skin.minFloat - FLOAT_EPS || float > skin.maxFloat + FLOAT_EPS) {
      errors.push(`Input ${i + 1}: float ${float} is outside ${skin.name}'s range ${skin.minFloat}–${skin.maxFloat}.`);
      float = Math.min(Math.max(float, skin.minFloat), skin.maxFloat);
    }
    const wear = wearOf(float);
    const quote = pricer.input(skin, wear, stattrak, souvenir);
    const manualPrice = spec.price != null && Number.isFinite(Number(spec.price));
    const price = manualPrice ? Number(spec.price) : (quote?.price ?? null);
    if (!manualPrice && quote && !quote.listed) unlistedCount++;
    const n = Math.min(Math.max(normalize(float, skin.minFloat, skin.maxFloat), 0), 1);
    norms.push(n);
    ranges.push({ min: skin.minFloat, max: skin.maxFloat });
    counts.set(col.id, (counts.get(col.id) ?? 0) + 1);
    inputs.push({
      skinId: skin.id,
      name: skin.name,
      souvenir,
      collectionId: col.id,
      collectionName: col.name,
      float,
      wear,
      norm: n,
      price,
      listed: !!quote?.listed,
      qty: quote?.qty ?? 0,
      maxFloat: null,
      marketName: quote?.marketName ?? `${souvenir ? 'Souvenir ' : stattrak ? 'StatTrak™ ' : ''}${skin.name}`,
      image: skin.image,
    });
  }

  if (type === 'standard' && inputRarity === 5) errors.push('Covert skins can only be traded up in a 5-item knife/glove contract.');
  if (type === 'knife' && inputRarity != null && inputRarity !== 5) errors.push('A knife/glove contract takes Covert skins only.');

  const pools = new Map<string, OutputDef[]>();
  if (inputRarity != null) {
    for (const colId of counts.keys()) {
      const defs = type === 'standard' && inputRarity >= 5 ? [] : outputDefs(catalog, pricer, type, colId, inputRarity, stattrak);
      pools.set(colId, defs);
      if (defs.length === 0) {
        const name = catalog.collections[colId]?.name ?? colId;
        if (type === 'knife') {
          const hasPool = (catalog.collections[colId]?.rarePool.length ?? 0) > 0;
          errors.push(
            hasPool && stattrak
              ? `${name}: its case only has gloves, and gloves have no StatTrak version, so its StatTrak Coverts can't be used.`
              : `${name} has no knife/glove pool (only weapon-case collections do).`,
          );
        } else if (inputRarity < 5) {
          errors.push(`${name} has no ${RARITY_NAMES[inputRarity + 1]} skins${stattrak ? ' with a StatTrak version' : ''}, so its ${RARITY_NAMES[inputRarity]} skins can't be traded up.`);
        }
      }
    }
  }

  const total = inputs.length;
  const sumN = norms.reduce((a, b) => a + b, 0);
  const avgNorm = total > 0 ? sumN / total : 0;
  const outcomes = total > 0 ? outcomesAt(catalog, pricer, pools, counts, total, avgNorm) : [];

  let cost = 0;
  let missingPrice = 0;
  for (const inp of inputs) {
    if (inp.price == null) missingPrice++;
    else cost += inp.price;
  }
  if (missingPrice) warnings.push(`${missingPrice} input${missingPrice > 1 ? 's have' : ' has'} no price; cost counts them as 0.`);
  if (unlistedCount) warnings.push(`${unlistedCount} input${unlistedCount > 1 ? 's are' : ' is'} not listed right now; priced at the reference price.`);

  let evGross = 0;
  let evNet = 0;
  let pProfit = 0;
  let unpricedProbability = 0;
  for (const o of outcomes) {
    evGross += o.probability * (o.value ?? 0);
    evNet += o.probability * o.net;
    if (o.value == null) unpricedProbability += o.probability;
    if (o.net > cost) pProfit += o.probability;
  }
  let variance = 0;
  let unverifiedEv = 0;
  for (const o of outcomes) {
    variance += o.probability * (o.net - evNet) ** 2;
    if (o.confidence !== 'sales') unverifiedEv += o.probability * o.net;
  }
  const unverifiedShare = evNet > 0 ? unverifiedEv / evNet : 0;
  if (unverifiedShare > 0.25) warnings.push(`${Math.round(unverifiedShare * 100)}% of the expected value rests on prices with no recent sales.`);
  if (unpricedProbability > 1e-9) warnings.push(`${(unpricedProbability * 100).toFixed(1)}% of outcomes have no price and are valued at 0.`);
  if (outcomes.some((o) => o.borderline)) warnings.push('An output float sits on a wear boundary; float32 rounding could change its wear.');
  const thin = outcomes.filter((o) => o.value != null && o.volume30 < 5);
  if (thin.length) warnings.push(`${thin.length} outcome${thin.length > 1 ? 's sell' : ' sells'} fewer than 5 times a month; its price is less reliable.`);

  // Float headroom: the next average at which some outcome drops a tier, and the one that would upgrade one.
  const breaks: number[] = [];
  for (const defs of pools.values()) for (const d of defs) if (!d.vanilla) breaks.push(...breakpointsFor(d.min, d.max));
  let maxAvgNorm: number | null = null;
  let upgradeAvgNorm: number | null = null;
  for (const t of breaks) {
    if (t > avgNorm + FLOAT_EPS && (maxAvgNorm == null || t < maxAvgNorm)) maxAvgNorm = t;
    if (t <= avgNorm + FLOAT_EPS && (upgradeAvgNorm == null || t > upgradeAvgNorm)) upgradeAvgNorm = t;
  }
  let upgradeEvNet: number | null = null;
  if (upgradeAvgNorm != null && total > 0) {
    upgradeEvNet = evOf(outcomesAt(catalog, pricer, pools, counts, total, Math.max(0, upgradeAvgNorm - 1e-7)));
  }
  for (const [i, inp] of inputs.entries()) {
    const { min, max } = ranges[i];
    if (maxAvgNorm == null) {
      inp.maxFloat = max;
      continue;
    }
    const nMax = maxAvgNorm * total - (sumN - norms[i]);
    inp.maxFloat = nMax >= 1 ? max : nMax <= 0 ? min : min + nMax * (max - min);
  }

  // Too few listings for the copies a contract needs.
  const needCopies = new Map<string, { n: number; qty: number; name: string }>();
  for (const inp of inputs) {
    if (!inp.listed) continue;
    const key = inp.marketName;
    const e = needCopies.get(key) ?? { n: 0, qty: inp.qty, name: key };
    e.n++;
    needCopies.set(key, e);
  }
  for (const e of needCopies.values()) {
    if (e.n > e.qty) warnings.push(`${e.name}: needs ${e.n} copies but only ${e.qty} ${e.qty === 1 ? 'is' : 'are'} listed; later copies cost more than the lowest listing.`);
  }

  const valid = errors.length === 0;
  return {
    valid,
    errors,
    warnings,
    type,
    stattrak,
    inputRarity,
    inputs,
    outcomes,
    avgNorm,
    maxAvgNorm,
    upgradeAvgNorm,
    upgradeEvNet,
    cost,
    evGross,
    evNet,
    profit: evNet - cost,
    roi: cost > 0 ? evNet / cost - 1 : 0,
    pProfit,
    stdev: Math.sqrt(variance),
    unpricedProbability,
    unverifiedShare,
  };
}
