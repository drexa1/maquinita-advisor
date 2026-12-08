import { IngestionService } from "./ingestion";

void collect();

async function collect() {
    const ingestion = new IngestionService("db/db.sqlite", false, "logs");
    ingestion.progress = console.log;
    console.time("Ingestion");
    try {
        const result = await ingestion.sync({ series: process.argv[2], force: true });
        console.log(result);
        if (Object.keys(result.failed).length) process.exitCode = 1;
    } catch (error) {
        console.error(error);
        process.exitCode = 1;
    } finally {
        await ingestion.close();
        console.timeEnd("Ingestion");
    }
}