import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

function databaseError(cause: unknown): Error {
    const error = new Error("SQLite operation failed", { cause });
    error.name = "D1_ERROR";
    return error;
}
/** D1 subset used by this application. Statements execute synchronously, including the whole batch. */
export class SqliteDatabase {
    readonly connection: DatabaseSync;
    constructor(filename: string) {
        if (filename !== ":memory:") mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
        this.connection = new DatabaseSync(filename);
        this.connection.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;");
    }
    prepare(sql: string) { return new SqliteStatement(this, sql); }
    async batch<T = Record<string, unknown>>(statements: SqliteStatement[]) {
        try {
            this.connection.exec("BEGIN IMMEDIATE");
            try {
                const results = statements.map(statement => {
                    if (statement.database !== this) throw new Error("Mixed database batch");
                    return statement.execute<T>();
                });
                this.connection.exec("COMMIT");
                return results;
            } catch (error) { this.connection.exec("ROLLBACK"); throw error; }
        } catch (error) { throw databaseError(error); }
    }
    async exec(sql: string) {
        const start = performance.now();
        try { this.connection.exec(sql); return { count: 1, duration: performance.now() - start }; }
        catch (error) { throw databaseError(error); }
    }
    close() { this.connection.close(); }
}
export class SqliteStatement {
    readonly database: SqliteDatabase;
    readonly sql: string;
    readonly values: SQLInputValue[];
    constructor(database: SqliteDatabase, sql: string, values: SQLInputValue[] = []) { this.database = database; this.sql = sql; this.values = values; }
    bind(...values: unknown[]) {
        const bindings = values.map(value => {
            if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "bigint" || ArrayBuffer.isView(value)) return value as SQLInputValue;
            if (value instanceof ArrayBuffer) return new Uint8Array(value);
            throw databaseError(new Error("Unsupported SQL binding"));
        });
        return new SqliteStatement(this.database, this.sql, bindings);
    }
    execute<T = Record<string, unknown>>() {
        const start = performance.now();
        try {
            const statement = this.database.connection.prepare(this.sql);
            const results = statement.columns().length ? statement.all(...this.values) as T[] : (statement.run(...this.values), [] as T[]);
            // SELECT does not disturb SQLite changes(), used by conditional event/outbox writes.
            const counters = this.database.connection.prepare("SELECT changes() AS changes,last_insert_rowid() AS lastRowId").get()!;
            return { results, success: true as const, meta: { changes: Number(counters.changes), last_row_id: Number(counters.lastRowId), duration: performance.now() - start, served_by: "node:sqlite", rows_read: results.length, rows_written: Number(counters.changes) } };
        } catch (error) { throw databaseError(error); }
    }
    async first<T = Record<string, unknown>>(column?: string): Promise<T | null> {
        try {
            const row = this.database.connection.prepare(this.sql).get(...this.values);
            if (!row) return null;
            if (column !== undefined) {
                if (!Object.hasOwn(row, column)) throw new Error("Unknown result column");
                return row[column] as T;
            }
            return row as T;
        } catch (error) { throw databaseError(error); }
    }
    async all<T = Record<string, unknown>>() { return this.execute<T>(); }
    async run<T = Record<string, unknown>>() { return this.execute<T>(); }
    async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
        try {
            const statement = this.database.connection.prepare(this.sql);
            const rows = statement.all(...this.values);
            const columns = statement.columns().map(column => column.name);
            return [...(options?.columnNames ? [columns] : []), ...rows.map(row => columns.map(column => row[column]))] as T[];
        } catch (error) { throw databaseError(error); }
    }
}
