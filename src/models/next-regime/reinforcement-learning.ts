import { MarkovChain } from "./markov-chain";

export class ReinforcementLearning extends MarkovChain {
    id = "bandit-reinforce-v1";
    name = "Reinforcement learning";
    description = "Experimental contextual bandit: a softmax policy learns phase predictions with sampled-action rewards and an entropy bonus.";
    weights: number[][] = [];

    fit(x: number[][], y: number[][], mean: number[], scale: number[]) {
        super.fit(x, y, mean, scale);
        this.matrix = undefined;
        this.weights = Array.from({ length: 4 }, () => [0, 0, 0]);
        let baseline = .25;
        for (let epoch = 0; epoch < 30; epoch++) for (let index = 0; index < x.length; index++) {
            const state = x[index].slice(1);
            const probabilities = this.policy(state);
            let draw = this.random();
            let action = 0;
            while (action < 3 && draw >= probabilities[action]) draw -= probabilities[action++];
            const reward = Number(action === this.phase(y[index]));
            const advantage = reward - baseline;
            baseline = .95 * baseline + .05 * reward;
            const entropy = -probabilities.reduce((sum, p) => sum + (p ? p * Math.log(p) : 0), 0);
            for (let phase = 0; phase < 4; phase++) for (let feature = 0; feature < 3; feature++) {
                const gradient = advantage * (Number(phase === action) - probabilities[phase])
                    - (probabilities[phase] ? .03 * probabilities[phase] * (Math.log(probabilities[phase]) + entropy) : 0);
                this.weights[phase][feature] += .015 * gradient * x[index][feature] - .0001 * this.weights[phase][feature];
            }
        }
    }

    path(start: number[], lookAhead: number, sample: boolean) {
        let state = start;
        const points: number[][] = [];
        for (let step = 0; step < lookAhead; step++) {
            const probabilities = this.policy(state);
            if (sample) {
                let draw = this.random();
                let phase = 0;
                while (phase < 3 && draw >= probabilities[phase]) draw -= probabilities[phase++];
                const pool = this.emissions[phase];
                state = pool[Math.floor(this.random() * pool.length)];
            } else {
                state = [0, 1].map(column => this.emissions.reduce((sum, pool, phase) => sum
                    + (pool.length ? probabilities[phase] * pool.reduce((total, row) => total + row[column], 0) / pool.length : 0), 0));
            }
            points.push(state);
        }
        return points;
    }

    private policy(state: number[]) {
        const logits = this.weights.map((row, phase) => this.emissions[phase].length
            ? row[0] + row[1] * state[0] + row[2] * state[1] : -Infinity);
        const maximum = Math.max(...logits);
        const exponentials = logits.map(value => Math.exp(value - maximum));
        const total = exponentials.reduce((sum, value) => sum + value, 0);
        return exponentials.map(value => value / total);
    }
}