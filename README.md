![Made with TypeScript](https://img.shields.io/badge/made%20with-TypeScript-3178C6.svg)
[![CI](https://img.shields.io/badge/CI-passing-brightgreen)](https://github.com/drexa1/maquinita-advisor/actions)

<!--suppress ALL -->
<p align="left">
  <span>🤗 If you find it useful, you can</span><br>
  <a href="https://buymeacoffee.com/drexa1" target="_blank">
    <img src="https://buymeacoffee.com/assets/img/custom_images/yellow_img.png" alt="Buy Me a Coffee" style="height:40px;">
  </a><br>
</p>

## Maquinita Advisor: an explainer on market weather

![Maquinita Advisor](docs/thumbnail.png)

### Data sources
The backend downloads macro history and refreshes it daily while the app runs, using shared SQLite storage at `db/db.sqlite`.  
Sources and scheduling are configured in `public/config/sources.toml`.

`npm run ingestion:run` to refresh data and backfill available historical releases without starting the app.  

`npm run ingestion:series` to check series coverage.  
`npm run ingestion:feeds` to check news and policy feeds.

> **Git LFS:** `db/db.sqlite` is stored with Git LFS. Run `git lfs install` before pulling.

## Widgets

### Assets configuration
Define your assets in `public/config/assets.toml` using the fields and values shown below. Each `[[asset]]` block defines one holding.

| Key                    | Required | Type                                                                                                         | Description                                                                                                                                                  |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`                   | Required | String                                                                                                       | Unique identifier for the holding, such as `"example-1"`                                                                                                     |
| `name`                 | Required | String                                                                                                       | Display name for the asset                                                                                                                                   |
| `account`              | Required | String                                                                                                       | Bank, broker, exchange, or account label                                                                                                                     |
| `type`                 | Required | `"CASH"`<br>`"ACC"`<br>`"DIST"`<br>`"CRYPTO"`<br>`"BONDS"`<br>`"STOCK"`<br>`"COMM"`<br>`"PENS"`<br>`"RS"`<br>`"OTHER"` | Cash<br>Accumulating fund<br>Distributing fund<br>Cryptocurrency<br>Bonds<br>Individual stock<br>Commodity<br>Pension or retirement account<br>Real estate<br>Anything else |
| `currency`             | Required | Currency code, such as `"EUR"` or `"USD"`                                                                    | Currency of `value`, `monthly_contribution`, and `profit`. Uses EUR for crypto valuations                                                                    |
| `value`                | Required | Number                                                                                                       | Total current value of the holding in `currency`                                                                                                             |
| `symbol`               | Optional | String                                                                                                       | Ticker or asset symbol                                                                                                                                       |
| `monthly_contribution` | Optional | Number                                                                                                       | Monthly contribution in `currency` such as `100.0`                                                                                                           |
| `units`                | Optional | Number                                                                                                       | Quantity held, fractional units supported                                                                                                                    |
| `price`                | Optional | Number                                                                                                       | Recorded current price per unit in `price_currency`                                                                                                          |
| `price_currency`       | Optional | Currency code, such as `"EUR"`, `"USD", etc`                                                                    | Currency of the per-unit prices, it can differ from the holding's `currency`                                                                                 |
| `entry_price`          | Optional | Number                                                                                                       | Recorded purchase price per unit in `price_currency`                                                                                                         |
| `profit`               | Optional | Number                                                                                                       | Recorded gain or loss in `currency`                                                                                                                          |
| `return_percent`       | Optional | Number                                                                                                       | Recorded percentage return                                                                                                                                   |
| `price_source`         | Optional | String                                                                                                       | Source id from `sources.toml` (such as `"price.btc"`) whose price history draws the asset's past balance in Projections                                    |

Examples, one per type:
```toml
currencies = ["EUR", "USD"]

# CASH
[[asset]]
id = "example-savings"
name = "Savings"
account = "Example Bank"
type = "CASH"
currency = "USD"
value = 5000.0

# ACC (accumulating fund)
[[asset]]
id = "example-fund"
name = "Example Equity Fund"
account = "Example Broker"
type = "ACC"
currency = "USD"
value = 2200.0
units = 10.0
entry_price = 45.0
price = 50.0
price_currency = "EUR"
profit = 220.0
return_percent = 11.11

# DIST (distributing fund)
[[asset]]
id = "example-dividend-fund"
name = "Example Dividend Fund"
account = "Example Broker"
type = "DIST"
currency = "EUR"
value = 1800.0
monthly_contribution = 100.0
price_source = "price.vgwd"

# CRYPTO
[[asset]]
id = "example-bitcoin"
name = "Bitcoin"
account = "Example Exchange"
type = "CRYPTO"
symbol = "BTC"
currency = "EUR"
value = 1500.0
units = 0.02
price_source = "price.btc"

# BONDS
[[asset]]
id = "example-bonds"
name = "Example Government Bonds"
account = "Example Broker"
type = "BONDS"
currency = "EUR"
value = 3000.0

# STOCK (individual stock)
[[asset]]
id = "example-stock"
name = "Example Corp"
account = "Example Broker"
type = "STOCK"
symbol = "EXMP"
currency = "EUR"
value = 900.0
units = 12.0
entry_price = 60.0
price = 75.0
price_currency = "EUR"

# COMM (commodity)
[[asset]]
id = "example-gold"
name = "Gold"
account = "Example Broker"
type = "COMM"
currency = "EUR"
value = 1200.0

# PENS (pension or retirement account)
[[asset]]
id = "example-pension"
name = "Retirement Plan"
account = "Example Pension Provider"
type = "PENS"
currency = "USD"
value = 15000.0
monthly_contribution = 400.0

# RS (real estate)
[[asset]]
id = "example-apartment"
name = "Apartment"
account = "Own"
type = "RS"
currency = "EUR"
value = 250000.0

# OTHER
[[asset]]
id = "example-collectibles"
name = "Collectibles"
account = "Own"
type = "OTHER"
currency = "EUR"
value = 600.0
```

Exchange rates are fetched automatically, and portfolio weights derived from the holding values.  
Blocks appear in file order unless a column sort is selected.  

Set supported display currencies with a top-level list: `currencies = ["EUR", "USD"]`.

### Projections
Five years of total wealth history, then fifteen years of forecast branching from today's total.  
Each branch adds one asset's projected change to current wealth, so you can see which holdings drive the outcome.  
The past balance of an asset is drawn from its `price_source` price history when it has one.  
Totals and the axis use the selected display currency, and forecast amounts are shown in today's purchasing power.

Assumed annual yields: cash 0%, funds and stocks 6%, crypto and real estate 3%, bonds and pensions 4%, commodities 2%.  
Monthly contributions are added at month end.  
The shaded band varies the yields by ±1 percentage point, as an illustrative range rather than a confidence interval.  
Inflation follows the latest Outlook of the selected region, then eases to a 2% long-run assumption over two years.  
Enabled scenarios reshape the branches live.

### Scenarios
`public/config/scenarios.toml` defines monthly contribution hypotheses by asset ID:

```toml
[[scenario]]
asset = "renta4-world"
enabled = true
```

Named scenarios in the same file apply alongside monthly contributions.  
`shocks` defines cumulative price changes by asset type over `shock_months`.`-1` means a permanent total loss.  
`return_shifts` and `asset_return_shifts` add to annual yields by type and asset ID, while `inflation_shift` adjusts annual inflation.  
These adjustments last `duration_months`, then base assumptions resume.  
Values use fractions: `0.02` adds 2 percentage points, `-0.25` means a 25% price loss. Savings interest has a zero floor.

### Macro radar
Plots US growth against inflation through time.  
Growth is compared with CBO potential growth, PCE inflation is compared with a 2% benchmark.  
These are above/below-benchmark readings, rather than rising/falling momentum.

- **Goldilocks:** growth above trend, inflation below the benchmark.
- **Reflation:** growth above trend, inflation above the benchmark.
- **Stagflation:** growth below trend, inflation above the benchmark.
- **Slowdown:** growth below trend, inflation below the benchmark.

The recent trail fades with age. The dotted path projects the probable trajectory.

### Macro regime outlook
The model selector automatically picks the most accurate model across shared completed backtests for the selected look-ahead:
- **Random forest:** nonlinear forecasting from growth, inflation and their recent changes. Bootstrap trees and historical leaf outcomes provide paths.
- **Markov chain:** smoothed 4 phase transition probabilities with historical observations sampled within each phase. The transition matrix is available under the explanation.
- **Reinforcement learning:** contextual-bandit policy trained with sampled phase predictions, correct/incorrect rewards and entropy bonus.

### Signals
Eight readings of the macro backdrop, each with its latest value and a sparkline of recent history: growth, inflation, rates and policy, credit and stress, volatility, trend and price, sentiment, and breadth.  
Switch between **US** and **EU**. The choice is shared with the Macro radar, the Outlook and the Evidence tape.  
Each category fuses one or more series, with optional transforms such as year-over-year or inversion.  
Growth is shown as a z-score (`+0.4σ`), the rest in their own units.  
Categories and series are defined in `public/config/categories.toml`.

### Narrative topology
Maps what the news and policy feeds are talking about.  
Titles and summaries are embedded locally with a multilingual sentence model, so nothing leaves the machine.  
Close duplicates merge into one event, and events are grouped into narratives. 
Bubble size is the share of articles, and a dashed line joins each narrative to its most similar neighbour.  
These are derived text features, not verified news.  

Feeds are listed in `public/config/feeds.toml` (any RSS or Atom URL, with channel, language and region).  
Clustering, duplicate and novelty thresholds, and the topic descriptions that label the clusters live in `public/config/narratives.toml`.

### Evidence tape
A live table of the latest events behind the topology, filtered to the selected region: time (UTC), channel, headline, novelty and feature channel.  
**Novelty** goes from 0 (a repeat of something seen in the last days) to 1 (nothing similar), and high values are highlighted. The **feature channel** shows which macro theme the item was matched to, such as oil and inflation. Hover a headline for its summary, click it to open the source.

## Layout
`public/config/layout.toml` arranges the widgets in rows. Each row has a `weight`, and each widget a `weight` within its row. Add `visible = N` to a row to make it a horizontally scrollable carousel showing N widgets at a time.

A slot can also hold a **deck**: several widgets stacked in the same space, with a small switcher at the bottom to flip between them.

```toml
[[rows]]
weight = 60
widgets = [
    { id = "assets", weight = 30 },
    { id = "projections", weight = 40 },
    { weight = 30, stack = [{ id = "scenarios" }, { id = "narratives", title = "Narrative topology" }] }
]
```

Hidden widgets keep running, and each deck remembers the widget it was last showing. With the switcher focused, the arrow keys cycle through the deck.
