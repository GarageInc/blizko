import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import type { User } from "../lib/server/contracts.ts";
import { handleVisits, validateVisit, type Visit } from "../lib/server/visits.ts";

function fixture() {
    const sqlite = new DatabaseSync(":memory:");
    sqlite.exec("PRAGMA foreign_keys=ON");
    for (const file of readdirSync(new URL("../drizzle", import.meta.url)).filter(file => file.endsWith(".sql")).sort()) sqlite.exec(readFileSync(new URL(`../drizzle/${file}`, import.meta.url), "utf8"));
    function statement(sql: string, values: (string | number | null)[] = []) {
        return {
            bind(...args: (string | number | null)[]) { return statement(sql, args); },
            async first<T>() { return (sqlite.prepare(sql).get(...values) as T | undefined) ?? null; },
            async all<T>() { return { results: sqlite.prepare(sql).all(...values) as T[] }; },
            async run() { return { meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }; },
        };
    }
    const env = { DB: { prepare: statement } as unknown as D1Database } as Cloudflare.Env;
    const now = new Date().toISOString();
    function identity(id: string, professional = false): User {
        sqlite.prepare("INSERT INTO users (id,name,role,avatar_url,created_at) VALUES (?,?,?,?,?)").run(id, `Private name ${id}`, professional ? "pro" : "customer", "https://example.test/private-photo", now);
        if (professional) sqlite.prepare("INSERT INTO profiles(id,category,bio,price_from,lat,lng,area,available) VALUES (?,'plumbing','Private biography +70001234567',500,55.75,37.61,'Private area text',1)").run(id);
        return { id, name: `Private name ${id}`, role: professional ? "pro" : "customer", avatarUrl: null };
    }
    const pro = identity("pro", true), customer = identity("customer"), outsider = identity("outsider", true);
    const input = { startsAt: new Date(Date.now() + 86400_000).toISOString(), endsAt: new Date(Date.now() + 90000_000).toISOString(), capacity: 3, individualPrice: 500, sharedPrice: 250 };
    async function call(path = "visits", method = "GET", body?: unknown, user: User | null = null, origin = "http://localhost") {
        if(path==="visits" && method==="POST" && body && typeof body==="object")body={...body,clientId:(body as Record<string,unknown>).clientId??crypto.randomUUID()};
        return handleVisits(new Request(`http://localhost/api/${path}`, { method, headers: { "Content-Type": "application/json", Origin: origin }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), env, user, path.split("?")[0]);
    }
    async function create(user = pro) {
        const response = await call("visits", "POST", input, user);
        assert.equal(response?.status, 201);
        return (await response!.json() as { id: string }).id;
    }
    async function list(query = "", user: User | null = null) {
        return (await (await call(`visits${query}`, "GET", undefined, user))!.json() as { visits: Visit[] }).visits;
    }
    function task(id: string, visitId: string, status = "open", hidden = 0) {
        sqlite.prepare(`INSERT INTO tasks(id,customer_id,invited_pro_id,pro_id,visit_id,title,description,category,lat,lng,area,status,created_at,hidden)
            VALUES (?,'customer','pro',?,?,?,'Private description','plumbing',55.75,37.61,'Private task area',?,?,?)`)
            .run(id, status === "open" ? null : pro.id, visitId, `Private task ${id}`, status, now, hidden);
    }
    return { sqlite, env, pro, customer, outsider, input, call, create, list, task };
}

test("visit validation accepts zero fees but rejects invalid windows, fractions, capacity and inverted pricing", () => {
    const now = Date.parse("2026-01-01T00:00:00Z");
    const input = { startsAt: "2026-01-02T12:00:00+03:00", endsAt: "2026-01-02T14:00:00+03:00", capacity: 2, individualPrice: 0, sharedPrice: 0 };
    assert.equal(validateVisit(input, now).startsAt, "2026-01-02T09:00:00.000Z");
    assert.throws(() => validateVisit({ ...input, startsAt: "2026-02-30T12:00:00Z", endsAt: "2026-03-02T13:00:00Z" }, now));
    for (const override of [{ capacity: 2.5 }, { capacity: 7 }, { capacity: 1 }, { individualPrice: -1 }, { sharedPrice: 1 }, { startsAt: "2026-01-01T00:05:00Z" }, { startsAt: "2027-01-01T00:00:00Z" }, { endsAt: "2026-01-02T08:00:00Z" }, { endsAt: "2026-01-03T00:00:00Z" }, { startsAt: "2026-01-02T12:00:00" }]) assert.throws(() => validateVisit({ ...input, ...override }, now));
});

test("visit creation snapshots the visible professional profile and anonymous SQL projection reveals no personal text", async () => {
    const f = fixture();
    try {
        const response = await f.call("visits", "POST", { ...f.input, proId: f.outsider.id, category: "electrical", area: "attacker-supplied area", lat: 1.234567, lng: 2.345678 }, f.pro);
        assert.equal(response?.status, 201);
        const anonymous = await f.list();
        assert.equal(anonymous.length, 1);
        assert.equal(anonymous[0].proId, f.pro.id);
        assert.equal(anonymous[0].category, "plumbing");
        assert.equal(anonymous[0].anonymous, true);
        assert.equal(anonymous[0].area, ""); assert.equal(anonymous[0].proName, "");
        assert.equal(anonymous[0].lat, 55.75);
        assert.equal(anonymous[0].reservedCount, 0);
        assert.equal(anonymous[0].remainingPlaces, 3);
        assert.doesNotMatch(JSON.stringify(anonymous), /Private|photo|70001234567|attacker/);
        const authenticated = await f.list("", f.customer);
        assert.equal(authenticated[0].proName, f.pro.name);
        assert.equal(authenticated[0].area, "Private area text");
        assert.equal(authenticated[0].anonymous, false);
        assert.equal((await f.list("?category=electrical")).length, 0);
        assert.equal((await f.list(`?visitId=${anonymous[0].id}`)).length, 1);
        assert.equal((await f.list("?mine=true", f.outsider)).length, 0);
        await assert.rejects(f.list("?mine=true"), { code: "AUTH_REQUIRED" });
    } finally { f.sqlite.close(); }
});

test("visit mutations require authentication, own visible profile and same-origin; upcoming limit is atomic", async () => {
    const f = fixture();
    try {
        await assert.rejects(f.call("visits", "POST", f.input), { code: "AUTH_REQUIRED" });
        await assert.rejects(f.call("visits", "POST", f.input, f.customer), { code: "PROFILE_REQUIRED" });
        await assert.rejects(f.call("visits", "POST", f.input, f.pro, "https://foreign.test"), { code: "CROSS_ORIGIN" });
        f.sqlite.prepare("UPDATE profiles SET hidden=1 WHERE id=?").run(f.outsider.id);
        await assert.rejects(f.create(f.outsider), { code: "PROFILE_REQUIRED" });
        const attempts = await Promise.allSettled(Array.from({ length: 12 }, () => f.create()));
        assert.equal(attempts.filter(result => result.status === "fulfilled").length, 10);
        const rejected = attempts.filter(result => result.status === "rejected");
        assert.equal(rejected.length, 2);
        for (const result of rejected) if (result.status === "rejected") assert.equal(result.reason.code, "VISIT_LIMIT");
    } finally { f.sqlite.close(); }
});

test("real task statuses drive visit counters; owner cancellation leaves private tasks and prices unchanged", async () => {
    const f = fixture();
    try {
        const id = await f.create();
        f.task("pending", id); f.task("confirmed", id, "assigned"); f.task("cancelled", id, "cancelled");
        let visit = (await f.list())[0];
        assert.equal(visit.reservedCount, 2); assert.equal(visit.confirmedCount, 1); assert.equal(visit.remainingPlaces, 1);
        f.task("hidden-job", id, "completed", 1);
        visit = (await f.list())[0];
        assert.equal(visit.reservedCount, 3); assert.equal(visit.confirmedCount, 2); assert.equal(visit.remainingPlaces, 0);
        assert.doesNotMatch(JSON.stringify(visit), /Private task|Private description|customer/);
        await assert.rejects(f.call(`visits/${id}`, "PATCH", { status: "cancelled" }, f.outsider), { code: "FORBIDDEN" });
        assert.equal((await f.call(`visits/${id}`, "PATCH", { status: "cancelled" }, f.pro))?.status, 200);
        assert.deepEqual(await f.list(), []);
        visit = (await f.list("?mine=true", f.pro))[0];
        assert.equal(visit.status, "cancelled");
        assert.equal(visit.individualPrice, 500); assert.equal(visit.sharedPrice, 250);
        assert.equal(f.sqlite.prepare("SELECT status FROM tasks WHERE id='confirmed'").get()?.status, "assigned");
        assert.equal((await f.call(`visits/${id}`, "PATCH", { status: "cancelled" }, f.pro))?.status, 200);
        await assert.rejects(f.call(`visits/${id}`, "PATCH", { status: "open" }, f.pro), { code: "INVALID_INPUT" });
        await f.create(); // Cancelling a visit frees one publication slot.
    } finally { f.sqlite.close(); }
});

test("visit geography filters before cap, exact shared links omit implicit bounds, moderation hides public visits", async () => {
    const f = fixture();
    try {
        const id = await f.create();
        const row = f.sqlite.prepare("SELECT * FROM neighborhood_visits WHERE id=?").get(id)!;
        const insert = f.sqlite.prepare("INSERT INTO neighborhood_visits(id,pro_id,category,area,starts_at,ends_at,capacity,individual_price,shared_price,lat,lng,status,created_at) VALUES (?,'pro','plumbing','Far district',?,?,3,500,250,0,0,'open',?)");
        for (let index = 0; index < 110; index++) insert.run(`far-${index}`, row.starts_at, row.ends_at, row.created_at);
        const near = await f.list("?lat=55.75&lng=37.61&radiusKm=30");
        assert.equal(near.length, 1); assert.equal(near[0].id, id); assert.equal(near[0].distanceKm, 0);
        assert.equal((await f.list("?visitId=far-109")).length, 1);
        assert.equal((await f.list("?visitId=far-109&lat=55.75&lng=37.61")).length, 0);
        await assert.rejects(f.list("?lat=55"), { code: "INVALID_INPUT" });
        f.sqlite.prepare("UPDATE profiles SET hidden=1 WHERE id='pro'").run();
        assert.deepEqual(await f.list(`?visitId=${id}`), []);
        assert.equal((await f.list(`?visitId=${id}&mine=true`, f.pro)).length, 1);
    } finally { f.sqlite.close(); }
});
