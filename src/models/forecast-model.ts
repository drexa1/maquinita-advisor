export abstract class ForecastModel {
    seed = 1;
    matrix?: number[][];
    abstract readonly id: string;
    abstract readonly name: string;
    abstract readonly description: string;
    abstract fit(x: number[][], y: number[][], mean: number[], scale: number[]): void;
    abstract path(start: number[], horizon: number, sample: boolean): number[][];

    explain(start: number[], horizon: number) {
        const baseline = this.path([0, 0], horizon, false);
        const growth = this.path([start[0], 0], horizon, false);
        const inflation = this.path([0, start[1]], horizon, false);
        const full = this.path(start, horizon, false);
        return full.map((row, step) => [
            baseline[step],
            row.map((value, column) => (growth[step][column] - baseline[step][column] + value - inflation[step][column]) / 2),
            row.map((value, column) => (inflation[step][column] - baseline[step][column] + value - growth[step][column]) / 2)
        ]);
    }

    inverse(matrix: number[][]) {
        const size = matrix.length;
        const rows = matrix.map((row, i) => row.concat(Array.from({ length: size }, (_, j) => Number(i === j))));
        for (let i = 0; i < size; i++) {
            const pivot = rows[i][i];
            rows[i] = rows[i].map(value => value / pivot);
            for (let j = 0; j < size; j++) {
                if (j === i) continue;
                const factor = rows[j][i];
                rows[j] = rows[j].map((value, k) => value - factor * rows[i][k]);
            }
        }
        return rows.map(row => row.slice(size));
    }

    random() {
        this.seed = (this.seed + 0x6d2b79f5) | 0;
        let value = Math.imul(this.seed ^ this.seed >>> 15, 1 | this.seed);
        value ^= value + Math.imul(value ^ value >>> 7, 61 | value);
        return ((value ^ value >>> 14) >>> 0) / 4294967296;
    }

}
