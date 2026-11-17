import type { ChatMessage, ChatThread, ChatAttachment, ChatQuote, ChatDetail } from '../lib/client/chat-text.ts';
import type { Bid, Task, Neighborhood, Profile } from '../lib/server/contracts.ts';
import type { Visit } from '../lib/server/visits.ts';
import { fixture } from "./server-fixture.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { handleApi } from "../lib/server/api.ts";
import { createSession, handleOAuth } from "../lib/server/auth.ts";
import { taskSuggestions } from "../lib/client/discovery-text.ts";
import { createExampleCatalog } from "../lib/client/example-catalog.ts";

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
        const detail = await (await f.request(`profiles/${pro.user.id}`, "GET", undefined, pro.cookie)).json() as { profile: { rating: number; completedCount: number; reviewCount: number }; works: unknown[] };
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
        const before = await (await f.request(`profiles/${pro.user.id}`, "GET", undefined, pro.cookie)).json() as { works: unknown[] }; assert.equal(before.works.length, 0);
        await f.request(`tasks/${task.id}/complete`, "POST", {}, pro.cookie);
        await f.request(`tasks/${task.id}/confirm`, "POST", { shareApproximateLocation: true }, customer.cookie);
        const after = await (await f.request(`profiles/${pro.user.id}`, "GET", undefined, pro.cookie)).json() as { works: { lat: number; taskTitle: string; customerConfirmed: boolean }[] };
        assert.equal(after.works.length, 1); assert.equal(after.works[0].lat, 55.75); assert.equal(after.works[0].taskTitle, "plumbing"); assert.equal(after.works[0].customerConfirmed, true);
        assert.equal((await f.request(`tasks/${task.id}/location-consent`, "PATCH", { shareApproximateLocation: false }, pro.cookie)).status, 403);
        assert.equal((await f.request(`tasks/${task.id}/location-consent`, "PATCH", { shareApproximateLocation: false }, customer.cookie)).status, 200);
        assert.equal(((await (await f.request(`profiles/${pro.user.id}`, "GET", undefined, pro.cookie)).json()) as { works: unknown[] }).works.length, 0);
        await f.request(`tasks/${task.id}/location-consent`, "PATCH", { shareApproximateLocation: true }, customer.cookie);
        assert.equal((await f.request(`tasks/${task.id}/checkin`, "DELETE", undefined, pro.cookie)).status, 200);
        assert.equal(((await (await f.request(`profiles/${pro.user.id}`, "GET", undefined, pro.cookie)).json()) as { works: unknown[] }).works.length, 0);
    } finally { f.sqlite.close(); }
});

test("verified Google admin controls moderation and hiding a profile does not get undone by edits", async () => {
    const f = fixture();
    try {
        const customer = await f.identity("customer"); const pro = await f.professional("pro");
        const report = await (await f.request("reports", "POST", { targetType: "profile", targetId: pro.user.id, reason: "Please investigate this profile" }, customer.cookie)).json() as { id: string };
        assert.equal((await f.request("admin/reports", "GET", undefined, customer.cookie)).status, 403);
        const admin = await f.admin();
        assert.equal((await f.request(`admin/reports/${report.id}`, "PATCH", { resolution: "hide" }, admin.cookie)).status, 200);
        assert.equal((await f.request(`profiles/${pro.user.id}`, "GET", undefined, pro.cookie)).status, 404);
        await f.request("profile", "PATCH", { name: "pro", category: "plumbing", bio: "Changed profile to bypass moderation", priceFrom: 100, lat: 55, lng: 37, area: "Area", available: true }, pro.cookie);
        assert.equal((await f.request(`profiles/${pro.user.id}`, "GET", undefined, pro.cookie)).status, 404);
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

test("only the owning customer cancels an open or assigned task; cancelled tasks cannot accept bids", async () => {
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
        assert.equal((await f.request(`tasks/${active.id}/cancel`, "POST", {}, owner.cookie)).status, 200);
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
        const admin = await f.admin(); const owner = await f.identity("owner"); const pro = await f.professional("pro");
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

test("guest discovery exposes useful anonymous facts but no identity, contact text or search oracle", async () => {
    const f = fixture();
    try {
        const pro = await f.professional("PrivateNameZQ71"); const customer = await f.identity("PrivateCustomerZQ72");
        f.sqlite.prepare("UPDATE users SET avatar_url=? WHERE id=?").run("https://images.example.test/private-photo.png", pro.user.id);
        f.sqlite.prepare("UPDATE profiles SET bio=?,area=? WHERE id=?").run("PrivateBiographyZQ73 contact me at secret@example.test +79991234567", "PrivateAreaZQ74 apartment 12", pro.user.id);
        const task = await f.task(customer.cookie);
        f.sqlite.prepare("UPDATE tasks SET status='completed',pro_id=? WHERE id=?").run(pro.user.id, task.id);
        f.sqlite.prepare("INSERT INTO reviews(id,task_id,author_id,pro_id,rating,comment,created_at) VALUES(?,?,?,?,5,?,?)").run("privacy-review", task.id, customer.user.id, pro.user.id, "PrivateReviewZQ75", new Date().toISOString());
        f.sqlite.prepare("INSERT INTO entitlements(user_id,daily_bid_limit,promoted,expires_at) VALUES(?,10,1,'2099-01-01T00:00:00.000Z')").run(pro.user.id);
        const response = await f.request("profiles?lat=55.75&lng=37.61&radiusKm=30&category=plumbing&available=true&verified=true&sort=distance");
        assert.equal(response.status, 200);
        const body = await response.text(); const { profiles } = JSON.parse(body);
        assert.equal(profiles.length, 1); const teaser = profiles[0];
        for (const privateText of ["PrivateNameZQ71", "PrivateCustomerZQ72", "PrivateBiographyZQ73", "PrivateAreaZQ74", "secret@example.test", "+79991234567", "private-photo.png", "PrivateReviewZQ75"]) assert.equal(body.includes(privateText), false, privateText);
        assert.deepEqual([teaser.name, teaser.bio, teaser.area, teaser.userId, teaser.avatarUrl], ["", "", "", "", null]);
        assert.equal(teaser.anonymous, true); assert.equal(teaser.id, pro.user.id);
        assert.equal(teaser.rating, 5); assert.equal(teaser.reviewCount, 1); assert.equal(teaser.completedCount, 1);
        assert.equal(teaser.priceFrom, 500); assert.equal(teaser.available, true); assert.equal(teaser.promoted, true); assert.equal(teaser.lat, 55.75); assert.equal(teaser.lng, 37.61);
        assert.equal((await f.request(`profiles/${pro.user.id}`)).status, 401);
        for (const query of ["PrivateNameZQ71", "PrivateBiographyZQ73", "PrivateAreaZQ74", "secret@example.test", "+79991234567"]) {
            const result = await (await f.request(`profiles?q=${encodeURIComponent(query)}`)).json() as { profiles: unknown[] };
            assert.deepEqual(result.profiles, [], query);
        }
        for (const query of ["plumber", "сантехник", "Installateur"]) {
            const result = await (await f.request(`profiles?q=${encodeURIComponent(query)}`)).json() as { profiles: { id: string }[] };
            assert.deepEqual(result.profiles.map(p => p.id), [pro.user.id]);
        }
        assert.deepEqual((await (await f.request("profiles?category=electrical")).json() as { profiles: unknown[] }).profiles, []);
        const authenticated = await (await f.request("profiles?q=PrivateNameZQ71", "GET", undefined, customer.cookie)).json() as { profiles: { name: string; anonymous: boolean }[] };
        assert.equal(authenticated.profiles[0].name, "PrivateNameZQ71"); assert.equal(authenticated.profiles[0].anonymous, false);
        assert.equal((await f.request(`profiles/${pro.user.id}`, "GET", undefined, customer.cookie)).status, 200);
        assert.equal((await (await f.request(`tasks/${task.id}`)).json() as { review: unknown }).review, null);
        f.sqlite.prepare("UPDATE profiles SET available=0 WHERE id=?").run(pro.user.id);
        assert.deepEqual((await (await f.request("profiles?available=true")).json() as { profiles: unknown[] }).profiles, []);
    } finally { f.sqlite.close(); }
});

test("own profile read includes hidden profiles without leaking them through discovery", async () => {
    const f = fixture();
    try {
        const pro = await f.professional("Private profile owner"); const customer = await f.identity("customer without a profile");
        assert.equal((await f.request("profile")).status, 401);
        assert.deepEqual(await (await f.request("profile", "GET", undefined, customer.cookie)).json(), { profile: null });
        f.sqlite.prepare("UPDATE profiles SET hidden=1 WHERE id=?").run(pro.user.id);
        const own = await (await f.request("profile", "GET", undefined, pro.cookie)).json() as { profile: { id: string; name: string; hidden: boolean } };
        assert.equal(own.profile.id, pro.user.id); assert.equal(own.profile.name, "Private profile owner"); assert.equal(own.profile.hidden, true);
        assert.deepEqual((await (await f.request(`profiles?profileId=${pro.user.id}`)).json() as { profiles: unknown[] }).profiles, []);
        assert.equal((await f.request(`profiles/${pro.user.id}`, "GET", undefined, customer.cookie)).status, 404);
    } finally { f.sqlite.close(); }
});

test("geographic filtering and requested ranking precede the catalog limit, and exact shared IDs bypass that limit", async () => {
    const f = fixture();
    try {
        const own = await f.professional("Own profile beyond global first 200");
        const userInsert = f.sqlite.prepare("INSERT INTO users(id,name,created_at) VALUES(?,?,?)");
        const profileInsert = f.sqlite.prepare("INSERT INTO profiles(id,category,bio,price_from,lat,lng,area,available) VALUES(?,'plumbing','Fixture contact details',100,?,?, 'Fixture area',1)");
        function add(id: string, lat: number, lng: number) { userInsert.run(id, `Name ${id}`, "2000-01-01"); profileInsert.run(id, lat, lng); }
        for (let i = 0; i < 210; i++) add(`a-distant-${String(i).padStart(3, "0")}`, 52.52, 13.4);
        for (let i = 0; i < 210; i++) add(`z-near-${String(i).padStart(3, "0")}`, 55.95, 37.61);
        add("zz-closest", 55.75, 37.61);
        const global = await (await f.request("profiles")).json() as { profiles: { id: string }[] };
        assert.equal(global.profiles.length, 200); assert.equal(global.profiles.some(p => p.id === own.user.id), false);
        const nearby = await (await f.request("profiles?lat=55.75&lng=37.61&radiusKm=30&sort=distance")).json() as { profiles: { id: string; distanceKm: number }[] };
        assert.equal(nearby.profiles.length, 200); assert.equal(nearby.profiles.some(p => p.id === "zz-closest"), true);
        assert.equal(nearby.profiles.some(p => p.id.startsWith("a-distant")), false);
        assert.ok(nearby.profiles.every(p => p.distanceKm <= 30));
        assert.deepEqual(nearby.profiles.map(p => p.distanceKm), nearby.profiles.map(p => p.distanceKm).sort((a, b) => a - b));
        const exact = await (await f.request("profiles?profileId=zz-closest")).json() as { profiles: { id: string; anonymous: boolean }[] };
        assert.deepEqual(exact.profiles.map(p => p.id), ["zz-closest"]); assert.equal(exact.profiles[0].anonymous, true);
        const ownProfile = await (await f.request("profile", "GET", undefined, own.cookie)).json() as { profile: { id: string } };
        assert.equal(ownProfile.profile.id, own.user.id);
        const withBounds = await (await f.request("profiles?profileId=zz-closest&lat=52.52&lng=13.4")).json() as { profiles: unknown[] };
        assert.deepEqual(withBounds.profiles, []);
        const task = await f.task(own.cookie);
        f.sqlite.prepare("UPDATE tasks SET status='completed',pro_id='z-near-209' WHERE id=?").run(task.id);
        f.sqlite.prepare("INSERT INTO reviews(id,task_id,author_id,pro_id,rating,comment,created_at) VALUES(?,?,?,'z-near-209',5,'Rated job','2000-01-01')").run("rank-review", task.id, own.user.id);
        const ranked = await (await f.request("profiles?lat=55.75&lng=37.61&sort=rating")).json() as { profiles: { id: string }[] };
        assert.equal(ranked.profiles[0].id, "z-near-209");
    } finally { f.sqlite.close(); }
});

test("radius search handles the antimeridian, polar regions and exact circular bounds", async () => {
    const f = fixture();
    try {
        const pro = await f.professional("Geographic fixture");
        f.sqlite.prepare("UPDATE profiles SET lat=0,lng=-179.99 WHERE id=?").run(pro.user.id);
        const dateline = await (await f.request("profiles?lat=0&lng=179.99&radiusKm=5&sort=distance")).json() as { profiles: { distanceKm: number }[] };
        assert.equal(dateline.profiles.length, 1); assert.equal(dateline.profiles[0].distanceKm, 2.2);
        assert.deepEqual((await (await f.request("profiles?lat=0&lng=179.99&radiusKm=1")).json() as { profiles: unknown[] }).profiles, []);
        f.sqlite.prepare("UPDATE profiles SET lat=89.99,lng=-170 WHERE id=?").run(pro.user.id);
        assert.equal((await (await f.request("profiles?lat=89.99&lng=170&radiusKm=5")).json() as { profiles: unknown[] }).profiles.length, 1);
        f.sqlite.prepare("UPDATE profiles SET lat=0.08,lng=0.08 WHERE id=?").run(pro.user.id);
        assert.deepEqual((await (await f.request("profiles?lat=0&lng=0&radiusKm=10")).json() as { profiles: unknown[] }).profiles, []);
        assert.equal((await f.request("profiles?lat=55")).status, 400);
        assert.equal((await f.request("profiles?lat=&lng=0")).status, 400);
    } finally { f.sqlite.close(); }
});

test("direct invitations are visible only to owner and invitee across feeds, task actions and profile proof", async () => {
    const f = fixture();
    try {
        const owner = await f.identity("Invitation owner"); const invited = await f.professional("Chosen professional"); const outsider = await f.professional("Other professional");
        const created = await f.request("tasks", "POST", { title: "PrivateInvitationTitleZQ81", description: "PrivateInvitationDescriptionZQ82", category: "plumbing", lat: 55.75, lng: 37.61, area: "Private invitation area", invitedProId: invited.user.id }, owner.cookie);
        assert.equal(created.status, 201);
        const { task } = await created.json() as { task: { id: string; invitedProId: string } };
        assert.equal(task.invitedProId, invited.user.id);
        const publicTask = await f.task(owner.cookie, "public");
        for (const cookie of [undefined, outsider.cookie]) {
            const feed = await (await f.request("tasks", "GET", undefined, cookie)).json() as { tasks: { id: string }[] };
            assert.equal(feed.tasks.some(t => t.id === task.id), false); assert.equal(feed.tasks.some(t => t.id === publicTask.id), true);
            const direct = await f.request(`tasks/${task.id}`, "GET", undefined, cookie);
            assert.equal(direct.status, 404); const body = await direct.text();
            for (const secret of ["PrivateInvitationTitleZQ81", "PrivateInvitationDescriptionZQ82", owner.user.id, invited.user.id]) assert.equal(body.includes(secret), false);
        }
        for (const cookie of [owner.cookie, invited.cookie]) {
            assert.equal((await f.request(`tasks/${task.id}`, "GET", undefined, cookie)).status, 200);
            const mine = await (await f.request("tasks?mine=true", "GET", undefined, cookie)).json() as { tasks: { id: string }[] };
            assert.equal(mine.tasks.some(t => t.id === task.id), true);
        }
        const invitedFeed = await (await f.request("tasks", "GET", undefined, invited.cookie)).json() as { tasks: { id: string }[] };
        assert.equal(invitedFeed.tasks.some(t => t.id === task.id), true);
        for (const action of ["bids", "select", "complete", "confirm", "dispute", "cancel", "review", "messages", "checkin"]) {
            assert.equal((await f.request(`tasks/${task.id}/${action}`, "POST", { message: "Unauthorized offer" }, outsider.cookie)).status, 404, action);
        }
        assert.equal((await f.request(`tasks/${task.id}/checkin`, "DELETE", undefined, outsider.cookie)).status, 404);
        assert.equal((await f.request(`tasks/${task.id}/location-consent`, "PATCH", { shareApproximateLocation: false }, outsider.cookie)).status, 404);
        assert.equal((await f.request("reports", "POST", { targetType: "task", targetId: task.id, reason: "Attempt to probe private invitation" }, outsider.cookie)).status, 404);
        const rejectedFeed = await (await f.request("tasks?mine=true", "GET", undefined, outsider.cookie)).json() as { tasks: { id: string }[] };
        assert.equal(rejectedFeed.tasks.some(t => t.id === task.id), false);
        const bid = await (await f.request(`tasks/${task.id}/bids`, "POST", { message: "I accept the invitation", price: 500 }, invited.cookie)).json() as { id: string };
        // Even an unexpected historical bid must not allow another professional to receive a private invitation.
        f.sqlite.prepare("INSERT INTO bids(id,task_id,pro_id,message,created_at,created_day) VALUES('foreign-historical-bid',?,?,'Unexpected foreign bid','2000-01-01','2000-01-01')").run(task.id, outsider.user.id);
        assert.equal((await f.request(`tasks/${task.id}/select`, "POST", { bidId: "foreign-historical-bid" }, owner.cookie)).status, 409);
        assert.equal((await f.request(`tasks/${task.id}`, "GET", undefined, outsider.cookie)).status, 404);
        assert.equal((await f.request(`tasks/${task.id}/select`, "POST", { bidId: bid.id }, owner.cookie)).status, 200);
        await f.request(`tasks/${task.id}/checkin`, "POST", { lat: 55.75, lng: 37.61, consent: true }, invited.cookie);
        await f.request(`tasks/${task.id}/complete`, "POST", {}, invited.cookie);
        await f.request(`tasks/${task.id}/confirm`, "POST", { shareApproximateLocation: true }, owner.cookie);
        const review = await (await f.request(`tasks/${task.id}/review`, "POST", { rating: 5, comment: "PrivateInvitationReviewZQ83" }, owner.cookie)).json() as { id: string };
        const unrelatedProfile = await (await f.request(`profiles/${invited.user.id}`, "GET", undefined, outsider.cookie)).json() as { reviews: unknown[]; works: unknown[]; profile: { completedCount: number } };
        assert.deepEqual(unrelatedProfile.reviews, []); assert.deepEqual(unrelatedProfile.works, []); assert.equal(unrelatedProfile.profile.completedCount, 1);
        const participantProfile = await (await f.request(`profiles/${invited.user.id}`, "GET", undefined, owner.cookie)).json() as { reviews: unknown[]; works: unknown[] };
        assert.equal(participantProfile.reviews.length, 1); assert.equal(participantProfile.works.length, 1);
        assert.equal((await f.request("reports", "POST", { targetType: "review", targetId: review.id, reason: "Attempt to probe private review" }, outsider.cookie)).status, 404);
    } finally { f.sqlite.close(); }
});

test("invitation targets must be another visible professional, including moderation during creation", async () => {
    const f = fixture();
    try {
        const owner = await f.professional("Owner who is also a professional"); const invited = await f.professional("Invite target");
        const input = { title: "Invitation validation job", description: "Validate an invitation target before creating a task", category: "plumbing", lat: 55.75, lng: 37.61, area: "Test area" };
        assert.equal((await f.request("tasks", "POST", { ...input, invitedProId: owner.user.id }, owner.cookie)).status, 400);
        assert.equal((await f.request("tasks", "POST", { ...input, invitedProId: "unknown-profile" }, owner.cookie)).status, 409);
        f.sqlite.prepare("UPDATE profiles SET hidden=1 WHERE id=?").run(invited.user.id);
        assert.equal((await f.request("tasks", "POST", { ...input, invitedProId: invited.user.id }, owner.cookie)).status, 409);
        f.sqlite.prepare("UPDATE profiles SET hidden=0 WHERE id=?").run(invited.user.id);
        const originalPrepare = f.db.prepare.bind(f.db);
        f.db.prepare = ((sql: string) => {
            if (sql.startsWith("INSERT INTO tasks")) f.sqlite.prepare("UPDATE profiles SET hidden=1 WHERE id=?").run(invited.user.id);
            return originalPrepare(sql);
        }) as typeof f.db.prepare;
        assert.equal((await f.request("tasks", "POST", { ...input, invitedProId: invited.user.id }, owner.cookie)).status, 409);
        assert.equal((f.sqlite.prepare("SELECT COUNT(*) AS count FROM tasks").get() as { count: number }).count, 0);
    } finally { f.sqlite.close(); }
});

test("a task becoming an invitation between the visibility read and bid insert cannot admit an outsider", async () => {
    const f = fixture();
    try {
        const owner = await f.identity("owner"); const pro = await f.professional("Initially eligible pro"); const invited = await f.professional("Actual invitee");
        const task = await f.task(owner.cookie);
        const originalPrepare = f.db.prepare.bind(f.db);
        f.db.prepare = ((sql: string) => {
            if (sql.startsWith("INSERT INTO bids")) f.sqlite.prepare("UPDATE tasks SET invited_pro_id=? WHERE id=?").run(invited.user.id, task.id);
            return originalPrepare(sql);
        }) as typeof f.db.prepare;
        const response = await f.request(`tasks/${task.id}/bids`, "POST", { message: "Attempted stale public-task bid" }, pro.cookie);
        assert.equal(response.status, 404);
        assert.equal((f.sqlite.prepare("SELECT COUNT(*) AS count FROM bids WHERE task_id=?").get(task.id) as { count: number }).count, 0);
    } finally { f.sqlite.close(); }
});

test("professional neighborhood counts real peers and visible open demand without catalog limits", async () => {
    const f = fixture();
    try {
        assert.equal((await f.request("profile/neighborhood")).status, 401);
        const customer = await f.identity("Neighborhood customer");
        assert.deepEqual(await (await f.request("profile/neighborhood", "GET", undefined, customer.cookie)).json(), { neighborhood: null });
        const own = await f.professional("Neighborhood owner");
        const insertUser = f.sqlite.prepare("INSERT INTO users(id,name,created_at) VALUES(?,?,?)");
        const insertProfile = f.sqlite.prepare("INSERT INTO profiles(id,category,bio,price_from,lat,lng,area,available,hidden) VALUES(?,?,'Fixture profile',100,?,?, 'Fixture area',0,?)");
        function add(id: string, category = "plumbing", lat = 55.75, lng = 37.61, hidden = 0) {
            insertUser.run(id, id, "2000-01-01");
            insertProfile.run(id, category, lat, lng, hidden);
        }
        for (let i = 0; i < 205; i++) add(`peer-${i}`);
        add("different-trade", "electrical");
        add("hidden-peer", "plumbing", 55.75, 37.61, 1);
        add("far-peer", "plumbing", 52.52, 13.4);
        add("box-corner", "plumbing", 55.99, 38.04);
        await f.task(customer.cookie, "public");
        await f.task(own.cookie, "own request");
        const hidden = await f.task(customer.cookie, "hidden");
        const closed = await f.task(customer.cookie, "closed");
        const far = await f.task(customer.cookie, "far");
        const otherInvitation = await f.task(customer.cookie, "other invitation");
        const myInvitation = await f.task(customer.cookie, "my invitation");
        const otherTrade = await f.task(customer.cookie, "other trade");
        f.sqlite.prepare("UPDATE tasks SET hidden=1 WHERE id=?").run(hidden.id);
        f.sqlite.prepare("UPDATE tasks SET status='cancelled' WHERE id=?").run(closed.id);
        f.sqlite.prepare("UPDATE tasks SET lat=52.52,lng=13.4 WHERE id=?").run(far.id);
        f.sqlite.prepare("UPDATE tasks SET invited_pro_id='peer-0' WHERE id=?").run(otherInvitation.id);
        f.sqlite.prepare("UPDATE tasks SET invited_pro_id=? WHERE id=?").run(own.user.id, myInvitation.id);
        f.sqlite.prepare("UPDATE tasks SET category='electrical' WHERE id=?").run(otherTrade.id);
        const response = await f.request("profile/neighborhood?lat=52.52&lng=13.4&category=electrical", "GET", undefined, own.cookie);
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { neighborhood: { nearbyPros: 205, openTasks: 2, radiusKm: 30, category: "plumbing" } });
        assert.equal((await f.request("tasks?nearby=true")).status, 401);
        const feed = await (await f.request("tasks?nearby=true&category=plumbing", "GET", undefined, own.cookie)).json() as { tasks: { id: string }[] };
        assert.equal(feed.tasks.length, 2);
        assert.equal(feed.tasks.some((t) => t.id === far.id || t.id === hidden.id || t.id === otherInvitation.id), false);
        // The count follows the owner's saved work area, never a caller-supplied location.
        f.sqlite.prepare("UPDATE profiles SET lat=52.52,lng=13.4 WHERE id=?").run(own.user.id);
        const moved = await (await f.request("profile/neighborhood", "GET", undefined, own.cookie)).json() as { neighborhood: { nearbyPros: number; openTasks: number } };
        assert.equal(moved.neighborhood.nearbyPros, 1);
        assert.equal(moved.neighborhood.openTasks, 1);
    } finally { f.sqlite.close(); }
});

test("every suggested task finds its real service category in guest search in all languages", async () => {
    const f = fixture();
    try {
        for (const category of ["plumbing", "electrical", "handyman"]) {
            const pro = await f.professional(`Suggestion ${category}`);
            f.sqlite.prepare("UPDATE profiles SET category=? WHERE id=?").run(category, pro.user.id);
        }
        for (const suggestions of Object.values(taskSuggestions)) {
            for (const suggestion of suggestions) {
                const result = await (await f.request(`profiles?q=${encodeURIComponent(suggestion.title)}`)).json() as { profiles: { category: string; anonymous: boolean; name: string }[] };
                assert.equal(result.profiles.length, 1, suggestion.title);
                assert.equal(result.profiles[0].category, suggestion.category);
                assert.equal(result.profiles[0].anonymous, true);
                assert.equal(result.profiles[0].name, "");
            }
        }
    } finally { f.sqlite.close(); }
});

test("client examples never become real profiles, invitations or neighborhood counts", async () => {
    const f = fixture();
    try {
        const pro = await f.professional("Real professional");
        const customer = await f.identity("Real customer");
        const examples = createExampleCatalog([55.75, 37.61], "ru", 123);
        const catalog = await (await f.request("profiles")).json() as { profiles: { id: string }[] };
        assert.deepEqual(catalog.profiles.map((p) => p.id), [pro.user.id]);
        assert.equal((await f.request(`profiles/${examples[0].profile.id}`, "GET", undefined, customer.cookie)).status, 404);
        const invitation = await f.request("tasks", "POST", { title: "Real request for help", description: "Replace a kitchen tap with a new one", category: "plumbing", lat: 55.75, lng: 37.61, area: "Test area", invitedProId: examples[0].profile.id }, customer.cookie);
        assert.equal(invitation.status, 409);
        assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS count FROM tasks").get()!.count, 0);
        const stats = await (await f.request("profile/neighborhood", "GET", undefined, pro.cookie)).json() as { neighborhood: { nearbyPros: number; openTasks: number } };
        assert.equal(stats.neighborhood.nearbyPros, 0);
        assert.equal(stats.neighborhood.openTasks, 0);
    } finally { f.sqlite.close(); }
});

test("admin directory rejects legacy ID grants and all non-Google or unverified sessions", async () => {
    const f = fixture();
    try {
        const visitor = await f.identity("Not an administrator");
        f.env.ADMIN_USER_IDS = visitor.user.id;
        assert.equal((await f.request("admin/users")).status, 401);
        assert.equal((await f.request("admin/users", "GET", undefined, visitor.cookie)).status, 403);
        assert.equal((await (await f.request("me", "GET", undefined, visitor.cookie)).json() as { isAdmin: boolean }).isAdmin, false);
    } finally { f.sqlite.close(); }
});

test("only a Google callback with the allowlisted verified email grants admin access", async () => {
    const f = fixture(); const originalFetch = globalThis.fetch;
    try {
        f.env.APP_ORIGIN = "http://localhost";
        f.env.GOOGLE_CLIENT_ID = "test-client"; f.env.GOOGLE_CLIENT_SECRET = "test-secret";
        f.env.ADMIN_GOOGLE_EMAIL = "owner@example.test";
        async function login(profile: Record<string, unknown>) {
            const start = await handleOAuth(new Request("http://localhost/auth/google/start?returnTo=%2Fadmin"), f.env, true);
            const location = new URL(start.headers.get("location")!);
            assert.ok(location.searchParams.get("scope")!.split(" ").includes("email"));
            assert.equal(location.searchParams.get("prompt"), "select_account");
            globalThis.fetch = async (input) => String(input).includes("/token") ? Response.json({ access_token: "test-access-token" }) : Response.json(profile);
            const callback = await handleOAuth(new Request(`http://localhost/auth/google/callback?state=${encodeURIComponent(location.searchParams.get("state")!)}&code=test-code`, { headers: { Cookie: start.headers.get("set-cookie")!.split(";")[0] } }), f.env, true);
            assert.equal(callback.headers.get("location"), "/admin");
            return callback.headers.getSetCookie().find(value => value.startsWith("blizko_session="))!.split(";")[0];
        }
        const ownerCookie = await login({ sub: "owner-google", name: "Owner", email: "OWNER@example.test", email_verified: true });
        assert.equal((await (await f.request("me", "GET", undefined, ownerCookie)).json() as { isAdmin: boolean }).isAdmin, true);
        assert.equal((await f.request("admin/users", "GET", undefined, ownerCookie)).status, 200);
        for (const [index, claims] of [{ email: "other@example.test", email_verified: true }, { email: "owner@example.test", email_verified: false }, { email: "owner@example.test", email_verified: "true" }, { email: "owner@example.test" }].entries()) {
            const cookie = await login({ sub: `not-owner-${index}`, name: "Other", ...claims });
            assert.equal((await f.request("admin/users", "GET", undefined, cookie)).status, 403);
        }
        const owner = (await (await f.request("me", "GET", undefined, ownerCookie)).json() as { user: { id: string } }).user;
        const plain = await createSession(new Request("http://localhost"), f.db, owner.id);
        f.env.ADMIN_USER_IDS = owner.id;
        assert.equal((await f.request("admin/users", "GET", undefined, plain.split(";")[0])).status, 403);
        const wrongProvider = await createSession(new Request("http://localhost"), f.db, owner.id, { provider: "vk", verifiedEmail: f.env.ADMIN_GOOGLE_EMAIL });
        assert.equal((await f.request("admin/users", "GET", undefined, wrongProvider.split(";")[0])).status, 403);
        await login({ sub: "owner-google", name: "Owner", email: "owner@example.test", email_verified: false });
        assert.equal((await f.request("admin/users", "GET", undefined, ownerCookie)).status, 403);
        f.env.APP_ORIGIN = "https://example.test";
        f.env.SITES_AUTH_ENABLED = "true";
        assert.equal((await f.request("admin/users", "GET", undefined, undefined, false, { "oai-authenticated-user-id": "fake-owner", "oai-authenticated-user-email": "owner@example.test" })).status, 403);
        assert.equal((await f.request("auth/logout", "POST", {}, ownerCookie)).status, 200);
        assert.equal((await f.request("admin/users", "GET", undefined, ownerCookie)).status, 401);
    } finally { globalThis.fetch = originalFetch; f.sqlite.close(); }
});

test("admin directory paginates real accounts, escapes search, includes hidden professional details and never exposes auth secrets", async () => {
    const f = fixture();
    try {
        const admin = await f.admin();
        const pro = await f.professional("Hidden professional");
        f.sqlite.prepare("UPDATE profiles SET hidden=1 WHERE id=?").run(pro.user.id);
        const insert = f.sqlite.prepare("INSERT INTO users(id,name,created_at) VALUES(?,?,?)");
        for (let i = 0; i < 35; i++) insert.run(`directory-${i}`, i === 0 ? "Literal_%name" : `Person ${i}`, "2000-01-01");
        const first = await (await f.request("admin/users", "GET", undefined, admin.cookie)).json() as { users: { id: string; googleEmail: string | null }[]; total: number; pageSize: number };
        assert.equal(first.total, 37); assert.equal(first.users.length, 30); assert.equal(first.pageSize, 30);
        const second = await (await f.request("admin/users?page=2", "GET", undefined, admin.cookie)).json() as { users: { id: string }[] };
        assert.equal(new Set([...first.users, ...second.users].map(u => u.id)).size, 37);
        assert.equal(JSON.stringify(first).includes("owner-google-subject"), false);
        assert.equal(JSON.stringify(first).includes("token_hash"), false);
        const match = await (await f.request("admin/users?q=%25", "GET", undefined, admin.cookie)).json() as { users: { name: string }[] };
        assert.deepEqual(match.users.map(u => u.name), ["Literal_%name"]);
        const professionals = await (await f.request("admin/users?role=pro", "GET", undefined, admin.cookie)).json() as { users: { id: string; profileHidden: boolean }[] };
        assert.deepEqual(professionals.users.map(u => [u.id, u.profileHidden]), [[pro.user.id, true]]);
        const detail = await (await f.request(`admin/users/${pro.user.id}`, "GET", undefined, admin.cookie)).json() as { user: { name: string }; profile: { hidden: boolean; bio: string } };
        assert.equal(detail.user.name, "Hidden professional"); assert.equal(detail.profile.hidden, true); assert.ok(detail.profile.bio);
        assert.equal((await f.request(`admin/users/${pro.user.id}`, "GET", undefined, pro.cookie)).status, 403);
        for (const query of ["page=0", "page=1.5", "role=administrator"]) assert.equal((await f.request(`admin/users?${query}`, "GET", undefined, admin.cookie)).status, 400);
        assert.equal((await f.request("admin/users/example-123-1000", "GET", undefined, admin.cookie)).status, 404);
        f.env.ADMIN_GOOGLE_EMAIL = "changed@example.test";
        assert.equal((await f.request("admin/users", "GET", undefined, admin.cookie)).status, 403);
    } finally { f.sqlite.close(); }
});

test("private bidder chats isolate competitors, preserve legacy privacy, and make retries/read cursors safe", async()=>{
    const f=fixture();try{
        const customer=await f.identity('chat-customer'), a=await f.professional('chat-a'),b=await f.professional('chat-b'),outsider=await f.identity('chat-outsider');
        const task=await f.task(customer.cookie,'chat');
        for(const pro of [a,b])assert.equal((await f.request(`tasks/${task.id}/bids`,'POST',{message:'I can repair the leaking tap',price:1200},pro.cookie)).status,201);
        const route=`chats/${task.id}/${a.user.id}`;
        assert.equal((await f.request(route)).status,401);assert.equal((await f.request(route,'GET',undefined,b.cookie)).status,404);assert.equal((await f.request(route,'GET',undefined,outsider.cookie)).status,404);
        const input={body:'Private price and address',attachmentIds:[],clientId:'safe-retry-message-1'};
        const first=await f.request(`${route}/messages`,'POST',input,a.cookie);assert.equal(first.status,201);const sent=(await first.json() as { message: ChatMessage }).message;
        const again=await f.request(`${route}/messages`,'POST',input,a.cookie);assert.equal(again.status,200);assert.equal((await again.json() as { message: ChatMessage }).message.id,sent.id);
        assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM messages').get()!.n,1);
        const inbox=await f.request('chats','GET',undefined,customer.cookie);const threads=(await inbox.json() as { threads: ChatThread[] }).threads;assert.equal(threads.find((t)=>t.proId===a.user.id)?.unread,1);assert.equal(threads.find((t)=>t.proId===b.user.id)?.unread,0);
        assert.equal((await f.request(`${route}/read`,'POST',{messageId:sent.id},customer.cookie)).status,200);
        assert.equal((await f.request(`${route}/read`,'POST',{messageId:'another-thread-id'},customer.cookie)).status,400);
        assert.equal((await f.request(`${route}/messages`,'POST',{body:'',attachmentIds:[],clientId:'empty-message-test'},a.cookie)).status,400);
        const bids=(await (await f.request(`tasks/${task.id}`,'GET',undefined,customer.cookie)).json() as { bids: Bid[] }).bids;
        await f.request(`tasks/${task.id}/select`,'POST',{bidId:bids.find((x)=>x.proId===b.user.id)?.id},customer.cookie);
        const legacy=await f.request(`tasks/${task.id}`,'GET',undefined,b.cookie);assert.deepEqual((await legacy.json() as { messages: ChatMessage[] }).messages,[]);
        assert.equal((await f.request(`${route}/messages`,'POST',{...input,clientId:'closed-competitor-message'},a.cookie)).status,409);
        const history=await f.request(route,'GET',undefined,a.cookie);assert.equal((await history.json() as { canWrite: boolean }).canWrite,false);
    }finally{f.sqlite.close();}
});

test("chat uploads stay private, enforce file signatures, and cannot be claimed across threads",async()=>{
    const f=fixture();try{
        const objects=new Map<string,Uint8Array>();f.env.BUCKET={async put(k:string,v:Uint8Array){objects.set(k,v);},async get(k:string){const bytes=objects.get(k);return bytes?{body:bytes}:null;},async delete(k:string){objects.delete(k);}} as unknown as R2Bucket;
        const c=await f.identity('file-customer'),a=await f.professional('file-pro'),b=await f.professional('file-other');const task=await f.task(c.cookie,'file');
        for(const pro of [a,b])await f.request(`tasks/${task.id}/bids`,'POST',{message:'Ready to help with the task'},pro.cookie);
        const route=`chats/${task.id}/${a.user.id}`;
        async function upload(bytes:Uint8Array,mime='image/png') {return handleApi(new Request(`http://localhost/api/${route}/attachments`,{method:'POST',headers:{Origin:'http://localhost',Cookie:a.cookie,'Content-Type':mime,'X-File-Name':encodeURIComponent('Чек.png')},body:bytes.slice().buffer}),f.env,false);}
        assert.equal((await upload(new TextEncoder().encode('<svg/>'))).status,415);
        assert.equal((await upload(new Uint8Array(8*1024*1024+1))).status,413);
        const uploaded=await upload(new Uint8Array([137,80,78,71,13,10,26,10,1,2,3]));assert.equal(uploaded.status,201);const file=(await uploaded.json() as { attachment: ChatAttachment }).attachment;
        assert.equal((await f.request(`attachments/${file.id}`,'GET',undefined,c.cookie)).status,404);
        assert.equal((await f.request(`attachments/${file.id}`,'GET',undefined,b.cookie)).status,404);
        assert.equal((await f.request(`chats/${task.id}/${b.user.id}/messages`,'POST',{body:'stolen',attachmentIds:[file.id],clientId:'stolen-file-message'},b.cookie)).status,409);
        const sent=await f.request(`${route}/messages`,'POST',{body:'Receipt',attachmentIds:[file.id],clientId:'receipt-message-1'},a.cookie);assert.equal(sent.status,201);assert.equal((await sent.json() as { message: ChatMessage }).message.attachments[0].id,file.id);
        const download=await f.request(`attachments/${file.id}`,'GET',undefined,c.cookie);assert.equal(download.status,200);assert.equal(download.headers.get('Cache-Control'),'private, no-store');assert.equal(download.headers.get('X-Content-Type-Options'),'nosniff');
        assert.equal((await f.request(`${route}/messages`,'POST',{body:'reuse',attachmentIds:[file.id],clientId:'receipt-message-2'},a.cookie)).status,409);
    }finally{f.sqlite.close();}
});

test("quotes are separate immutable proposals; only customer accepts actual bidder and agrees revisions",async()=>{
    const f=fixture();try{
        const c=await f.identity('quote-customer'),a=await f.professional('quote-pro'),b=await f.professional('quote-other');const task=await f.task(c.cookie,'quote');
        await f.request(`tasks/${task.id}/bids`,'POST',{message:'I can help with the task'},a.cookie);const route=`chats/${task.id}/${a.user.id}`;
        const input={labor:1200,materials:300,travel:200,scope:'Replace kitchen tap and test for leaks',appointmentAt:new Date(Date.now()+86400_000).toISOString()};
        assert.equal((await f.request(`${route}/quotes`,'POST',input,c.cookie)).status,403);
        const proposal=await f.request(`${route}/quotes`,'POST',input,a.cookie);assert.equal(proposal.status,201);const quote=(await proposal.json() as { quote: ChatQuote }).quote;
        assert.equal((await f.request(`${route}/quotes/${quote.id}/accept`,'POST',{},b.cookie)).status,404);
        assert.equal((await f.request(`${route}/quotes/${quote.id}/accept`,'POST',{},a.cookie)).status,403);
        assert.equal((await f.request(`${route}/quotes/${quote.id}/accept`,'POST',{},c.cookie)).status,200);
        const revision=await f.request(`${route}/quotes`,'POST',{...input,labor:1500},a.cookie);assert.equal(revision.status,201);
        const current=(await (await f.request(route,'GET',undefined,c.cookie)).json() as ChatDetail);assert.equal(current.acceptedQuoteId,quote.id);assert.equal(current.task.proId,a.user.id);
        assert.equal(current.quotes.find((q)=>q.id===quote.id)?.labor,1200);
        assert.equal((await f.request(`${route}/quotes/${(await revision.json() as { quote: ChatQuote }).quote.id}/accept`,'POST',{},c.cookie)).status,200);
    }finally{f.sqlite.close();}
});

test("shared visits reserve real private seats atomically and enforce the published quote window",async()=>{
    const f=fixture();try{
        const pro=await f.professional('visit-pro'), a=await f.identity('visit-a'),b=await f.identity('visit-b'),c=await f.identity('visit-c');
        const start=new Date(Date.now()+86400_000),end=new Date(+start+7200_000);
        const published=await f.request('visits','POST',{startsAt:start.toISOString(),endsAt:end.toISOString(),capacity:2,individualPrice:1000,sharedPrice:500},pro.cookie);assert.equal(published.status,201);const visitId=(await published.json() as { id: string }).id;
        const draft={title:'Replace a leaking tap',description:'Replace kitchen tap and test the installation',category:'plumbing',lat:55.75,lng:37.61,area:'Private area',visitId,invitedProId:pro.user.id};
        const first=await f.request('tasks','POST',draft,a.cookie);assert.equal(first.status,201);const task=(await first.json() as { task: Task }).task;
        assert.equal(task.visitId,visitId);assert.equal((await f.request(`tasks/${task.id}`,'GET',undefined,b.cookie)).status,404);
        assert.equal((await f.request('tasks','POST',draft,a.cookie)).status,409);
        assert.equal((await f.request('tasks','POST',{...draft,category:'electrical'},b.cookie)).status,409);
        assert.equal((await f.request('tasks','POST',{...draft,lat:50},b.cookie)).status,409);
        assert.equal((await f.request('tasks','POST',draft,b.cookie)).status,201);
        assert.equal((await f.request('tasks','POST',draft,c.cookie)).status,409);
        const reserved=(await (await f.request(`visits?visitId=${visitId}`)).json() as { visits: Visit[] }).visits[0];assert.equal(reserved.remainingPlaces,0);assert.equal(reserved.confirmedCount,0);
        await f.request(`tasks/${task.id}/bids`,'POST',{message:'I can install this on the shared visit'},pro.cookie);
        const route=`chats/${task.id}/${pro.user.id}`;const quote={labor:1200,materials:0,travel:500,scope:'Install customer supplied tap',appointmentAt:start.toISOString()};
        assert.equal((await f.request(`${route}/quotes`,'POST',{...quote,travel:1001},pro.cookie)).status,400);
        assert.equal((await f.request(`${route}/quotes`,'POST',{...quote,appointmentAt:new Date(+end+1).toISOString()},pro.cookie)).status,400);
        const proposal=await f.request(`${route}/quotes`,'POST',quote,pro.cookie);assert.equal(proposal.status,201);const offer=(await proposal.json() as { quote: ChatQuote }).quote;assert.equal(offer.soloTravelFee,1000);
        assert.equal((await f.request(`${route}/quotes/${offer.id}/accept`,'POST',{},a.cookie)).status,200);
        const assigned=(await (await f.request(`visits?visitId=${visitId}`)).json() as { visits: Visit[] }).visits[0];assert.equal(assigned.confirmedCount,1);
        await f.request(`visits/${visitId}`,'PATCH',{status:'cancelled'},pro.cookie);
        const agreed=(await (await f.request(route,'GET',undefined,a.cookie)).json() as ChatDetail);assert.equal(agreed.acceptedQuoteId,offer.id);assert.equal(agreed.quotes[0].travel,500);
    }finally{f.sqlite.close();}
});

test("task and visit creation recover lost responses without duplicates or changed-payload reuse", async()=>{
 const f=fixture();try{
  const c=await f.identity('retry-customer'),p=await f.professional('retry-pro');
  const body={clientId:'task-operation-123',title:'Fix a leaking tap',description:'Repair the kitchen tap and test',category:'plumbing',lat:55.75,lng:37.61,area:'District',invitedProId:p.user.id,preferredTime:'Tomorrow afternoon'};
  const responses=await Promise.all([f.request('tasks','POST',body,c.cookie),f.request('tasks','POST',body,c.cookie)]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,201]);
  const tasks=await Promise.all(responses.map(r=>r.json())) as { task: Task }[];assert.equal(tasks[0].task.id,tasks[1].task.id);assert.equal(tasks[0].task.preferredTime,'Tomorrow afternoon');
  assert.equal((await f.request('tasks','POST',{...body,title:'Different private task'},c.cookie)).status,409);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM notification_outbox WHERE kind='invitation'").get()!.n,1);
  const visit={clientId:'visit-operation-123',startsAt:new Date(Date.now()+86400_000).toISOString(),endsAt:new Date(Date.now()+90000_000).toISOString(),capacity:2,individualPrice:500,sharedPrice:250};
  const a=await f.request('visits','POST',visit,p.cookie),b=await f.request('visits','POST',visit,p.cookie);assert.equal(a.status,201);assert.equal(b.status,200);assert.equal((await a.json() as { id: string }).id,(await b.json() as { id: string }).id);
  assert.equal((await f.request('visits','POST',{...visit,sharedPrice:200},p.cookie)).status,409);
  const strict=await handleApi(new Request('http://localhost/api/tasks',{method:'POST',headers:{'Content-Type':'application/json',Cookie:c.cookie},body:JSON.stringify({...body,clientId:undefined})}),f.env);assert.equal(strict.status,400);
 }finally{f.sqlite.close();}
});

test("quote acceptances use compare-and-swap, preserve history on delayed retries and drive unread events",async()=>{
 const f=fixture();try{
  const c=await f.identity('cas-customer'),p=await f.professional('cas-pro');const task=await f.task(c.cookie);
  await f.request(`tasks/${task.id}/bids`,'POST',{message:'Available for the repair'},p.cookie);const route=`chats/${task.id}/${p.user.id}`;
  const input={clientId:'quote-cas-create-1',labor:1000,materials:0,travel:100,scope:'Replace the kitchen tap',appointmentAt:new Date(Date.now()+86400_000).toISOString()};
  const q1=(await (await f.request(`${route}/quotes`,'POST',input,p.cookie)).json() as { quote: ChatQuote }).quote;
  const retry=await f.request(`${route}/quotes`,'POST',input,p.cookie);assert.equal(retry.status,200);assert.equal((await retry.json() as { quote: ChatQuote }).quote.id,q1.id);
  assert.equal((await f.request(`${route}/quotes`,'POST',{...input,labor:900},p.cookie)).status,409);
  const acceptance1={clientId:'accept-cas-first',expectedQuoteId:null};
  assert.equal((await f.request(`${route}/quotes/${q1.id}/accept`,'POST',acceptance1,c.cookie)).status,200);
  const q2=(await (await f.request(`${route}/quotes`,'POST',{...input,clientId:'quote-cas-create-2',labor:800},p.cookie)).json() as { quote: ChatQuote }).quote;
  assert.equal((await f.request(`${route}/quotes/${q2.id}/accept`,'POST',{clientId:'accept-cas-second',expectedQuoteId:q1.id},c.cookie)).status,200);
  assert.equal((await f.request(`${route}/quotes/${q1.id}/accept`,'POST',acceptance1,c.cookie)).status,200);
  assert.equal((await (await f.request(route,'GET',undefined,c.cookie)).json() as { acceptedQuoteId: string | null }).acceptedQuoteId,q2.id);
  assert.equal((await f.request(`${route}/quotes/${q1.id}/accept`,'POST',{clientId:'accept-cas-stale',expectedQuoteId:null},c.cookie)).status,409);
  assert.equal((await f.request(`${route}/quotes/${q2.id}/accept`,'POST',acceptance1,c.cookie)).status,409);
  const third=(await (await f.request(`${route}/quotes`,'POST',{...input,clientId:'quote-cas-create-3'},p.cookie)).json() as { quote: ChatQuote }).quote;
  const fourth=(await (await f.request(`${route}/quotes`,'POST',{...input,clientId:'quote-cas-create-4'},p.cookie)).json() as { quote: ChatQuote }).quote;
  const race=await Promise.all([third,fourth].map(q=>f.request(`${route}/quotes/${q.id}/accept`,'POST',{clientId:`accept-${q.id}`,expectedQuoteId:q2.id},c.cookie)));
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM quote_acceptances').get()!.n,3);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM messages WHERE kind='quote'").get()!.n,4);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM messages WHERE kind='quote_accepted'").get()!.n,3);
  const inbox=(await(await f.request('chats','GET',undefined,c.cookie)).json() as { threads: ChatThread[] }).threads[0];assert.equal(inbox.unread,4);assert.ok(inbox.lastMessage?.kind);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM notification_outbox WHERE kind='quote'").get()!.n,4);
 }finally{f.sqlite.close();}
});

test("customer cancellation closes legacy chat and replacement creates one related task without rewriting old agreements",async()=>{
 const f=fixture();try{
  const c=await f.identity('replace-customer'),p=await f.professional('replace-pro'),outsider=await f.identity('replace-outsider');const task=await f.task(c.cookie);
  const bid=(await(await f.request(`tasks/${task.id}/bids`,'POST',{message:'I can repair this tap'},p.cookie)).json() as { id: string }).id;
  await f.request(`tasks/${task.id}/select`,'POST',{bidId:bid},c.cookie);
  const text={body:'Confirming the appointment',clientId:'legacy-safe-retry'};
  const first=await f.request(`tasks/${task.id}/messages`,'POST',text,p.cookie),retry=await f.request(`tasks/${task.id}/messages`,'POST',text,p.cookie);assert.equal(first.status,201);assert.equal(retry.status,200);
  assert.equal((await f.request(`tasks/${task.id}/cancel`,'POST',{},c.cookie)).status,200);
  assert.equal((await f.request(`tasks/${task.id}/messages`,'POST',{body:'After cancellation'},p.cookie)).status,409);
  assert.equal((await f.request(`tasks/${task.id}/replace`,'POST',{clientId:'replace-operation-1',reason:'Need another available professional'},outsider.cookie)).status,403);
  const input={clientId:'replace-operation-1',reason:'Need another available professional'};
  const responses=await Promise.all([f.request(`tasks/${task.id}/replace`,'POST',input,c.cookie),f.request(`tasks/${task.id}/replace`,'POST',input,c.cookie)]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,201]);const rows=await Promise.all(responses.map(r=>r.json())) as { task: Task }[];assert.equal(rows[0].task.id,rows[1].task.id);
  const fresh=rows[0].task;assert.equal(fresh.status,'open');assert.equal(fresh.proId,null);assert.equal(fresh.invitedProId,null);assert.equal(fresh.replacesTaskId,task.id);
  const old=(await(await f.request(`tasks/${task.id}`,'GET',undefined,c.cookie)).json() as { task: Task }).task;assert.equal(old.status,'cancelled');assert.equal(old.proId,p.user.id);assert.equal(old.replacementTaskId,fresh.id);
  assert.equal((await f.request(`tasks/${task.id}/replace`,'POST',{...input,clientId:'replace-second-key'},c.cookie)).status,409);
  f.sqlite.prepare("UPDATE tasks SET status='completed' WHERE id=?").run(fresh.id);
  assert.equal((await f.request(`tasks/${fresh.id}/cancel`,'POST',{},c.cookie)).status,409);
  assert.equal((await f.request(`tasks/${fresh.id}/replace`,'POST',{...input,clientId:'replace-completed'},c.cookie)).status,409);
 }finally{f.sqlite.close();}
});

test("pending visit reservations expire, can be declined and release on moderation without changing confirmed jobs",async()=>{
 const f=fixture();try{
  const p=await f.professional('expiry-pro'),a=await f.identity('expiry-a'),b=await f.identity('expiry-b'),admin=await f.admin();
  const visit=(await(await f.request('visits','POST',{startsAt:new Date(Date.now()+2*86400_000).toISOString(),endsAt:new Date(Date.now()+2*86400_000+3600_000).toISOString(),capacity:2,individualPrice:500,sharedPrice:250},p.cookie)).json() as { id: string }).id;
  const body={title:'Fix leaking kitchen tap',description:'Repair the kitchen tap carefully',category:'plumbing',lat:55.75,lng:37.61,area:'District',invitedProId:p.user.id,visitId:visit};
  const first=(await(await f.request('tasks','POST',body,a.cookie)).json() as { task: Task }).task;assert.ok(first.reservationExpiresAt);assert.ok(Date.parse(first.reservationExpiresAt)<=Date.now()+86400_000);
  f.sqlite.prepare("UPDATE tasks SET reservation_expires_at=? WHERE id=?").run(new Date(Date.now()-1000).toISOString(),first.id);
  assert.equal((await(await f.request(`visits?visitId=${visit}`)).json() as { visits: Visit[] }).visits[0].reservedCount,0);
  assert.equal((await f.request(`tasks/${first.id}/bids`,'POST',{message:'Can do the requested work'},p.cookie)).status,409);
  const second=(await(await f.request('tasks','POST',body,a.cookie)).json() as { task: Task }).task;
  assert.equal((await f.request(`tasks/${second.id}/decline`,'POST',{},b.cookie)).status,404);
  assert.equal((await f.request(`tasks/${second.id}/decline`,'POST',{},p.cookie)).status,200);
  const third=(await(await f.request('tasks','POST',body,b.cookie)).json() as { task: Task }).task;
  const report=(await(await f.request('reports','POST',{targetType:'task',targetId:third.id,reason:'Remove a spam reservation'},b.cookie)).json() as { id: string }).id;
  await f.request(`admin/reports/${report}`,'PATCH',{resolution:'hide'},admin.cookie);
  assert.equal(f.sqlite.prepare('SELECT status FROM tasks WHERE id=?').get(third.id)!.status,'cancelled');
  assert.equal((await(await f.request(`visits?visitId=${visit}`)).json() as { visits: Visit[] }).visits[0].reservedCount,0);
 }finally{f.sqlite.close();}
});

test("binary attachment retry repairs the same object and rejects changed bytes under the same operation key",async()=>{
 const f=fixture();try{
  const objects=new Map<string,Uint8Array>();let fail=true;f.env.BUCKET={async put(k:string,v:Uint8Array){if(fail){fail=false;throw new Error('storage unavailable');}objects.set(k,v);}} as unknown as R2Bucket;
  const c=await f.identity('upload-retry-c'),p=await f.professional('upload-retry-p');const task=await f.task(c.cookie);await f.request(`tasks/${task.id}/bids`,'POST',{message:'Can help with the task'},p.cookie);
  const bytes=new Uint8Array([137,80,78,71,13,10,26,10,1]);
  const send=(value:Uint8Array)=>handleApi(new Request(`http://localhost/api/chats/${task.id}/${p.user.id}/attachments`,{method:'POST',headers:{'Content-Type':'image/png','X-File-Name':'receipt.png','X-Client-Id':'upload-operation-key',Cookie:p.cookie},body:value.slice().buffer}),f.env);
  const logs=console.error;console.error=()=>{};let failed;try{failed=await send(bytes);}finally{console.error=logs;}assert.equal(failed.status,500);
  const retry=await send(bytes);assert.equal(retry.status,200);const attachment=(await retry.json() as { attachment: ChatAttachment }).attachment;
  assert.equal((await(await send(bytes)).json() as { attachment: ChatAttachment }).attachment.id,attachment.id);
  assert.equal((await send(new Uint8Array([...bytes,2]))).status,409);assert.equal(objects.size,1);assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM attachments').get()!.n,1);
 }finally{f.sqlite.close();}
});

test("availability expires after seven days and saved service radius controls nearby demand without resetting on edits",async()=>{
 const f=fixture();try{
  const pro=await f.professional('radius-owner'),peer=await f.professional('radius-peer'),customer=await f.identity('radius-customer');
  f.sqlite.prepare('UPDATE profiles SET lat=55.80 WHERE id=?').run(peer.user.id);
  const profile={name:'Radius owner',category:'plumbing',bio:'A local professional working in the district',priceFrom:500,lat:55.75,lng:37.61,area:'District',available:true,serviceRadiusKm:2};
  assert.equal((await f.request('profile','PATCH',profile,pro.cookie)).status,200);
  await f.request('tasks','POST',{title:'Repair a tap nearby',description:'Repair the leaking kitchen tap',category:'plumbing',lat:55.80,lng:37.61,area:'Other district'},customer.cookie);
  const small=(await(await f.request('profile/neighborhood','GET',undefined,pro.cookie)).json() as { neighborhood: Neighborhood }).neighborhood;assert.equal(small.radiusKm,2);assert.equal(small.nearbyPros,0);assert.equal(small.openTasks,0);
  assert.deepEqual((await(await f.request('tasks?nearby=true','GET',undefined,pro.cookie)).json() as { tasks: Task[] }).tasks,[]);
  await f.request('profile','PATCH',{...profile,serviceRadiusKm:10},pro.cookie);
  const wide=(await(await f.request('profile/neighborhood','GET',undefined,pro.cookie)).json() as { neighborhood: Neighborhood }).neighborhood;assert.equal(wide.openTasks,1);assert.equal(wide.nearbyPros,1);
  const edit={name:profile.name,category:profile.category,bio:profile.bio,priceFrom:profile.priceFrom,lat:profile.lat,lng:profile.lng,area:profile.area,available:profile.available};await f.request('profile','PATCH',edit,pro.cookie);assert.equal((await(await f.request('profile','GET',undefined,pro.cookie)).json() as { profile: Profile }).profile.serviceRadiusKm,10);
  f.sqlite.prepare('UPDATE profiles SET availability_updated_at=? WHERE id=?').run(new Date(Date.now()-8*86400_000).toISOString(),pro.user.id);
  const stale=(await(await f.request(`profiles?profileId=${pro.user.id}`)).json() as { profiles: Profile[] }).profiles[0];assert.equal(stale.available,false);assert.ok(stale.availabilityUpdatedAt);
  assert.deepEqual((await(await f.request(`profiles?profileId=${pro.user.id}&available=true`)).json() as { profiles: Profile[] }).profiles,[]);
  await f.request('profile','PATCH',edit,pro.cookie);assert.equal((await(await f.request(`profiles?profileId=${pro.user.id}&available=true`)).json() as { profiles: Profile[] }).profiles.length,1);
  for(const radius of [0,101,1.5])assert.equal((await f.request('profile','PATCH',{...profile,serviceRadiusKm:radius},pro.cookie)).status,400);
 }finally{f.sqlite.close();}
});
