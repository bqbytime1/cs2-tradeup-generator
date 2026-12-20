# CS2 Trade-Up Generator

Finds Counter-Strike 2 trade-up contracts from live market prices. For each contract it works out every outcome's chance, predicts the outcome's float and wear, and compares the inputs' cost with the expected value. It only analyzes. It never buys, sells or trades.

**Live site: https://bqbytime1.github.io/cs2-tradeup-generator/**

## How the site works

It is a static site on GitHub Pages; there is no server.

- Every 15 minutes, GitHub Actions ([`.github/workflows/site.yml`](.github/workflows/site.yml)) downloads skin data and Skinport prices, generates every contract (`npm run data`), builds the site and publishes it. GitHub may start scheduled runs a few minutes late.
- The published data is three files in `data/`: `meta.json` (run time, settings, stats), `contracts.json` (every kept contract) and `snapshot.json` (the skin catalog plus every price the engine can look up).
- The browser runs the same engine (`src/engine`) as the build. It filters and sorts contracts, evaluates a contract's full detail, and runs the calculator. Target searches, and full regeneration when a visitor changes Settings, run in a Web Worker. Visitors' settings stay in their browser.
- The page checks for a new run every 2 minutes and when the tab regains focus.

## Run locally

```
start.cmd            (installs, builds with fresh prices, opens http://localhost:4173)
```

or by hand (Node 24+):

```
npm install
npm run site         # data (web/public/data) + build (web/dist)
npm run preview      # serve web/dist on http://localhost:4173
npm run dev          # Vite dev server on :5173 (run `npm run data` first)
npm test             # engine tests
npm run typecheck
npm run scan -- --top 20 [--type knife|standard] [--stattrak|--normal]   # one-off scan in the terminal
```

To run an update on GitHub by hand: Actions → Update site → Run workflow.

## What it does

- **10-skin contracts**: Consumer → Industrial → Mil-Spec → Restricted → Classified → Covert.
- **5-Covert contracts**: knife or gloves from the input's case (since the 22 Oct 2025 update). StatTrak inputs give StatTrak knives only, since gloves have no StatTrak. StatTrak Coverts from glove-only cases can't be used.
- **Souvenir inputs** in normal contracts (allowed since the 22 May 2026 update; the output is a normal item).
- **Continuous**: prices are re-downloaded and every contract regenerated every 15 minutes. Open pages pick up each run and mark contracts that are new in it.
- **Target an item**: the cheapest contracts that can produce a chosen skin, knife or gloves, optionally in a minimum wear.
- **Calculator**: enter exact input floats and prices to get exact outcome floats, wears and EV.

## The math

- **Odds**: each input gives its collection 1/10 (or 1/5) of the chance. That share is split evenly over the collection's next-rarity skins, or over every item in the case's knife/glove pool.
- **Float**: CS2 normalizes each input to its own range, `n = (float − min) / (max − min)`. The average of those, `N`, maps onto each outcome's range: `min + N × (max − min)`, stored as float32. Wear tiers: FN < 0.07 ≤ MW < 0.15 ≤ FT < 0.38 ≤ WW < 0.45 ≤ BS.
- **Search**: within a collection, only an input's price and normalized float matter. So each collection reduces to a Pareto set of (normalized float, price) candidates, capped by how many are listed. Exact cost-versus-float frontiers for buying k inputs are combined for every one- and two-collection mix, at every average float where some outcome changes wear. Pairs whose best possible ROI can't make the cut are skipped. A full run over all rarities, StatTrak and knife contracts takes about 1.5 s. Tests check the result against brute force.

## Data and assumptions

- Skin data: [ByMykel/CSGO-API](https://github.com/ByMykel/CSGO-API) (cached 24 h in `data/cache`, kept between Actions runs).
- Prices: [Skinport public API](https://docs.skinport.com/) (listings plus 7/30/90-day sales; requested at most every 5 minutes).
- **Inputs** are priced at the lowest live listing for their wear. Their float is assumed to sit at the top of the wear tier, which any listing of that wear meets; you can change this in Settings. Each contract lists the highest float every input may have.
- **Outputs** are valued at the median sale price (7, then 30, then 90 days, with at least 3 sales), minus the sell fee (8% by default). Items without sales use the lower of the lowest listing and Skinport's estimate, capped at the sales-backed price of a better wear. They're flagged, and the "Prices" filter hides contracts that lean on them.
- **Doppler phases** are valued as a chance-weighted mix. Valve publishes no phase odds, so the gem chance is a setting.
- **Armory "Limited Edition Item"** is excluded by default because no source confirms the game accepts it in contracts.
- First-seen times carry over from the live site's previous `contracts.json` (`SITE_URL`).
