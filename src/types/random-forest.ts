export interface ForestNode {
    feature: number;
    threshold: number;
    left: number;
    right: number;
    values: number[][];
    mean: number[];
}