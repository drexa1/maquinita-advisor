import { DatabaseSync } from "node:sqlite";
import type { SQLInputValue } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

export class Sql {
    private readonly connection: DatabaseSync;
    private readonly statements = new Map<string, ReturnType<DatabaseSync["prepare"]>>();

    constructor(file: string) {
        mkdirSync(path.dirname(file), { recursive: true });
        this.connection = new DatabaseSync(file);
        this.connection.exec(readFileSync(path.resolve(__dirname, "../../db/schema.sql"), "utf8"));
    }

    get(table: string, filters: Record<string, SQLInputValue>) {
        const conditions = Object.keys(filters).map(field => `"${field}" IS ?`).join(" AND ");
        const statement = this.statement(`SELECT * FROM "${table}" WHERE ${conditions} LIMIT 1`);
        return statement.get(...Object.values(filters));
    }

    getAll(table: string, filters: Record<string, SQLInputValue> = {}, range?: { field: string; from: string; to: string }) {
        const conditions = Object.keys(filters).map(field => `"${field}" IS ?`);
        const values = Object.values(filters);
        if (range) {
            conditions.push(`"${range.field}" BETWEEN ? AND ?`);
            values.push(range.from, range.to);
        }
        const where = conditions.length ? ` WHERE ${conditions.join(" AND ")}` : "";
        const statement = this.statement(`SELECT * FROM "${table}"${where}`);
        return statement.all(...values);
    }

    getLatest(table: string, field: string, limit: number, columns: string[] = [], within?: { field: string; values: string[] }) {
        const selected = columns.length ? columns.map(column => `"${column}"`).join(", ") : "*";
        const where = within ? ` WHERE "${within.field}" IN (${within.values.map(() => "?").join(", ")})` : "";
        return this.statement(`SELECT ${selected} FROM "${table}"${where} ORDER BY "${field}" DESC LIMIT ?`).all(...within?.values ?? [], limit);
    }

    save(table: string, data: Record<string, SQLInputValue>, keys: string[] = [], compare = Object.keys(data)) {
        const fields = Object.keys(data);
        const columns = fields.map(field => `"${field}"`).join(", ");
        const placeholders = fields.map(() => "?").join(", ");
        const assignments = fields.filter(field => !keys.includes(field)).map(field => `"${field}"=excluded."${field}"`).join(", ");
        const changes = compare.map(field => `"${table}"."${field}" IS NOT excluded."${field}"`).join(" OR ");
        const conflict = keys.length ? ` ON CONFLICT (${keys.map(field => `"${field}"`).join(", ")}) DO UPDATE SET ${assignments} WHERE ${changes}` : "";
        const statement = this.statement(`INSERT INTO "${table}" (${columns}) VALUES (${placeholders})${conflict}`);
        return statement.run(...Object.values(data));
    }

    update(table: string, data: Record<string, SQLInputValue>, filters: Record<string, SQLInputValue>) {
        const assignments = Object.keys(data).map(field => `"${field}"=?`).join(", ");
        const conditions = Object.keys(filters).map(field => `"${field}" IS ?`).join(" AND ");
        const statement = this.statement(`UPDATE "${table}" SET ${assignments} WHERE ${conditions}`);
        return statement.run(...Object.values(data), ...Object.values(filters));
    }

    delete(table: string, filters: Record<string, SQLInputValue>) {
        const conditions = Object.keys(filters).map(field => `"${field}" IS ?`).join(" AND ");
        const statement = this.statement(`DELETE FROM "${table}" WHERE ${conditions}`);
        return statement.run(...Object.values(filters));
    }

    transaction<T>(operation: () => T) {
        this.connection.exec("BEGIN IMMEDIATE");
        try {
            const result = operation();
            this.connection.exec("COMMIT");
            return result;
        } catch (error) {
            this.connection.exec("ROLLBACK");
            throw error;
        }
    }

    close() {
        this.statements.clear();
        this.connection.close();
    }

    private statement(sql: string) {
        let statement = this.statements.get(sql);
        if (!statement) {
            statement = this.connection.prepare(sql);
            this.statements.set(sql, statement);
        }
        return statement;
    }
}