# Market regime explainer: widget candidates

One window, with optional tabs in the bottom row. These are individual widget candidates to select and arrange, rather than fixed screens.

The first three are the widgets already selected to keep.

Widget names below match the HTML and screenshot headers exactly. Reference numbers identify the concept; row numbers refer to the main grid, excluding the left portfolio rail.

- **01 - Regime lab
- **02 - Evidence desk
- **03 - Stress monitor

| # | Widget (exact screen header) | Reference / position | What it shows | What makes it interesting |
|---|---|---|---|---|
| **1** | **Current wealth** | All / left rail / top | Total portfolio value, currency conversion, daily change. | Your personal reference point for everything else. |
| **2** | **ASSETS** | All / left rail / middle | Holdings, weights, valuations, currencies and exposures. | Connects the market analysis to what you actually own. |
| **3** | **SCENARIO OVERLAYS** | All / left rail / bottom | Enable and compare assumptions such as disinflation, recession, energy shock or funding stress. | Lets you explore hypothetical outcomes independently of the model’s estimated current regime. |
| 4 | Regime posterior | 01 / row 1 / left | Probability assigned to each market state, rather than one definitive label. | Shows ambiguity: “54% expansion, 21% reflation…” is more informative than simply “bull market.” |
| 5 | Macro phase space | 01 / row 1 / middle | Position and trajectory on a growth-versus-inflation chart. | Gives an intuitive explanation of the macro environment and its direction. |
| 6 | Posterior history | 01 / row 1 / right | How estimated regime probabilities evolved over time. | Reveals gradual transitions, unstable classifications and sudden changes. |
| 7 | Why did the posterior move? | 01 / row 2 / left | Which input features pushed the model toward or away from a regime—for example, inflation momentum, spreads or yields. | Answers “Why does the model think this?” Explains the model’s decision, rather than proving economic causation. |
| 8 | Transition structure | 01 / row 2 / middle | Estimated probabilities of moving between states over a chosen horizon. | Distinguishes persistent regimes from ones that frequently deteriorate or reverse. |
| 9 | Model disagreement | 01 / row 2 / right | Different models’ estimates, their disagreement, and change-point probabilities. | Exposes dependence on the model specification instead of hiding it behind one score. |
| 10 | Regime-conditioned asset behavior | 01 / row 3 / left | Conditional returns, volatility, correlations or drawdowns for each asset class within different regimes. | Shows why the same holding can behave differently under different conditions. |
| 11 | Vintages & feature lineage | 01 / row 3 / right | Input values, transformations, release dates, revisions and the information available at each historical timestamp. | Makes the analysis reproducible and helps detect look-ahead bias. |
| 12 | Narrative topology | 02 / row 1 / left | News and document clusters: energy, monetary policy, earnings, geopolitics, technology, etc. | Shows which stories dominate attention and which new themes are emerging. |
| 13 | What changed in the evidence? | 02 / row 1 / right | New events, unusual increases in coverage, novel claims and changes in narrative tone. | Separates new information from repeated reporting of an existing story. |
| 14 | Evidence tape | 02 / row 2 / left | A chronological feed of releases, news events, filings and policy statements, with source links and extracted claims. | A technical, inspectable record of what entered the system. A strong candidate for the bottom terminal area. |
| 15 | Market response window | 02 / row 2 / right | Price, yield, currency or volatility changes before and after a selected event. | Lets you inspect whether markets reacted, in which direction, and how quickly. Association remains separate from causation. |
| 16 | Competing evidence | 02 / row 3 / left | Signals supporting a hypothesis alongside signals contradicting it. | Prevents the explainer from constructing a one-sided narrative. |
| 17 | Release watch & surprise | 02 / row 3 / middle | Upcoming releases; actual, expected and previous values; standardized surprise measurements. | Connects scheduled information arrivals to changes in the market picture. |
| 18 | Coverage & source quality | 02 / row 3 / right | Source diversity, duplicate stories, language mix, missing feeds, publication delays and ingestion delays. | Helps distinguish changes in reality from changes in what the system happened to observe. |
| 19 | Correlation structure | 03 / row 1 / left | Rolling relationships between equities, bonds, credit, currencies, commodities and crypto. | Shows when apparent diversification weakens or several assets become the same underlying exposure. |
| 20 | Liquidity plumbing | 03 / row 1 / middle | Repo conditions, funding-rate spreads, reserve balances and other monetary plumbing indicators. | Helps distinguish a funding/liquidity problem from a growth or earnings problem. |
| 21 | Stress breadth | 03 / row 1 / right | A composite stress estimate with separate volatility, credit, funding, FX and breadth components. | Shows where stress is concentrated, without requiring you to trust an unexplained aggregate score. |
| 22 | Volatility surface | 03 / row 2 / left | Implied volatility by expiry and strike, skew, term structure and downside protection pricing. | Shows how uncertainty is distributed across horizons and possible outcomes. |
| 23 | Positioning & crowding | 03 / row 2 / middle | Futures positioning, changes in net exposure and historical positioning extremes. | Helps distinguish a widely held trade from an emerging one, and exposes possible unwind pressure. |
| 24 | Outside the price tape | 03 / row 2 / right | Energy inventories, weather anomalies, electricity demand, on-chain activity and other non-price observations. | Adds independent evidence that may confirm or contradict market prices and news narratives. |
| 25 | Portfolio transmission | 03 / row 3 / left | Estimated scenario effects broken down by holding, asset class, currency or risk factor. | Answers “How would this particular market change reach my portfolio?” |
| 26 | Historical analogues | 03 / row 3 / right | Historical periods with similar macro conditions, correlations or feature patterns, including their differences. | Gives context through comparable episodes while making the similarity measure inspectable. |

For the bottom terminal area, **14, 11 and 18** naturally fit as three tabs: **evidence feed, model inputs, and source health**.

Choose candidates by number: **keep / maybe / drop**.