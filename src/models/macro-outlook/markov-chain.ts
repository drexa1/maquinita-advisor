import { Model } from "./model";

export class MarkovChain extends Model {
    readonly id: string = "markov-4-v1";
    readonly name: string = "Markov chain";
    readonly description: string = "Four observed phases; transition counts shrink towards historical phase frequencies. Paths resample historical observations in each phase.";
    mean: number[] = [];
    scale: number[] = [];
    emissions: number[][][] = [];

    fit(x: number[][], y: number[][], mean: number[], scale: number[]) {
        this.mean = mean;
        this.scale = scale;
        this.emissions = Array.from({ length: 4 }, () => []);
        const counts = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
        for (let index = 0; index < y.length; index++) {
            const from = this.phase(x[index].slice(1));
            const to = this.phase(y[index]);
            counts[from][to]++;
            this.emissions[to].push(y[index]);
        }
        this.matrix = counts.map(row => {
            const total = row.reduce((sum, value) => sum + value, 0) + 2;
            return row.map((value, phase) => (value + 2 * this.emissions[phase].length / y.length) / total);
        });
    }

    path(start: number[], lookAhead: number, sample: boolean) {
        let probabilities = [0, 0, 0, 0];
        probabilities[this.phase(start)] = 1;
        const points: number[][] = [];
        for (let step = 0; step < lookAhead; step++) {
            probabilities = [0, 1, 2, 3].map(phase => probabilities.reduce((sum, value, from) => sum + value * this.matrix![from][phase], 0));
            if (sample) {
                let draw = this.random();
                let phase = 0;
                while (phase < 3 && draw >= probabilities[phase]) draw -= probabilities[phase++];
                const pool = this.emissions[phase];
                points.push(pool[Math.floor(this.random() * pool.length)]);
                probabilities = [0, 0, 0, 0];
                probabilities[phase] = 1;
            } else {
                points.push([0, 1].map(column => this.emissions.reduce((sum, pool, phase) => sum
                    + (pool.length ? probabilities[phase] * pool.reduce((total, row) => total + row[column], 0) / pool.length : 0), 0)));
            }
        }
        return points;
    }

    protected phase(state: number[]) {
        const growth = state[0] * this.scale[0] + this.mean[0];
        const inflation = state[1] * this.scale[1] + this.mean[1];
        if (growth >= 0)
            return inflation >= 0 ? 1 : 0;
        return inflation >= 0 ? 2 : 3;
    }
}