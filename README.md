# Maquinita Advisor: explainer of the market weather

## Asset configuration

Define your assets in `public/config/assets.toml` using the fields and values shown below.  
Each `[[asset]]` block defines one holding.  
Blocks appear in file order unless a column sort is selected.  

| Field | Required | Type / possible values | Description |
| --- | --- | --- | --- |
| `id` | Required | String | Unique identifier for the holding, such as `"example-1"` |
| `name` | Required | String | Display name for the asset |
| `account` | Required | String | Bank, broker, exchange, or account label |
| `type` | Required | `"CASH"`, `"ACC"`, `"DIST"`, `"CRYPTO"`, `"BONDS"` | Cash, accumulating fund, distributing fund, cryptocurrency, or bonds |
| `currency` | Required | `"EUR"`, `"PLN"` | Currency of `value`, `monthly_contribution`, and `profit`. Uses EUR for crypto valuations |
| `value` | Required | Number | Total current value of the holding in `currency` |
| `symbol` | Optional | String | Ticker or asset symbol |
| `monthly_contribution` | Optional | Number | Monthly contribution in `currency` such as `100.0` |
| `units` | Optional | Number | Quantity held, fractional units supported |
| `price` | Optional | Number | Recorded current price per unit in `price_currency` |
| `price_currency` | Optional | `"EUR"`, `"PLN"` | Currency of the per-unit prices, it can differ from the holding's `currency` |
| `entry_price` | Optional | Number | Recorded purchase price per unit in `price_currency` |
| `profit` | Optional | Number | Recorded gain or loss in `currency` |
| `return_percent` | Optional | Number | Recorded percentage return |

Numbers can be integers or decimals. Optional fields can be omitted. Quote and performance fields are stored metadata; they do not automatically recalculate `value`. Exchange rates are fetched automatically, and portfolio weights are derived from the holding values.

```toml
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