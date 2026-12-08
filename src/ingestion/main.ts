import { IngestionService } from "./ingestion";

void collect();

async function collect() {
    const ingestion = new IngestionService("db/db.sqlite", false, "logs", "models");
    ingestion.progress = console.log;
    console.time("Ingestion");
    try {
        const target = process.argv[2];
        if (target === "failed") {
            const failed = ingestion.failed();
            console.log(failed.length ? `Retrying ${failed.join(", ")}` : "No failed series");
            for (const series of failed) {
                const result = await ingestion.sync({ series, force: true });
                if (Object.keys(result.failed).length) {
                    console.log(result.failed);
                    process.exitCode = 1;
                }
            }
        } else if (target !== "documents") {
            const result = await ingestion.sync({ series: target, force: true });
            console.log(result);
            if (Object.keys(result.failed).length)
                process.exitCode = 1;
        }
        if (!target || target === "documents") {
            const result = await ingestion.syncDocuments({ force: true });
            console.log(result);
            if (Object.keys(result.failed).length) process.exitCode = 1;
        }
    } catch (error) {
        console.error(error);
        process.exitCode = 1;
    } finally {
        await ingestion.close();
        console.timeEnd("Ingestion");
    }
}