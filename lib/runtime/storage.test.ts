import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteDatabase } from "./sqlite.ts";
import { FilesystemBucket } from "./filesystem-bucket.ts";
import { createRuntimeEnv } from "./node-env.ts";
import { runtimeRequest } from "./request.ts";
import { assertSameOrigin, cookie } from "../server/core.ts";

test("native proxy boundary uses configured HTTPS origin for CSRF and Secure cookies without trusting forwarded hosts", async () => {
    const request = new Request("http://localhost:3000/api/tasks?mine=true", { method: "POST", headers: { Origin: "https://app.example", "X-Forwarded-Host": "attacker.example", "Content-Type": "application/json" }, body: '{"title":"draft"}' });
    const normalized = runtimeRequest(request, { RUNTIME_KIND: "node", APP_ORIGIN: "https://app.example" });
    assert.equal(normalized.url, "https://app.example/api/tasks?mine=true");
    assertSameOrigin(normalized);
    assert.match(cookie(normalized, "session", "test", 60), /; Secure$/);
    assert.deepEqual(await normalized.json(), { title: "draft" });
    const hostile = runtimeRequest(new Request("http://localhost/api/tasks", { method: "POST", headers: { Origin: "https://attacker.example" } }), { RUNTIME_KIND: "node", APP_ORIGIN: "https://app.example" });
    assert.throws(() => assertSameOrigin(hostile));
    const worker = new Request("https://worker.example/api/me"); assert.equal(runtimeRequest(worker, { APP_ORIGIN: "https://app.example" }), worker);
});

test("native SQLite batch is atomic, preserves changes() anchors and rolls back failed effects", async () => {
    const db = new SqliteDatabase(":memory:");
    try {
        await db.exec("CREATE TABLE tasks(id TEXT PRIMARY KEY,status TEXT);CREATE TABLE events(id TEXT PRIMARY KEY,task_id TEXT REFERENCES tasks(id))");
        const results = await db.batch([db.prepare("INSERT INTO tasks VALUES (?,'open')").bind("task"), db.prepare("INSERT INTO events SELECT 'created','task' WHERE changes()>0")]);
        assert.deepEqual(results.map(result => result.meta.changes), [1, 1]);
        await assert.rejects(db.batch([db.prepare("UPDATE tasks SET status='assigned' WHERE id='task'"), db.prepare("INSERT INTO events VALUES ('created','task')")]), { name: "D1_ERROR" });
        assert.equal(await db.prepare("SELECT status FROM tasks").first("status"), "open");
        const race = await Promise.all(["a", "b"].map(state => db.batch([db.prepare("UPDATE tasks SET status=? WHERE id='task' AND status='open'").bind(state)])));
        assert.deepEqual(race.map(result => result[0].meta.changes).sort(), [0, 1]);
        assert.equal((await db.prepare("SELECT acos(1) AS d").first<{ d: number }>())?.d, 0);
        assert.deepEqual(await db.prepare("SELECT id,status FROM tasks").raw({ columnNames: true }), [["id", "status"], ["task", "a"]]);
    } finally { db.close(); }
});

test("native SQLite persists across restarts and enforces foreign keys", async () => {
    const directory = mkdtempSync(join(tmpdir(), "blizko-sqlite-"));
    try {
        const first = new SqliteDatabase(join(directory, "app.sqlite"));
        await first.exec("CREATE TABLE parent(id TEXT PRIMARY KEY);CREATE TABLE child(id TEXT REFERENCES parent(id))");
        await first.prepare("INSERT INTO parent VALUES (?)").bind("saved").run(); first.close();
        const restarted = new SqliteDatabase(join(directory, "app.sqlite"));
        try { assert.equal(await restarted.prepare("SELECT id FROM parent").first("id"), "saved"); await assert.rejects(restarted.prepare("INSERT INTO child VALUES ('missing')").run()); }
        finally { restarted.close(); }
    } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("filesystem bucket keeps bytes and MIME together, hides raw keys and supports repeated/batch deletion", async () => {
    const directory = mkdtempSync(join(tmpdir(), "blizko-objects-"));
    try {
        const bucket = new FilesystemBucket(directory), key = "../../outside/private/document";
        await bucket.put(key, new Uint8Array([1, 2, 3]), { httpMetadata: { contentType: "image/jpeg" } });
        const object = await bucket.get(key);
        assert.equal(object?.httpMetadata.contentType, "image/jpeg");
        assert.deepEqual([...new Uint8Array(await object!.arrayBuffer())], [1, 2, 3]);
        assert.equal(readdirSync(directory).length, 1);
        await bucket.put(key, new Uint8Array([4]), { httpMetadata: { contentType: "image/png" } });
        const restarted = new FilesystemBucket(directory);
        const updated = await restarted.get(key); assert.equal(updated?.size, 1); assert.equal(updated?.httpMetadata.contentType, "image/png");
        assert.deepEqual([...new Uint8Array(await new Response(updated!.body).arrayBuffer())], [4]);
        await restarted.delete([key, "missing"]); await restarted.delete(key);
        assert.equal(await restarted.get(key), null);
    } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("native environment never grants trusted Sites header mode, even when process configuration requests it", () => {
    const previous = process.env.SITES_AUTH_ENABLED;
    try { process.env.SITES_AUTH_ENABLED = "true"; const environment = createRuntimeEnv(); assert.equal(environment.SITES_AUTH_ENABLED, "false"); assert.equal(environment.RUNTIME_KIND, "node"); }
    finally { if (previous === undefined) delete process.env.SITES_AUTH_ENABLED; else process.env.SITES_AUTH_ENABLED = previous; }
});
