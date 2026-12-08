import path from "node:path";

type Extractor = (texts: string[], options: { pooling: "mean"; normalize: boolean }) => Promise<{ data: Float32Array; dims: number[] }>;

const load = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<{
    pipeline(task: string, model: string, options: Record<string, unknown>): Promise<Extractor>;
    env: { cacheDir: string };
}>;

export class Embedder {
    private extractor?: Promise<Extractor>;

    constructor(
        private readonly model: string,
        private readonly directory?: string,
        private readonly log: (message: string) => void = () => undefined
    ) {}

    // Unit vectors stored as int8 (value * 127) to keep the database small.
    async embed(texts: string[]) {
        const extractor = await this.load();
        const result: Int8Array[] = [];
        for (let start = 0; start < texts.length; start += 32) {
            const { data, dims } = await extractor(texts.slice(start, start + 32), { pooling: "mean", normalize: true });
            for (let row = 0; row < dims[0]; row++)
                result.push(Int8Array.from(data.subarray(row * dims[1], (row + 1) * dims[1]), value => Math.round(value * 127)));
        }
        return result;
    }

    private load() {
        this.extractor ??= (async () => {
            const { pipeline, env } = await load("@huggingface/transformers");
            if (this.directory) env.cacheDir = path.resolve(this.directory);
            this.log(`Loading embedding model ${this.model}`);
            const files = new Set<string>();
            return pipeline("feature-extraction", this.model, {
                dtype: "q8",
                progress_callback: (progress: { status: string; file?: string }) => {
                    if (progress.status === "done" && progress.file && !files.has(progress.file)) {
                        files.add(progress.file);
                        this.log(`  Loaded ${progress.file}`);
                    }
                }
            });
        })().catch(error => {
            this.extractor = undefined;
            throw error;
        });
        return this.extractor;
    }
}

export function similarity(a: Int8Array, b: Int8Array) {
    let sum = 0;
    for (let index = 0; index < a.length; index++) sum += a[index] * b[index];
    return sum / (127 * 127);
}

export function vector(blob: unknown) {
    const bytes = blob as Uint8Array;
    return new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}
