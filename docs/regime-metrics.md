Inputs for the market regime widgets.

**Feeds**: `Mac` = macro regime (growth × inflation quadrant), `Mkt` = market state (trend / bull-bear), `Str` = stress overlay.

**Difficulty**: `Easy` = documented free API or CSV, stable. `Med` = unofficial endpoint, manual file, or derived from several series. `Hard` = paid, scraping, or heavy computation.

**Importance**: `High` = core signal. `Med` = useful confirmation. `Low` = nice to have. The table is sorted by importance, then by difficulty (easiest first), then by number. The `#` is a stable ID used in the notes.

**History** is the approximate start of the series. Monthly and quarterly macro data is published with a lag and revised, so use ALFRED vintages for backtests.

| # | Pillar | Metric | Feeds | Freq | History | Source (ID) | Difficulty | Importance |
|---|---|---|---|---|---|---|---|---|
| 2 | Growth | GDP nowcast | Mac | ~Daily | 2011 | FRED `GDPNOW` (Atlanta Fed) | Easy | High |
| 4 | Growth | Nonfarm payrolls | Mac | M | 1939 | FRED `PAYEMS` | Easy | High |
| 6 | Growth | Initial jobless claims | Mac, Str | W | 1967 | FRED `ICSA` | Easy | High |
| 14 | Inflation | CPI (headline) YoY | Mac | M | 1947 | FRED `CPIAUCSL` | Easy | High |
| 15 | Inflation | Core CPI YoY | Mac | M | 1957 | FRED `CPILFESL` | Easy | High |
| 16 | Inflation | Core PCE YoY | Mac | M | 1959 | FRED `PCEPILFE` | Easy | High |
| 17 | Inflation | 5-year breakeven inflation | Mac | D | 2003 | FRED `T5YIE` | Easy | High |
| 23 | Rates and policy | Fed funds rate | Mac | D | 1954 | FRED `DFF` | Easy | High |
| 24 | Rates and policy | 2Y and 10Y Treasury yields | Mac, Mkt | D | 1976 / 1962 | FRED `DGS2`, `DGS10` | Easy | High |
| 25 | Rates and policy | Yield curve 10Y–3M and 10Y–2Y | Mac, Str | D | 1982 / 1976 | FRED `T10Y3M`, `T10Y2Y` | Easy | High |
| 27 | Rates and policy | Financial conditions index (NFCI) | Mac, Str | W | 1971 | FRED `NFCI` | Easy | High |
| 31 | Volatility | VIX | Mkt, Str | D | 1990 | FRED `VIXCLS` / CBOE CSV | Easy | High |
| 40 | Trend and price | S&P 500: level, drawdown, vs 200-day average | Mkt | D | 1927 | Stooq / Yahoo `^SPX` (FRED only has 10Y) | Easy | High |
| 61 | Credit and stress | Baa–10Y spread (Moody's), replaces #60 for history | Str, Mac | D | 1986 | FRED `BAA10Y` | Easy | High |
| 63 | Credit and stress | St. Louis Financial Stress Index | Str | W | 1993 | FRED `STLFSI4` | Easy | High |
| 50 | Breadth | % of S&P 500 above 200-day average | Mkt | D | 2000s | Computed from ~500 tickers' prices | Hard | High |
| 60 | Credit and stress | High-yield spread (ICE BofA OAS) | Str, Mac | D | 1996 | FRED `BAMLH0A0HYM2`, but only the last 3 years since April 2026. Full history needs ICE directly | Hard (full history) | High |
| 1 | Growth | Real GDP growth (US) | Mac | Q | 1947 | FRED `GDPC1` | Easy | Med |
| 3 | Growth | Industrial production | Mac | M | 1919 | FRED `INDPRO` | Easy | Med |
| 5 | Growth | Unemployment rate | Mac | M | 1948 | FRED `UNRATE` | Easy | Med |
| 7 | Growth | Retail sales | Mac | M | 1992 | FRED `RSAFS` | Easy | Med |
| 8 | Growth | Regional manufacturing surveys (Philly, Empire) | Mac | M | 1968 / 2001 | FRED `GACDFSA066MSFRBPHI`, `GACDISA066MSFRBNY` | Easy | Med |
| 10 | Growth | Consumer sentiment (UMich) | Mac, Mkt | M | 1952 | FRED `UMCSENT` | Easy | Med |
| 12 | Growth | Eurozone and Poland GDP, industrial production, sentiment | Mac | M / Q | 1990s | Eurostat API (no key; includes PL) | Easy | Med |
| 18 | Inflation | 5y5y forward inflation | Mac | D | 2003 | FRED `T5YIFR` | Easy | Med |
| 19 | Inflation | Wage growth | Mac | M | 1964 / 2006 | FRED `AHETPI` / `CES0500000003` | Easy | Med |
| 21 | Inflation | Oil (WTI, Brent) | Mac, Str | D | 1986 | FRED `DCOILWTICO`, `DCOILBRENTEU` | Easy | Med |
| 22 | Inflation | Eurozone and Poland HICP | Mac | M | 1996 | Eurostat `prc_hicp_manr` | Easy | Med |
| 26 | Rates and policy | 10Y real yield (TIPS) | Mac, Mkt | D | 2003 | FRED `DFII10` | Easy | Med |
| 29 | Rates and policy | ECB rates and euro yield curve | Mac | D | 1999 | ECB Data Portal (SDMX, no key) | Easy | Med |
| 32 | Volatility | VIX term structure (VIX / VIX3M) | Str | D | 2007 | CBOE CSV / Yahoo `^VIX3M` | Easy | Med |
| 34 | Volatility | Realized volatility (computed) | Mkt, Str | D | = index | Derived from #40 | Easy | Med |
| 41 | Trend and price | Europe and Poland indices (Euro Stoxx 50, WIG20) | Mkt | D | 1990s | Stooq | Easy | Med |
| 42 | Trend and price | Global equity proxy (ETF) | Mkt | D | 2008 | Stooq / Yahoo | Easy | Med |
| 43 | Trend and price | Momentum 12-1 months (computed) | Mkt | D | = index | Derived from #40 | Easy | Med |
| 44 | Trend and price | Bond trend (long-Treasury ETF, aggregate) | Mkt, Mac | D | 2002 | Stooq / Yahoo | Easy | Med |
| 45 | Trend and price | Gold | Mkt, Str | D | 1970s | Yahoo `GC=F` / ETF (FRED LBMA series was removed, verify) | Easy | Med |
| 47 | Trend and price | USD, EUR/PLN, EUR/USD | Str, Mac | D | 1999–2002 | NBP API, FRED `DTWEXBGS`, `DEXUSEU` | Easy | Med |
| 51 | Breadth | Equal-weight vs cap-weight (RSP / SPY) | Mkt | D | 2003 | Stooq / Yahoo | Easy | Med |
| 52 | Breadth | Sector participation (11 sector ETFs above 200-day) | Mkt | D | 1999 | Computed from ETF prices | Easy | Med |
| 62 | Credit and stress | HYG / LQD ratio, replaces #60 for daily | Str | D | 2007 | Stooq / Yahoo | Easy | Med |
| 64 | Credit and stress | ECB systemic stress (CISS) | Str | D | 1999 | ECB Data Portal | Easy | Med |
| 11 | Growth | Leading indicator (OECD CLI) | Mac | M | 1960s | OECD API / FRED | Med | Med |
| 30 | Rates and policy | Poland policy rate, WIBOR, PL 10Y | Mac | D | 1990s | NBP site / Stooq (unofficial) | Med | Med |
| 33 | Volatility | MOVE (bond volatility) | Str | D | ~2002 on Yahoo | Yahoo `^MOVE` (unofficial) | Med | Med |
| 9 | Growth | PMI (ISM / S&P Global) | Mac | M | 1948 | Paid. Headline only in press releases | Hard | Med (use #8 instead) |
| 53 | Breadth | Advance / decline line | Mkt | D | 1960s | Paid / scraping (WSJ, StockCharts) | Hard | Med |
| 54 | Breadth | New 52-week highs minus lows | Mkt | D | 1960s | Computed from constituents | Hard | Med |
| 13 | Growth | Bank lending standards (SLOOS) | Mac, Str | Q | 1990 | FRED `DRTSCILM` | Easy | Low |
| 20 | Inflation | PPI | Mac | M | 1913 | FRED `PPIACO` | Easy | Low |
| 28 | Rates and policy | Fed balance sheet | Mac | W | 2002 | FRED `WALCL` | Easy | Low |
| 46 | Trend and price | Copper | Mac, Mkt | D | 2000 | Yahoo `HG=F` | Easy | Low |
| 48 | Trend and price | Bitcoin (risk appetite) | Mkt | D | 2014 | CoinGecko / Yahoo `BTC-USD` | Easy | Low |
| 65 | Credit and stress | Funding rates (SOFR, reverse repo) | Str | D | 2013–2018 | FRED `SOFR`, `RRPONTSYD` | Easy | Low |
| 73 | Sentiment, positioning, valuation | CFTC futures positioning (COT) | Mkt | W | 1986 | CFTC CSV / Socrata API | Easy | Low |
| 75 | Sentiment, positioning, valuation | Equity risk premium | Mkt | M | 1960s | Damodaran spreadsheets | Easy | Low |
| 35 | Volatility | V2X (Euro Stoxx volatility) | Str | D | 1999 | Stooq / Yahoo | Med | Low |
| 70 | Sentiment, positioning, valuation | CNN Fear & Greed | Mkt | D | ~2011 | Unofficial CNN endpoint | Med | Low (mostly overlaps other inputs) |
| 71 | Sentiment, positioning, valuation | AAII bull/bear survey | Mkt | W | 1987 | AAII (spreadsheet is member-gated) | Med | Low |
| 72 | Sentiment, positioning, valuation | Put/call ratio | Mkt | D | 2006 | CBOE CSV (current data less clean) | Med | Low |
| 74 | Sentiment, positioning, valuation | Shiller CAPE | Mkt | M | 1881 | Shiller (Yale) spreadsheet, URL changes | Med | Low (long-term only) |

## Notes
- **Checked directly on FRED:** `BAMLH0A0HYM2` (3-year limit on history), `SP500` (10-year limit), and that `STLFSI4` exists and is weekly. Everything else in this table is from memory. Verify each ID and start date before building on it.
- **Hardest to get free:** breadth (#50, #53, #54), full-history credit spreads (#60), PMIs (#9), and unofficial endpoints (#30, #33, #70).
- **Suggested first set (about 18 series):** #2, #4, #6, #14, #15, #16, #17, #23, #24, #25, #27, #31, #32, #40, #51, #61, #63, plus #47 for EUR/PLN.

## Main categories
1. **Growth**: is the economy expanding or slowing? (GDP nowcast, payrolls, jobless claims, surveys.) Feeds the macro regime.
2. **Inflation**: is price pressure rising or falling? (CPI, core PCE, breakevens, oil, wages.) Feeds the macro regime.
3. **Rates and policy**: what is the cost of money, and where is policy heading? (Fed funds, 2Y/10Y yields, yield curve, financial conditions.) Feeds the macro regime and stress.
4. **Credit**: are lenders demanding more to take risk? (High-yield and Baa spreads, HYG/LQD.) Feeds stress, and is an early warning for the macro regime.
5. **Volatility**: how much uncertainty is priced in? (VIX and its term structure, MOVE, realized volatility.) Feeds market state and stress.
6. **Trend and price**: is the market going up, down or sideways? (S&P 500 vs 200-day average, drawdown, momentum, bonds, gold, currencies.) Feeds market state.
7. **Breadth**: is the move broad or driven by a few stocks? (% above 200-day average, equal-weight vs cap-weight, sector participation.) Feeds market state.
8. **Stress and liquidity**: is the financial system under strain? (St. Louis stress index, ECB CISS, funding rates.) Feeds the stress overlay.
9. **Sentiment, positioning and valuation**: how crowded and expensive is the market? (Fear & Greed, put/call, COT, CAPE.) Low weight, used as context.

Categories 1 and 2 define the macro regime, 6 and 7 define the market state, and 4, 5 and 8 drive the stress overlay. Rates (3) feed both macro and stress.
