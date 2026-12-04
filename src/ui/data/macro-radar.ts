import type { Sql } from "../../repository/sql";
import { MacroRegime } from "../../types/macro-regime";

const INFLATION_BENCHMARK = 2;

export class MacroRadar {
    constructor(private readonly database: Sql) {}

    history() {
        const inputs = ["us.gdp_nowcast", "us.potential_gdp", "us.pce_index", "us.pce_nowcast", "us.gdp_growth_monthly", "us.gdp_level"].map(id => {
            // A download date is not a release date. Only published archives can reconstruct what was known.
            const versions = this.database.getAll("vintages", { source_id: id }).filter(point => point.origin !== "snapshot");
            versions.sort((a, b) => String(a.vintage_date).localeCompare(String(b.vintage_date)));
            return { versions, index: 0, current: new Map<string, typeof versions[number]>() };
        });
        const points = [];
        const today = new Date().toISOString().slice(0, 10);
        for (let month = new Date("2000-01-01"); month.toISOString().slice(0, 10) <= today; month.setUTCMonth(month.getUTCMonth() + 1)) {
            const end = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
            const cutoff = end < today ? end : today;
            const quarter = new Date(Date.UTC(month.getUTCFullYear(), Math.floor(month.getUTCMonth() / 3) * 3, 1)).toISOString().slice(0, 10);
            // Each frame uses releases and revisions available at its cutoff, never today's revised history.
            const [gdpNowcast, potential, pceIndex, pceNowcast, monthlyGdp, gdpIndex] = inputs.map(input => {
                while (input.index < input.versions.length && String(input.versions[input.index].vintage_date) <= cutoff) {
                    const point = input.versions[input.index++];
                    input.current.set(String(point.date), point);
                }
                return new Map([...input.current].filter(([date, point]) => date <= cutoff && point.value !== null
                    && point.status !== "deleted"
                    && (!point.vintage_end || String(point.vintage_end) >= cutoff)));
            });
            // Published nowcasts pool many economic inputs.
            // Prefer them to another arbitrary weighted basket.
            // BBK monthly GDP, then released quarterly GDP, cover dates without a current-quarter Atlanta estimate.
            const growthReading = [
                { source: "us.gdp_nowcast", point: gdpNowcast.get(quarter) },
                { source: "us.gdp_growth_monthly", point: this.latest(monthlyGdp, cutoff, 3) },
                { source: "us.gdp_level", point: this.latest(gdpIndex, cutoff, 6) }
            ].find(reading => reading.point);
            const growthPoint = growthReading?.point;
            const inflationPoint = pceNowcast.get(quarter) ?? this.latest(pceIndex, cutoff, 3);
            if (!growthPoint || !inflationPoint) continue;
            const growthDate = String(growthPoint.date);
            const inflationDate = String(inflationPoint.date);
            const growthSource = growthReading!.source;
            const inflationSource = pceNowcast.has(quarter) ? "us.pce_nowcast" : "us.pce_index";
            const growth = growthSource === "us.gdp_level" ? this.change(gdpIndex, growthDate, 3, 4) : Number(growthPoint.value);
            // Seasonally adjusted three-month PCE growth has the same annualised units as the quarterly nowcast.
            const inflation = inflationSource === "us.pce_index" ? this.change(pceIndex, inflationDate, 3, 4) : Number(inflationPoint.value);
            // Strong/weak growth means above/below CBO potential growth.
            // Inflation is compared with a fixed 2% PCE anchor.
            // These are level comparisons, not claims that growth or inflation must be speeding up.
            const growthBenchmark = this.change(potential, quarter, 12, 1);
            if (growth === undefined || inflation === undefined || growthBenchmark === undefined) continue;
            const regime = growth >= growthBenchmark
                ? inflation >= INFLATION_BENCHMARK ? MacroRegime.Reflation : MacroRegime.Goldilocks
                : inflation >= INFLATION_BENCHMARK ? MacroRegime.Stagflation : MacroRegime.Slowdown;
            // Two percentage points set the drawing scale only. They do not change quadrant membership.
            const x = Math.tanh((growth - growthBenchmark) / 2);
            const y = Math.tanh((inflation - INFLATION_BENCHMARK) / 2);
            points.push({
                date: cutoff, period: growthDate, growth, inflation, x, y, regime,
                growthBenchmark, inflationBenchmark: INFLATION_BENCHMARK,
                growthSource, inflationSource, growthDate, inflationDate,
                growthRelease: String(growthPoint.vintage_date), inflationRelease: String(inflationPoint.vintage_date)
            });
        }
        return points;
    }

    private latest(values: Map<string, ReturnType<Sql["getAll"]>[number]>, cutoff: string, months: number) {
        const date = new Date(cutoff);
        const earliest = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - months, 1)).toISOString().slice(0, 10);
        return [...values.values()].filter(point => String(point.date) >= earliest)
            .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
    }

    private change(values: Map<string, ReturnType<Sql["getAll"]>[number]>, period: string, months: number, annualise: number) {
        const date = new Date(period);
        const previous = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - months, 1)).toISOString().slice(0, 10);
        const current = values.get(period)?.value;
        const base = values.get(previous)?.value;
        if (current === undefined || base === undefined) return;
        return ((Number(current) / Number(base)) ** annualise - 1) * 100;
    }
}