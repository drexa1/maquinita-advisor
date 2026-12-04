import type { Sql } from "../repository/sql";

export function macroRegime(database: Sql) {
    const inputs = ["us.industrial_production", "us.headline_cpi_index", "us.core_cpi_index"].map(id => {
        const versions = database.getAll("vintages", { source_id: id });
        versions.sort((a, b) => String(a.vintage_date).localeCompare(String(b.vintage_date)) || Number(a.origin !== "snapshot") - Number(b.origin !== "snapshot"));
        return { versions, index: 0, current: new Map<string, typeof versions[number]>() };
    });
    const points = [];
    const growthHistory: number[] = [];
    const inflationHistory: number[] = [];
    const today = new Date().toISOString().slice(0, 10);
    let growthSign = 1;
    let inflationSign = 1;
    for (let month = new Date("1990-01-01"); month.toISOString().slice(0, 10) <= today; month.setUTCMonth(month.getUTCMonth() + 1)) {
        const end = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
        const cutoff = end < today ? end : today;
        const values = inputs.map(input => {
            while (input.index < input.versions.length && String(input.versions[input.index].vintage_date) <= cutoff) {
                const point = input.versions[input.index++];
                input.current.set(String(point.date), point);
            }
            return new Map([...input.current].filter(([date, point]) => date <= cutoff && point.value !== null
                && point.status !== "deleted"
                && (!point.vintage_end || String(point.vintage_end) >= cutoff)).map(([date, point]) => [date, Number(point.value)]));
        });
        const dates = [...values[0].keys()].filter(date => values.every(input => input.has(date))).sort().reverse();
        for (const period of dates) {
            const growth = momentum(values[0], period);
            const headline = momentum(values[1], period);
            const core = momentum(values[2], period);
            if (growth === undefined || headline === undefined || core === undefined) continue;
            const inflation = (headline + core) / 2;
            growthHistory.push(growth);
            inflationHistory.push(inflation);
            const x = normalize(growthHistory);
            const y = normalize(inflationHistory);
            if (Math.abs(x) > .1) growthSign = Math.sign(x);
            if (Math.abs(y) > .1) inflationSign = Math.sign(y);
            const regime = growthSign > 0
                ? inflationSign > 0
                    ? "Reflation"
                    : "Goldilocks"
                : inflationSign > 0
                    ? "Stagflation"
                    : "Slowdown";
            if (cutoff >= "2000-01-01")
                points.push({ date: cutoff, period, growth, inflation, x, y, regime });
            break;
        }
    }
    return points;
}

function momentum(values: Map<string, number>, period: string) {
    const date = new Date(period);
    const changes: number[] = [];
    for (let offset = 0; offset < 6; offset++) {
        const current = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - offset, 1));
        const previous = new Date(Date.UTC(current.getUTCFullYear() - 1, current.getUTCMonth(), 1));
        const value = values.get(current.toISOString().slice(0, 10));
        const base = values.get(previous.toISOString().slice(0, 10));
        if (value === undefined || base === undefined) return;
        changes.push((value / base - 1) * 100);
    }
    return (changes.slice(0, 3).reduce((sum, value) => sum + value, 0) - changes.slice(3).reduce((sum, value) => sum + value, 0)) / 3;
}

function normalize(history: number[]) {
    const window = history.slice(-60);
    const scale = Math.sqrt(window.reduce((sum, value) => sum + value * value, 0) / window.length);
    return scale === 0 ? 0 : Math.tanh(history.at(-1)! / scale);
}