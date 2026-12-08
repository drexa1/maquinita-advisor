import path from "node:path";
import { readFileSync } from "node:fs";
import { parse } from "smol-toml";

import type { Sql } from "../../repository/sql";
import type { Region } from "../../types/macro-regime";
import type { CategoriesConfig, CategoryReading, MetricConfig } from "../../types/categories";

const WINDOW_MONTHS = 60;
const HOLD_MONTHS = 3;

const { categories, metric } = parse(readFileSync(path.resolve(__dirname, "../../../public/config/categories.toml"), "utf8"));
const config: CategoriesConfig = { categories, metrics: metric ?? [] } as unknown as CategoriesConfig;

export class Categories {
    readonly database: Sql;

    constructor(database: Sql) {
        this.database = database;
    }

    read(region: Region = "us"): CategoryReading[] {
        return config.categories.map(category => {
            const metric = config.metrics.find(metric => metric.region.toLowerCase() === region && metric.category === category);
            if (!metric) return { category, unit: "", series: [], points: [] };
            const series = metric.series.map(item => ({
                ...item, name: String(this.database.get("sources", { id: item.id })?.name ?? item.id)
            }));
            const fuse = series.length > 1 ? metric.fuse ?? "zscore" : undefined;
            const unit = fuse === "zscore" ? "σ" : metric.unit ?? "";
            return { category, fuse, unit, series, points: this.fuse(metric, fuse) };
        });
    }

    private fuse(metric: MetricConfig, fuse: CategoryReading["fuse"]) {
        const inputs = metric.series.map(item => {
            const months = this.monthly(item.id, item.transform === "yoy");
            if (item.invert) for (const [month, value] of months) months.set(month, -value);
            return fuse === "zscore" ? this.standardise(months) : months;
        }).filter(months => months.size);
        if (!inputs.length) return [];
        const first = Math.min(...inputs.map(months => Math.min(...months.keys())));
        const last = Math.max(...inputs.map(months => Math.max(...months.keys())));
        const held = inputs.map(() => ({ month: -Infinity, value: 0 }));
        const points: CategoryReading["points"] = [];
        for (let month = first; month <= last; month++) {
            const values: number[] = [];
            inputs.forEach((months, index) => {
                const value = months.get(month);
                if (value !== undefined) held[index] = { month, value };
                if (month - held[index].month <= HOLD_MONTHS) values.push(held[index].value);
            });
            if (!values.length) continue;
            points.push({ date: this.label(month), value: values.reduce((sum, value) => sum + value, 0) / values.length });
        }
        return points.slice(-WINDOW_MONTHS);
    }

    // Months are numbered as year * 12 + month so they can be compared and stepped through.
    private monthly(id: string, yoy: boolean) {
        const rows = this.database.getAll("observations", { source_id: id })
            .filter(row => row.value !== null && row.value !== undefined && Number.isFinite(Number(row.value)))
            .sort((a, b) => String(a.date).localeCompare(String(b.date)));
        const months = new Map<number, number>();
        for (const row of rows) {
            const date = String(row.date);
            months.set(Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1, Number(row.value));
        }
        if (!yoy) return months;
        const changes = new Map<number, number>();
        for (const [month, value] of months) {
            const base = months.get(month - 12);
            if (base) changes.set(month, (value / base - 1) * 100);
        }
        return changes;
    }

    private standardise(months: Map<number, number>) {
        const values = [...months.values()];
        const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
        const deviation = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
        if (!deviation) return new Map<number, number>();
        return new Map([...months].map(([month, value]) => [month, (value - mean) / deviation]));
    }

    private label(month: number) {
        return `${Math.floor(month / 12)}-${String(month % 12 + 1).padStart(2, "0")}`;
    }
}