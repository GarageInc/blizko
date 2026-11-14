import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { handleApi } from "../lib/server/api.ts";
import { createSession, handleOAuth, upsertIdentity } from "../lib/server/auth.ts";

// Execute the generated production migrations and production SQL, not a fake domain implementation.
function fixture() {
    const sqlite = new DatabaseSync(":memory:");
    sqlite.exec("PRAGMA foreign_keys=ON");
    for (const file of readdirSync(new URL("../drizzle", import.meta.url)).filter(f => f.endsWith(".sql")).sort()) sqlite.exec(readFileSync(new URL(`../drizzle/${file}`, import.meta.url), "utf8"));
    function prepared(query: string, values: (string | number | null)[] = []) {
        return {
            bind(...args: (string | number | null)[]) { return prepared(query, args); },
            async first<T>() { return (sqlite.prepare(query).get(...values) as T | undefined) ?? null; },
            async all<T>() { return { results: sqlite.prepare(query).all(...values) as T[], success: true, meta: {} }; },
            async run() { const result = sqlite.prepare(query).run(...values); return { results: [], success: true, meta: { changes: Number(result.changes) } }; },
        };
    }
    const db = { prepare: prepared, async batch(statements: ReturnType<typeof prepared>[]) { sqlite.exec("BEGIN"); try { const result = []; for (const s of statements) result.push(await s.run()); sqlite.exec("COMMIT"); return result; } catch (error) { sqlite.exec("ROLLBACK"); throw error; } } } as unknown as D1Database;
    const env: Cloudflare.Env = { DB: db };
    async function request(path: string, method = "GET", body?: unknown, cookie?: string, development = false, extraHeaders: Record<string, string> = {}) {
        return handleApi(new Request(`http://localhost/api/${path}`, { method, headers: { "Content-Type": "application/json", Origin: "http://localhost", ...(cookie ? { Cookie: cookie } : {}), ...extraHeaders }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }), env, development);
    }
    async function identity(subject: string) {
        const user = await upsertIdentity(db, "test", subject, subject, null);
        const header = await createSession(new Request("http://localhost"), db, user.id);
        return { user, cookie: header.split(";")[0] };
    }
    async function professional(subject: string) {
        const actor = await identity(subject);
        const response = await request("profile", "PATCH", { name: subject, category: "plumbing", bio: "Experienced local plumbing professional", priceFrom: 500, lat: 55.751234, lng: 37.611234, area: "Test area", available: true }, actor.cookie);
        assert.equal(response.status, 200); return actor;
    }
    async function task(cookie: string, suffix = "") {
        const response = await request("tasks", "POST", { title: `Fix leaking tap ${suffix}`, description: "The kitchen tap leaks and needs replacement", category: "plumbing", lat: 55.751234, lng: 37.611234, area: "Test area", budget: 2000 }, cookie);
        assert.equal(response.status, 201); return (await response.json() as { task: { id: string } }).task;
    }
    return { sqlite, db, env, request, identity, professional, task };
}

test("production rejects demo login and spoofed Sites headers; local demo is explicit", async () => {
    const f = fixture();
    try {
        assert.equal((await f.request("auth/demo", "POST", { role: "customer" })).status, 404);
        const spoof = await f.request("me", "GET", undefined, undefined, false, { "oai-authenticated-user-id": "attacker" });
        assert.equal((await spoof.json() as { user: unknown }).user, null);
        assert.equal((await f.request("tasks", "POST", { title: "unauthorized" })).status, 401);
        const local = await f.request("auth/demo", "POST", { role: "customer" }, undefined, true);
        assert.equal(local.status, 200); assert.match(local.headers.get("set-cookie")!, /HttpOnly/);
        const remote = await handleApi(new Request("https://example.com/api/auth/demo", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"role":"pro"}' }), f.env, true);
        assert.equal(remote.status, 404);
        const crossOrigin = await f.request("auth/demo", "POST", { role: "pro" }, undefined, true, { Origin: "https://attacker.invalid" });
        assert.equal(crossOrigin.status, 403);
    } finally { f.sqlite.close(); }
});

test("complete task lifecycle enforces ownership, review eligibility, and private messages", async () => {
    const f = fixture();
    try {
        const customer = await f.identity("customer"); const pro = await f.professional("pro"); const stranger = await f.identity("stranger");
        const task = await f.task(customer.cookie);
        assert.equal((await f.request(`tasks/${task.id}/review`, "POST", { rating: 5, comment: "Great service" }, customer.cookie)).status, 409);
        const bid = await f.request(`tasks/${task.id}/bids`, "POST", { price: 1500, message: "Can come tomorrow" }, pro.cookie);
        assert.equal(bid.status, 201); const { id: bidId } = await bid.json() as { id: string };
        assert.equal((await f.request(`tasks/${task.id}/select`, "POST", { bidId }, stranger.cookie)).status, 403);
        assert.equal((await f.request(`tasks/${task.id}/select`, "POST", { bidId }, customer.cookie)).status, 200);
        assert.equal((await f.request(`tasks/${task.id}/select`, "POST", { bidId }, customer.cookie)).status, 409);
        assert.equal((await f.request(`tasks/${task.id}/messages`, "POST", { body: "Private appointment details" }, stranger.cookie)).status, 403);
        assert.equal((await f.request(`tasks/${task.id}/messages`, "POST", { body: "Private appointment details" }, pro.cookie)).status, 201);
        const privateView = await (await f.request(`tasks/${task.id}`, "GET", undefined, stranger.cookie)).json() as { messages: unknown[]; bids: unknown[] };
        assert.deepEqual(privateView.messages, []); assert.deepEqual(privateView.bids, []);
        assert.equal((await f.request(`tasks/${task.id}/complete`, "POST", {}, customer.cookie)).status, 403);
        assert.equal((await f.request(`tasks/${task.id}/complete`, "POST", {}, pro.cookie)).status, 200);
        assert.equal((await f.request(`tasks/${task.id}/confirm`, "POST", {}, pro.cookie)).status, 403);
        assert.equal((await f.request(`tasks/${task.id}/confirm`, "POST", {}, customer.cookie)).status, 200);
        assert.equal((await f.request(`tasks/${task.id}/review`, "POST", { rating: 5, comment: "Great service" }, pro.cookie)).status, 403);
        assert.equal((await f.request(`tasks/${task.id}/review`, "POST", { rating: 5, comment: "Great service" }, customer.cookie)).status, 201);
        assert.equal((await f.request(`tasks/${task.id}/review`, "POST", { rating: 1, comment: "Duplicate review" }, customer.cookie)).status, 409);
        const detail = await (await f.request(`profiles/${pro.user.id}`)).json() as { profile: { rating: number; completedCount: number; reviewCount: number }; works: unknown[] };
        assert.equal(detail.profile.rating, 5); assert.equal(detail.profile.completedCount, 1); assert.equal(detail.profile.reviewCount, 1); assert.deepEqual(detail.works, []);
    } finally { f.sqlite.close(); }
});

test("daily quota is atomic across simultaneous requests and duplicate bids consume no extra slot", async () => {
    const f = fixture();
    try {
        const customer = await f.identity("customer"); const pro = await f.professional("pro");
        const tasks = []; for (let i = 0; i < 12; i++) tasks.push(await f.task(customer.cookie, `${i}`));
        const responses = await Promise.all(tasks.map(task => f.request(`tasks/${task.id}/bids`, "POST", { message: "Available for this job", price: 100 }, pro.cookie)));
        assert.equal(responses.filter(r => r.status === 201).length, 10);
        assert.equal(responses.filter(r => r.status === 429).length, 2);
        const duplicate = await f.request(`tasks/${tasks[0].id}/bids`, "POST", { message: "Available for this job" }, pro.cookie);
        assert.equal(duplicate.status, 200);
        const me = await (await f.request("me", "GET", undefined, pro.cookie)).json() as { bidsToday: number };
        assert.equal(me.bidsToday, 10);
        f.sqlite.prepare("UPDATE bids SET created_day='2000-01-01'").run();
        assert.equal((await f.request(`tasks/${tasks[11].id}/bids`, "POST", { message: "Available tomorrow" }, pro.cookie)).status, 201);
    } finally { f.sqlite.close(); }
});

test("approximate checkins require pro consent and public works require customer consent", async () => {
    const f = fixture();
    try {
        const customer = await f.identity("customer"); const pro = await f.professional("pro"); const task = await f.task(customer.cookie);
        const bid = await (await f.request(`tasks/${task.id}/bids`, "POST", { message: "Available tomorrow" }, pro.cookie)).json() as { id: string };
        await f.request(`tasks/${task.id}/select`, "POST", { bidId: bid.id }, customer.cookie);
        assert.equal((await f.request(`tasks/${task.id}/checkin`, "POST", { lat: 55.751234, lng: 37.611234 }, pro.cookie)).status, 400);
        const checkin = await f.request(`tasks/${task.id}/checkin`, "POST", { lat: 55.751234, lng: 37.611234, consent: true }, pro.cookie);
        assert.equal(checkin.status, 201);
        assert.deepEqual({ ...f.sqlite.prepare("SELECT lat,lng FROM checkins").get() }, { lat: 55.75, lng: 37.61 });
        const before = await (await f.request(`profiles/${pro.user.id}`)).json() as { works: unknown[] }; assert.equal(before.works.length, 0);
        await f.request(`tasks/${task.id}/complete`, "POST", {}, pro.cookie);
        await f.request(`tasks/${task.id}/confirm`, "POST", { shareApproximateLocation: true }, customer.cookie);
        const after = await (await f.request(`profiles/${pro.user.id}`)).json() as { works: { lat: number; taskTitle: string; customerConfirmed: boolean }[] };
        assert.equal(after.works.length, 1); assert.equal(after.works[0].lat, 55.75); assert.equal(after.works[0].taskTitle, "plumbing"); assert.equal(after.works[0].customerConfirmed, true);
        assert.equal((await f.request(`tasks/${task.id}/location-consent`, "PATCH", { shareApproximateLocation: false }, pro.cookie)).status, 403);
        assert.equal((await f.request(`tasks/${task.id}/location-consent`, "PATCH", { shareApproximateLocation: false }, customer.cookie)).status, 200);
        assert.equal(((await (await f.request(`profiles/${pro.user.id}`)).json()) as { works: unknown[] }).works.length, 0);
        await f.request(`tasks/${task.id}/location-consent`, "PATCH", { shareApproximateLocation: true }, customer.cookie);
        assert.equal((await f.request(`tasks/${task.id}/checkin`, "DELETE", undefined, pro.cookie)).status, 200);
        assert.equal(((await (await f.request(`profiles/${pro.user.id}`)).json()) as { works: unknown[] }).works.length, 0);
    } finally { f.sqlite.close(); }
});

test("admin allowlist controls moderation and hiding a profile does not get undone by edits", async () => {
    const f = fixture();
    try {
        const customer = await f.identity("customer"); const pro = await f.professional("pro");
        const report = await (await f.request("reports", "POST", { targetType: "profile", targetId: pro.user.id, reason: "Please investigate this profile" }, customer.cookie)).json() as { id: string };
        assert.equal((await f.request("admin/reports", "GET", undefined, customer.cookie)).status, 403);
        f.env.ADMIN_USER_IDS = customer.user.id;
        assert.equal((await f.request(`admin/reports/${report.id}`, "PATCH", { resolution: "hide" }, customer.cookie)).status, 200);
        assert.equal((await f.request(`profiles/${pro.user.id}`)).status, 404);
        await f.request("profile", "PATCH", { name: "pro", category: "plumbing", bio: "Changed profile to bypass moderation", priceFrom: 100, lat: 55, lng: 37, area: "Area", available: true }, pro.cookie);
        assert.equal((await f.request(`profiles/${pro.user.id}`)).status, 404);
    } finally { f.sqlite.close(); }
});

test("OAuth uses browser-bound one-use state, PKCE and server token exchange", async () => {
    const f = fixture(); const originalFetch = globalThis.fetch;
    try {
        f.env.APP_ORIGIN = "http://localhost"; f.env.GOOGLE_CLIENT_ID = "test-client"; f.env.GOOGLE_CLIENT_SECRET = "test-secret";
        const start = await handleOAuth(new Request("http://localhost/auth/google/start"), f.env, true);
        const location = new URL(start.headers.get("location")!); const state = location.searchParams.get("state")!;
        assert.equal(location.searchParams.get("code_challenge_method"), "S256"); assert.ok(location.searchParams.get("code_challenge"));
        const callback = `http://localhost/auth/google/callback?state=${encodeURIComponent(state)}&code=test-code`;
        const bad = await handleOAuth(new Request(callback), f.env, true); assert.match(bad.headers.get("location")!, /OAUTH_STATE_INVALID/);
        let exchanges = 0;
        globalThis.fetch = async (input, init) => {
            exchanges++;
            if (String(input).includes("/token")) {
                assert.ok(new URLSearchParams(String(init?.body)).get("code_verifier"));
                return Response.json({ access_token: "test-access-token" });
            }
            return Response.json({ sub: "google-123", name: "Google user" });
        };
        const headers = { Cookie: start.headers.get("set-cookie")!.split(";")[0] };
        const success = await handleOAuth(new Request(callback, { headers }), f.env, true);
        assert.equal(success.headers.get("location"), "/"); assert.match(success.headers.get("set-cookie")!, /blizko_session/); assert.equal(exchanges, 2);
        const replay = await handleOAuth(new Request(callback, { headers }), f.env, true); assert.match(replay.headers.get("location")!, /OAUTH_STATE_INVALID/); assert.equal(exchanges, 2);
    } finally { globalThis.fetch = originalFetch; f.sqlite.close(); }
});

test("logout rejects cross-origin/form requests and revokes the actual session", async () => {
    const f = fixture();
    try {
        const actor = await f.identity("customer");
        assert.equal((await f.request("auth/logout", "POST", {}, actor.cookie, false, { Origin: "https://attacker.invalid" })).status, 403);
        assert.equal((await f.request("auth/logout", "POST", {}, actor.cookie, false, { "Content-Type": "text/plain; application/json" })).status, 415);
        assert.ok((await (await f.request("me", "GET", undefined, actor.cookie)).json() as { user: unknown }).user);
        const logout = await f.request("auth/logout", "POST", {}, actor.cookie);
        assert.equal(logout.status, 200); assert.match(logout.headers.get("set-cookie")!, /Max-Age=0/);
        assert.equal((await (await f.request("me", "GET", undefined, actor.cookie)).json() as { user: unknown }).user, null);
    } finally { f.sqlite.close(); }
});

test("only the owning customer cancels an open task; cancelled tasks cannot accept bids", async () => {
    const f = fixture();
    try {
        const owner = await f.identity("owner"); const stranger = await f.identity("stranger"); const pro = await f.professional("pro");
        const task = await f.task(owner.cookie);
        assert.equal((await f.request(`tasks/${task.id}/cancel`, "POST", {}, stranger.cookie)).status, 403);
        const cancel = await f.request(`tasks/${task.id}/cancel`, "POST", {}, owner.cookie);
        assert.equal(cancel.status, 200); assert.equal((await cancel.json() as { task: { status: string } }).task.status, "cancelled");
        assert.equal((await f.request(`tasks/${task.id}/bids`, "POST", { message: "Can help with this task" }, pro.cookie)).status, 409);
        const active = await f.task(owner.cookie, "active");
        const bid = await (await f.request(`tasks/${active.id}/bids`, "POST", { message: "Can help with this task" }, pro.cookie)).json() as { id: string };
        await f.request(`tasks/${active.id}/select`, "POST", { bidId: bid.id }, owner.cookie);
        assert.equal((await f.request(`tasks/${active.id}/cancel`, "POST", {}, owner.cookie)).status, 409);
    } finally { f.sqlite.close(); }
});

test("simultaneous selection has one winner and other professionals cannot read competing bids", async () => {
    const f = fixture();
    try {
        const owner = await f.identity("owner"); const proA = await f.professional("pro A"); const proB = await f.professional("pro B");
        const task = await f.task(owner.cookie);
        const bidA = await (await f.request(`tasks/${task.id}/bids`, "POST", { message: "Private offer from A" }, proA.cookie)).json() as { id: string };
        const bidB = await (await f.request(`tasks/${task.id}/bids`, "POST", { message: "Private offer from B" }, proB.cookie)).json() as { id: string };
        const publicView = await (await f.request(`tasks/${task.id}`)).json() as { bids: unknown[] }; assert.deepEqual(publicView.bids, []);
        const proView = await (await f.request(`tasks/${task.id}`, "GET", undefined, proA.cookie)).json() as { bids: { id: string }[] };
        assert.deepEqual(proView.bids.map(b => b.id), [bidA.id]);
        const selected = await Promise.all([bidA, bidB].map(b => f.request(`tasks/${task.id}/select`, "POST", { bidId: b.id }, owner.cookie)));
        assert.deepEqual(selected.map(r => r.status).sort(), [200, 409]);
        const ownerView = await (await f.request(`tasks/${task.id}`, "GET", undefined, owner.cookie)).json() as { bids: unknown[] };
        assert.equal(ownerView.bids.length, 2);
    } finally { f.sqlite.close(); }
});

test("blocked professionals cannot place or be selected for new bids after editing their profile", async () => {
    const f = fixture();
    try {
        const owner = await f.identity("owner"); const pro = await f.professional("pro"); const task = await f.task(owner.cookie);
        const bid = await (await f.request(`tasks/${task.id}/bids`, "POST", { message: "Available for this task" }, pro.cookie)).json() as { id: string };
        f.sqlite.prepare("UPDATE profiles SET hidden=1 WHERE id=?").run(pro.user.id);
        assert.equal((await f.request(`tasks/${task.id}/select`, "POST", { bidId: bid.id }, owner.cookie)).status, 409);
        const next = await f.task(owner.cookie, "next");
        assert.equal((await f.request(`tasks/${next.id}/bids`, "POST", { message: "Available for this task" }, pro.cookie)).status, 403);
        // Simulate moderation landing after the preflight SELECT but before the INSERT.
        f.sqlite.prepare("UPDATE profiles SET hidden=0 WHERE id=?").run(pro.user.id);
        const originalPrepare = f.db.prepare.bind(f.db);
        f.db.prepare = ((sql: string) => {
            if (sql.startsWith("INSERT INTO bids")) f.sqlite.prepare("UPDATE profiles SET hidden=1 WHERE id=?").run(pro.user.id);
            return originalPrepare(sql);
        }) as typeof f.db.prepare;
        const response = await f.request(`tasks/${next.id}/bids`, "POST", { message: "Available for this task" }, pro.cookie);
        assert.equal(response.status, 403);
        assert.equal((f.sqlite.prepare("SELECT COUNT(*) AS count FROM bids WHERE task_id=?").get(next.id) as { count: number }).count, 0);
    } finally { f.sqlite.close(); }
});

test("long conversations return the newest 300 messages chronologically, including a newly sent message", async () => {
    const f = fixture();
    try {
        const owner = await f.identity("owner"); const pro = await f.professional("pro");
        const task = await f.task(owner.cookie);
        const bid = await (await f.request(`tasks/${task.id}/bids`, "POST", { message: "Available for this task" }, pro.cookie)).json() as { id: string };
        await f.request(`tasks/${task.id}/select`, "POST", { bidId: bid.id }, owner.cookie);
        const insert = f.sqlite.prepare("INSERT INTO messages(id,task_id,sender_id,body,created_at) VALUES(?,?,?,?,?)");
        for (let i = 0; i < 301; i++) insert.run(`old-${i}`, task.id, pro.user.id, `Message ${i}`, new Date(Date.UTC(2000, 0, 1) + i * 1000).toISOString());
        const sent = await f.request(`tasks/${task.id}/messages`, "POST", { body: "Newest message must remain visible" }, pro.cookie);
        assert.equal(sent.status, 201);
        const detail = await (await f.request(`tasks/${task.id}`, "GET", undefined, owner.cookie)).json() as { messages: { body: string; createdAt: string }[] };
        assert.equal(detail.messages.length, 300);
        assert.equal(detail.messages[0].body, "Message 2");
        assert.equal(detail.messages.at(-1)?.body, "Newest message must remain visible");
        assert.deepEqual(detail.messages.map(m => m.createdAt), detail.messages.map(m => m.createdAt).sort());
        assert.deepEqual((await (await f.request(`tasks/${task.id}`)).json() as { messages: unknown[] }).messages, []);
    } finally { f.sqlite.close(); }
});

test("dispute resolution is operator-only, atomic and cannot bypass customer confirmation", async (t) => {
    const f = fixture(); const logs: string[] = [];
    t.mock.method(console, "info", (line: string) => { logs.push(line); });
    try {
        const admin = await f.identity("operator"); const owner = await f.identity("owner"); const pro = await f.professional("pro");
        f.env.ADMIN_USER_IDS = admin.user.id;
        async function disputedTask(suffix: string) {
            const task = await f.task(owner.cookie, suffix);
            const bid = await (await f.request(`tasks/${task.id}/bids`, "POST", { message: "Available for this task" }, pro.cookie)).json() as { id: string };
            await f.request(`tasks/${task.id}/select`, "POST", { bidId: bid.id }, owner.cookie);
            assert.equal((await f.request(`tasks/${task.id}/dispute`, "POST", { reason: "Private dispute details for the operator" }, owner.cookie)).status, 200);
            return task;
        }
        const task = await disputedTask("resume");
        assert.equal((await f.request("admin/disputes", "GET", undefined, owner.cookie)).status, 403);
        assert.equal((await f.request(`admin/disputes/${task.id}`, "PATCH", { resolution: "resume" }, pro.cookie)).status, 403);
        const queue = await (await f.request("admin/disputes", "GET", undefined, admin.cookie)).json() as { disputes: { id: string; disputeReason: string }[] };
        assert.equal(queue.disputes[0].id, task.id); assert.equal(queue.disputes[0].disputeReason, "Private dispute details for the operator");
        assert.equal((await f.request(`admin/disputes/${task.id}`, "PATCH", { resolution: "complete" }, admin.cookie)).status, 400);
        const resume = await f.request(`admin/disputes/${task.id}`, "PATCH", { resolution: "resume" }, admin.cookie);
        assert.equal(resume.status, 200); assert.deepEqual(await resume.json(), { id: task.id, status: "assigned" });
        assert.equal((await f.request(`tasks/${task.id}/confirm`, "POST", {}, admin.cookie)).status, 403);
        assert.equal((await f.request(`tasks/${task.id}/review`, "POST", { rating: 5, comment: "Not completed yet" }, owner.cookie)).status, 409);
        assert.equal((await f.request(`tasks/${task.id}/complete`, "POST", {}, pro.cookie)).status, 200);
        assert.equal((await f.request(`tasks/${task.id}/confirm`, "POST", {}, owner.cookie)).status, 200);
        assert.equal((await f.request(`tasks/${task.id}/review`, "POST", { rating: 5, comment: "Resolved and completed by agreement" }, owner.cookie)).status, 201);
        const race = await disputedTask("race");
        const competing = await Promise.all(["resume", "cancel"].map(resolution => f.request(`admin/disputes/${race.id}`, "PATCH", { resolution }, admin.cookie)));
        assert.deepEqual(competing.map(r => r.status).sort(), [200, 409]);
        const cancel = await disputedTask("cancel");
        const cancelled = await f.request(`admin/disputes/${cancel.id}`, "PATCH", { resolution: "cancel" }, admin.cookie);
        assert.equal(cancelled.status, 200); assert.deepEqual(await cancelled.json(), { id: cancel.id, status: "cancelled" });
        assert.equal((await f.request(`tasks/${cancel.id}/complete`, "POST", {}, pro.cookie)).status, 409);
        assert.equal((await f.request(`admin/disputes/${cancel.id}`, "PATCH", { resolution: "resume" }, admin.cookie)).status, 409);
        assert.equal((f.sqlite.prepare("SELECT dispute_reason FROM tasks WHERE id=?").get(cancel.id) as { dispute_reason: string | null }).dispute_reason, null);
        assert.equal(logs.length, 3); assert.ok(logs.every(line => !line.includes("Private dispute details") && JSON.parse(line).operation === "resolve_dispute"));
    } finally { f.sqlite.close(); }
});
