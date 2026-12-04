import { ForecastModel } from "./forecast-model";

import type { ForestNode } from "../types/random-forest";

export class RandomForest extends ForecastModel {
    id = "forest-ar-v1";
    name = "Random forest";
    description = "Nonlinear autoregression using growth, inflation and their changes. Block-bootstrap trees and leaf outcomes supply predictive paths.";
    trees: ForestNode[][] = [];
    previous: number[] = [];

    fit(x: number[][], y: number[][]) {
        const features = x.map((row, index) => {
            const contiguous = index > 0 && row[1] === y[index - 1][0] && row[2] === y[index - 1][1];
            return [row[1], row[2], contiguous ? row[1] - x[index - 1][1] : 0, contiguous ? row[2] - x[index - 1][2] : 0];
        });
        this.previous = x.at(-1)!.slice(1);
        this.trees = [];
        for (let tree = 0; tree < 40; tree++) {
            const rows: number[] = [];
            while (rows.length < y.length) {
                const start = Math.floor(this.random() * (y.length - 3));
                for (let offset = 0; offset < 4 && rows.length < y.length; offset++) rows.push(start + offset);
            }
            const nodes: ForestNode[] = [];
            this.grow(nodes, features, y, rows, 0);
            this.trees.push(nodes);
        }
    }

    path(start: number[], horizon: number, sample: boolean) {
        const tree = sample ? this.trees[Math.floor(this.random() * this.trees.length)] : undefined;
        let state = start;
        let previous = this.previous;
        const points: number[][] = [];
        for (let step = 0; step < horizon; step++) {
            const features = [state[0], state[1], state[0] - previous[0], state[1] - previous[1]];
            const leaves = (tree ? [tree] : this.trees).map(nodes => {
                let index = 0;
                while (nodes[index].feature >= 0) index = features[nodes[index].feature] <= nodes[index].threshold ? nodes[index].left : nodes[index].right;
                return nodes[index];
            });
            previous = state;
            state = sample ? leaves[0].values[Math.floor(this.random() * leaves[0].values.length)]
                : [0, 1].map(column => leaves.reduce((sum, leaf) => sum + leaf.mean[column], 0) / leaves.length);
            points.push(state);
        }
        return points;
    }

    private grow(nodes: ForestNode[], x: number[][], y: number[][], rows: number[], depth: number): number {
        const index = nodes.length;
        const mean = [0, 1].map(column => rows.reduce((sum, row) => sum + y[row][column], 0) / rows.length);
        nodes.push({ feature: -1, threshold: 0, left: -1, right: -1, values: rows.map(row => y[row]), mean });
        if (depth >= 5 || rows.length < 16) return index;
        const features = [0, 1, 2, 3];
        for (let i = 3; i > 0; i--) {
            const j = Math.floor(this.random() * (i + 1));
            [features[i], features[j]] = [features[j], features[i]];
        }
        let best = Infinity;
        let split: { feature: number; threshold: number; left: number[]; right: number[] } | undefined;
        for (const feature of features.slice(0, 2)) for (let candidate = 0; candidate < 8; candidate++) {
            const threshold = x[rows[Math.floor(this.random() * rows.length)]][feature];
            const left = rows.filter(row => x[row][feature] <= threshold);
            const right = rows.filter(row => x[row][feature] > threshold);
            if (left.length < 8 || right.length < 8) continue;
            let error = 0;
            for (const group of [left, right]) for (let column = 0; column < 2; column++) {
                const sum = group.reduce((sum, row) => sum + y[row][column], 0);
                error += group.reduce((sum, row) => sum + y[row][column] ** 2, 0) - sum ** 2 / group.length;
            }
            if (error < best) {
                best = error;
                split = { feature, threshold, left, right };
            }
        }
        if (split) {
            nodes[index].feature = split.feature;
            nodes[index].threshold = split.threshold;
            nodes[index].values = [];
            nodes[index].left = this.grow(nodes, x, y, split.left, depth + 1);
            nodes[index].right = this.grow(nodes, x, y, split.right, depth + 1);
        }
        return index;
    }
}