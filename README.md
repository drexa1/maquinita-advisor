# Maquinita Advisor: explaining the market weather

## Asset configuration

Define your assets in `public/config/assets.toml` using the fields and values shown below.

```toml
[[assets]]
id = "example-savings"
name = "Savings"
account = "Example Bank"
type = "CASH"
currency = "PLN"
value = 5000.0

[[assets]]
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