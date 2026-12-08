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
`npm run db:dev:status` to check coverage.

> **Git LFS:** `db/db.sqlite` is stored with Git LFS. Run `git lfs install` before pulling.

## Widgets

### Assets configuration
Define your assets in `public/config/assets.toml` using the fields and values shown below. Each `[[asset]]` block defines one holding.

| Key                    | Required | Type                                                                                                         | Description                                                                                                                                                  |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`                   | Required | String                                                                                                       | Unique identifier for the holding, such as `"example-1"`                                                                                                     |
| `name`                 | Required | String                                                                                                       | Display name for the asset                                                                                                                                   |
| `account`              | Required | String                                                                                                       | Bank, broker, exchange, or account label                                                                                                                     |
| `type`                 | Required | `"CASH"`<br>`"ACC"`<br>`"DIST"`<br>`"CRYPTO"`<br>`"BONDS"`<br>`"STOCK"`<br>`"COMM"`<br>`"PENS"`<br>`"OTHER"` | Cash<br>Accumulating fund<br>Distributing fund<br>Cryptocurrency<br>Bonds<br>Individual stock<br>Commodity<br>Pension or retirement account<br>Anything else |
| `currency`             | Required | Currency code, such as `"EUR"` or `"PLN"`                                                                    | Currency of `value`, `monthly_contribution`, and `profit`. Uses EUR for crypto valuations                                                                    |
| `value`                | Required | Number                                                                                                       | Total current value of the holding in `currency`                                                                                                             |
| `symbol`               | Optional | String                                                                                                       | Ticker or asset symbol                                                                                                                                       |
| `monthly_contribution` | Optional | Number                                                                                                       | Monthly contribution in `currency` such as `100.0`                                                                                                           |
| `units`                | Optional | Number                                                                                                       | Quantity held, fractional units supported                                                                                                                    |
| `price`                | Optional | Number                                                                                                       | Recorded current price per unit in `price_currency`                                                                                                          |
| `price_currency`       | Optional | Currency code, such as `"EUR"` or `"PLN"`                                                                    | Currency of the per-unit prices, it can differ from the holding's `currency`                                                                                 |
| `entry_price`          | Optional | Number                                                                                                       | Recorded purchase price per unit in `price_currency`                                                                                                         |
| `profit`               | Optional | Number                                                                                                       | Recorded gain or loss in `currency`                                                                                                                          |
| `return_percent`       | Optional | Number                                                                                                       | Recorded percentage return                                                                                                                                   |

Example:
```toml
currencies = ["EUR", "PLN"]

[[asset]]
id = "example-savings"
name = "Savings"
account = "Example Bank"
type = "CASH"
currency = "PLN"
value = 5000.0

[[asset]]
id = "example-fund"
name = "Example Equity Fund"
account = "Example Broker"
type = "ACC"
currency = "PLN"
value = 2200.0
units = 10.0
entry_price = 45.0
price = 50.0
price_currency = "EUR"
profit = 220.0
return_percent = 11.11
```

Exchange rates are fetched automatically, and portfolio weights derived from the holding values.  
Blocks appear in file order unless a column sort is selected.  

Set supported display currencies with a top-level list: `currencies = ["EUR", "PLN"]`.

### Projections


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