import { execFileSync } from "node:child_process";

const output = execFileSync("sqlite3", [
    "-readonly",
    "-header",
    "-column",
    "db/db.sqlite",
    ".read db/status.sql"
], { encoding: "utf8" });

// Prints ingestion status errors in red.
for (const line of output.trimEnd().split(/\r?\n/)) {
    const status = line.trimStart().split(/\s+/)[3];
    const formatted = /^[- ]+$/.test(line) ? "─".repeat(line.length) : line;
    console.log(status === "error" ? `\u001b[31m${formatted}\u001b[0m` : formatted);
}