// One-off scan from the command line: `npm run scan` (add --top 30, --type knife, --stattrak).
import { loadCatalog, loadPrices } from './data/sources.ts';
import { generate } from './engine/generator.ts';
import { Pricer } from './engine/pricing.ts';
import { DEFAULT_SETTINGS, RARITY_SHORT, WEAR_SHORT } from './engine/types.ts';
import type { Settings } from './engine/types.ts';

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string, def: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};

const settings: Settings = { ...DEFAULT_SETTINGS };
if (opt('type', '') === 'knife') settings.includeStandard = false;
if (opt('type', '') === 'standard') settings.includeKnife = false;
if (flag('stattrak')) settings.includeNormal = false;
if (flag('normal')) settings.includeStattrak = false;
const top = Number(opt('top', '20'));

const t0 = Date.now();
const catalog = await loadCatalog();
const prices = await loadPrices();
const t1 = Date.now();
console.log(`Catalog: ${Object.keys(catalog.skins).length} skins, ${Object.keys(catalog.collections).length} collections. Prices: ${Object.keys(prices.entries).length} entries (${Math.round((Date.now() - prices.fetchedAt) / 60000)} min old). Loaded in ${t1 - t0} ms.`);

const pricer = new Pricer(catalog, prices, settings);
const result = generate(catalog, pricer, settings, {
  onProgress: (f, label) => process.stdout.write(`\r${Math.round(f * 100)}% ${label}                `),
});
process.stdout.write('\n');
const s = result.stats;
console.log(`Generated in ${s.durationMs} ms: ${s.groups} groups, ${s.pairsSearched}/${s.pairsConsidered} collection pairs searched, ${s.contractsEvaluated} contracts evaluated, ${s.contractsKept} kept, ${s.profitable} profitable.`);

const money = (n: number) => `$${n.toFixed(2)}`;
for (const { summary: c } of result.contracts.slice(0, top)) {
  const kind = c.type === 'knife' ? 'Covert→★' : `${RARITY_SHORT[c.inputRarity]}→${RARITY_SHORT[c.inputRarity + 1]}`;
  console.log(
    `${c.stattrak ? 'ST ' : ''}${kind}  cost ${money(c.cost)}  EV ${money(c.evNet)}  ROI ${(c.roi * 100).toFixed(1)}%  P(profit) ${(c.pProfit * 100).toFixed(0)}%  avg ${c.avgNorm.toFixed(4)}`,
  );
  for (const i of c.inputs) console.log(`    ${i.count}× ${i.name} (${WEAR_SHORT[i.wear]} ≤${i.float.toFixed(4)}) @ ${money(i.price)}`);
  console.log(`    best: ${c.best.name} ${c.best.wear != null ? WEAR_SHORT[c.best.wear] : ''} ${money(c.best.net)} (${(c.best.probability * 100).toFixed(1)}%)`);
}
