import currentWealth from "./current-wealth.js";
import projectedWealth from "./projected-wealth.js";
import downside from "./downside.js";
import contribution from "./contribution.js";
import assets from "./assets.js";
import forecast from "./forecast.js";
import scenarios from "./scenarios.js";
import marketRegimes from "./market-regimes.js";

export const widgetRenderers = {
    "current-wealth": currentWealth,
    "projected-wealth": projectedWealth,
    downside,
    contribution,
    assets,
    forecast,
    scenarios,
    "market-regimes": marketRegimes,
};