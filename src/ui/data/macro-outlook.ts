import {MacroRegime} from "../../types/macro-regime.js";
import {MacroRadar} from "./macro-radar";
import {Model} from "../../models/macro-outlook/model";
import {RandomForest} from "../../models/macro-outlook/random-forest";
import {MarkovChain} from "../../models/macro-outlook/markov-chain";
import {ReinforcementLearning} from "../../models/macro-outlook/reinforcement-learning";
import {setImmediate as defer} from "node:timers/promises";
import {createHash} from "node:crypto";

import type {Sql} from "../../repository/sql";
import type {Window} from "../../types/global";
import type { Region } from "../../types/macro-regime";

const SAMPLES = 1200;
const LOOK_AHEAD = 6;
const WARMUP = 120;
const REGIMES = Object.values(MacroRegime);

export class MacroOutlook {
    signature?: string;
    cache?: Awaited<ReturnType<Window["metrics"]["macroOutlook"]>>;
    pending?: Promise<NonNullable<typeof this.cache>>;
    private readonly database: Sql;
    private readonly strategies: Model[];
    private readonly region: Region;

    constructor(database: Sql,
                strategies: Model[] = [new RandomForest(), new MarkovChain(), new ReinforcementLearning()],
                region: Region = "us") {
        this.database = database;
        this.strategies = strategies;
        this.region = region;
    }

    // noinspection JSUnusedGlobalSymbols
    read(model?: string, lookAhead = 3) {
        this.pending ??= this.update().finally(() => { this.pending = undefined; });
        return this.pending.then(data => {
            const models = this.rank(data.forecasts, lookAhead);
            const selected = models.find(strategy => strategy.id === model) ?? models[0];
            return { ...data, models, model: selected?.id, forecasts: data.forecasts.filter(forecast => forecast.model === selected?.id) };
        });
    }

    private async update(): Promise<NonNullable<typeof this.cache>> {
        const history = new MacroRadar(this.database).history(this.region);
        const signature = createHash("sha256").update(JSON.stringify(history)).digest("hex");
        if (signature === this.signature && this.cache) return this.cache;
        const saved = new Map(this.database.getAll("forecasts")
            .filter(row => (this.region === "eu") === String(row.id).startsWith("eu:")
                && this.strategies.some(strategy => strategy.id === row.model))
            .map(row => [String(row.id), row]));
        const today = new Date().toISOString().slice(0, 10);
        for (let index = WARMUP; index < history.length; index++) for (const strategy of this.strategies) {
            const origin = history[index];
            const backtest = origin.date !== today;
            const id = `${this.region === "eu" ? "eu:" : ""}${strategy.id}:`
                + `${backtest ? "backtest" : "issued"}:${origin.date}`
                + `${backtest ? "" : `:${signature.slice(0, 16)}`}`;
            if (saved.has(id)) continue;
            const forecast = this.predict(history.slice(0, index + 1), id, backtest, strategy);
            if (!forecast) continue;
            const row = {
                id, issued: forecast.issued, created: forecast.created, model: strategy.id, backtest: Number(backtest),
                prediction: JSON.stringify(forecast), observed: "[]"
            };
            this.database.save("forecasts", row, ["id"], ["id"]);
            saved.set(id, this.database.get("forecasts", { id })!);
            await defer();
        }
        const forecasts = [...saved.values()].map(row => {
            const strategy = this.strategies.find(strategy => strategy.id === row.model)!;
            const forecast = JSON.parse(String(row.prediction)) as NonNullable<typeof this.cache>["forecasts"][number];
            this.database.transaction(() => {
                forecast.observed = JSON.parse(String(this.database.get("forecasts", { id: forecast.id })!.observed));
                let changed = false;
                for (const point of forecast.points) {
                    if (point.date > today || forecast.observed.some(observed => observed.date === point.date)) continue;
                    const actual = history.find(actual => actual.date === point.date);
                    if (!actual) continue;
                    const growthGap = actual.growth - actual.growthBenchmark;
                    const inflationGap = actual.inflation - actual.inflationBenchmark;
                    const inverse = strategy.inverse(point.covariance);
                    const error = [growthGap - point.growthGap, inflationGap - point.inflationGap];
                    const distance = Math.sqrt(error.reduce((sum, value, i) => sum + value * error.reduce((inner, item, j) => inner + inverse[i][j] * item, 0), 0)) / point.radius;
                    forecast.observed.push({ date: point.date, regime: actual.regime, growthGap, inflationGap, x: actual.x, y: actual.y, inside: distance <= 1, distance });
                    changed = true;
                }
                if (changed) this.database.update("forecasts", { observed: JSON.stringify(forecast.observed) }, { id: forecast.id });
            });
            return forecast;
        }).sort((a, b) => a.issued.localeCompare(b.issued) || a.created.localeCompare(b.created) || a.id.localeCompare(b.id));
        this.signature = signature;
        const models = this.rank(forecasts);
        this.cache = { history, forecasts, models, model: models[0]?.id };
        return this.cache;
    }

    private predict(history: ReturnType<MacroRadar["history"]>, id: string, backtest: boolean, strategy = this.strategies[0]): NonNullable<typeof this.cache>["forecasts"][number] | undefined {
        const values = history.map(point => [point.growth - point.growthBenchmark, point.inflation - point.inflationBenchmark]);
        const mean = [0, 1].map(column => values.reduce((sum, row) => sum + row[column], 0) / values.length);
        const scale = mean.map((value, column) => Math.sqrt(values.reduce((sum, row) => sum + (row[column] - value) ** 2, 0) / values.length));
        const normalized = values.map(row => row.map((value, column) => (value - mean[column]) / scale[column]));
        const x: number[][] = [];
        const y: number[][] = [];
        for (let index = 1; index < history.length; index++) {
            const previous = new Date(history[index - 1].date);
            const next = new Date(Date.UTC(previous.getUTCFullYear(), previous.getUTCMonth() + 1, 1)).toISOString().slice(0, 7);
            if (history[index].date.slice(0, 7) !== next) continue;
            x.push([1, ...normalized[index - 1]]);
            y.push(normalized[index]);
        }
        if (x.length < WARMUP) return;
        strategy.seed = Number.parseInt(createHash("sha256").update(id).digest("hex").slice(0, 8), 16);
        strategy.fit(x, y, mean, scale);
        const origin = history.at(-1)!;
        const originDate = new Date(origin.date);
        const dates = Array.from({ length: LOOK_AHEAD }, (_, index) => new Date(Date.UTC(originDate.getUTCFullYear(), originDate.getUTCMonth() + index + 2, 0)).toISOString().slice(0, 10));
        const samples: number[][][] = Array.from({ length: LOOK_AHEAD }, () => []);
        const crossings: number[] = [];
        for (let sample = 0; sample < SAMPLES; sample++) {
            const path = strategy.path(normalized.at(-1)!, LOOK_AHEAD, true);
            let crossed = false;
            for (let step = 0; step < LOOK_AHEAD; step++) {
                const state = path[step];
                const raw = state.map((value, column) => mean[column] + value * scale[column]);
                samples[step].push(raw);
                let phase: number;
                if (raw[0] >= 0) phase = raw[1] >= 0 ? 1 : 0;
                else phase = raw[1] >= 0 ? 2 : 3;
                if (!crossed && REGIMES[phase] !== origin.regime) {
                    crossings.push(step);
                    crossed = true;
                }
            }
        }
        const components = strategy.explain(normalized.at(-1)!, LOOK_AHEAD);
        const points = dates.map((date, step) => {
            const drivers = components[step].map((row, group) => row.map((value, column) => value * scale[column] + Number(group === 0) * mean[column]));
            const center = [0, 1].map(column => drivers.reduce((sum, row) => sum + row[column], 0));
            const covariance = [0, 1].map(i => [0, 1].map(j => samples[step].reduce((sum, row) => sum + (row[i] - center[i]) * (row[j] - center[j]), 0) / SAMPLES));
            const inverse = strategy.inverse(covariance);
            const distances = samples[step].map(row => {
                const error = row.map((value, column) => value - center[column]);
                return error.reduce((sum, value, i) => sum + value * error.reduce((inner, item, j) => inner + inverse[i][j] * item, 0), 0);
            }).sort((a, b) => a - b);
            const probabilities = [0, 0, 0, 0];
            for (const raw of samples[step]) {
                let phase: number;
                if (raw[0] >= 0)
                    phase = raw[1] >= 0 ? 1 : 0;
                else
                    phase = raw[1] >= 0 ? 2 : 3;
                probabilities[phase]++;
            }
            const phase = probabilities.indexOf(Math.max(...probabilities));
            return {
                date, growthGap: center[0], inflationGap: center[1], x: Math.tanh(center[0] / 2), y: Math.tanh(center[1] / 2),
                regime: REGIMES[phase], probabilities: probabilities.map(count => count / SAMPLES), covariance,
                radius: Math.sqrt(distances[Math.floor(SAMPLES * .8)]), drivers
            };
        });
        crossings.sort((a, b) => a - b);
        return {
            id, issued: origin.date, created: new Date().toISOString(), model: strategy.id, backtest, origin,
            training: { from: history[0].date, to: origin.date, observations: x.length }, points, observed: [], matrix: strategy.matrix,
            transition: crossings.length ? {
                probability: crossings.length / SAMPLES,
                from: dates[crossings[Math.floor(crossings.length * .1)]], to: dates[crossings[Math.floor(crossings.length * .9)]]
            } : null
        };
    }

    private rank(forecasts: NonNullable<typeof this.cache>["forecasts"], lookAhead = 3) {
        const sets = this.strategies.map(strategy => new Set(forecasts.filter(forecast => forecast.backtest && forecast.model === strategy.id
            && forecast.observed.some(observed => observed.date === forecast.points[lookAhead - 1].date)).map(forecast => forecast.issued)));
        const common = [...sets[0]].filter(date => sets.every(set => set.has(date))).sort();
        const split = Math.floor(common.length * .7);
        return this.strategies.map(strategy => {
            const records = forecasts.filter(forecast => forecast.model === strategy.id && forecast.backtest);
            return {
                model: {
                    id: strategy.id, name: strategy.name, description: strategy.description,
                    validation: this.score(records, common.slice(0, split), lookAhead),
                    test: this.score(records, common.slice(split), lookAhead)
                },
                score: this.score(records, common, lookAhead)
            };
        }).sort((a, b) => (b.score.accuracy ?? -1) - (a.score.accuracy ?? -1)
            || (a.score.brier ?? Infinity) - (b.score.brier ?? Infinity)).map(candidate => candidate.model);
    }

    private score(forecasts: NonNullable<typeof this.cache>["forecasts"], dates: string[], lookAhead: number) {
        let brier = 0;
        let hits = 0;
        for (const date of dates) {
            const forecast = forecasts.find(forecast => forecast.issued === date)!;
            const point = forecast.points[lookAhead - 1];
            const actual = forecast.observed.find(observed => observed.date === point.date)!;
            hits += Number(point.regime === actual.regime);
            brier += point.probabilities.reduce((sum, probability, index) => sum + (probability - Number(REGIMES[index] === actual.regime)) ** 2, 0);
        }
        return { n: dates.length, brier: dates.length ? brier / dates.length : null, accuracy: dates.length ? hits / dates.length : null, from: dates.at(0), to: dates.at(-1) };
    }
}