import {recordApiCase} from './api-route-manifest.ts';
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { handleApi as serverHandleApi } from "../lib/server/api.ts";
import { createSession, upsertIdentity } from "../lib/server/auth.ts";

// Test-only route coverage includes binary/direct API calls without recording payloads.
export async function handleApi(...args:Parameters<typeof serverHandleApi>){
    const response=await serverHandleApi(...args);
    recordApiCase(new URL(args[0].url).pathname,args[0].method,response.status);return response;
}

// Execute the generated production migrations and production SQL, not a fake domain implementation.
export function fixture() {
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
    let batchQueue:Promise<unknown>=Promise.resolve();
    const db = { prepare: prepared, async batch(statements: ReturnType<typeof prepared>[]) { const next=batchQueue.then(async()=>{sqlite.exec("BEGIN");try{const result=[];for(const s of statements)result.push(await s.run());sqlite.exec("COMMIT");return result;}catch(error){sqlite.exec("ROLLBACK");throw error;}});batchQueue=next.catch(()=>{});return next; } } as unknown as D1Database;
    const env: Cloudflare.Env = { DB: db, DATA_REGION:'RU', LEGAL_READY:'true', LEGAL_OPERATOR_NAME:'Test operator', LEGAL_OPERATOR_ADDRESS:'Test address', LEGAL_CONTACT_EMAIL:'privacy@example.test', LEGAL_POLICY_VERSION:'test-v1', APP_ORIGIN:'https://example.test' };
    async function request(path: string, method = "GET", body?: unknown, cookie?: string, development = false, extraHeaders: Record<string, string> = {}) {
        if(body&&typeof body==='object'&&((method==='POST'&&path==='tasks')||(method==='PATCH'&&path==='profile')))body={processingConsent:true,processingVersion:env.LEGAL_POLICY_VERSION,...body};
        if(method==="POST" && body && typeof body==="object" && (path==="tasks"||path==="visits"||/^tasks\/[^/]+\/messages$/.test(path)||/\/quotes(?:\/[^/]+\/accept)?$/.test(path))){
            body={...body,clientId:(body as Record<string,unknown>).clientId??crypto.randomUUID()};
            if(path.endsWith("/accept") && !Object.hasOwn(body as object,"expectedQuoteId")){
                const taskId=path.split("/")[1];body={...body as object,expectedQuoteId:sqlite.prepare("SELECT accepted_quote_id AS id FROM tasks WHERE id=?").get(taskId)?.id??null};
            }
        }
        if(method==='POST'&&body&&typeof body==='object'&&/^tasks\/[^/]+\/(bids|select)$/.test(path)){
            const input=body as Record<string,unknown>;body={...input,...(path.endsWith('/bids')?{expectedTaskRevision:input.expectedTaskRevision??sqlite.prepare('SELECT revision FROM tasks WHERE id=?').get(path.split('/')[1])?.revision}:{expectedBidRevision:input.expectedBidRevision??sqlite.prepare('SELECT revision FROM bids WHERE id=?').get(String(input.bidId))?.revision})};
        }
        const response=await handleApi(new Request(`http://localhost/api/${path}`, { method, headers: { "Content-Type": "application/json", Origin: "http://localhost", ...(cookie ? { Cookie: cookie } : {}), ...extraHeaders }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }), env, development);
        return response;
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
    async function admin() {
        const user = await upsertIdentity(db, "google", "owner-google-subject", "Owner", null);
        env.ADMIN_GOOGLE_EMAIL = "owner@example.test";
        await db.prepare("UPDATE oauth_accounts SET email=?,email_verified=1 WHERE user_id=? AND provider='google'").bind(env.ADMIN_GOOGLE_EMAIL, user.id).run();
        const header = await createSession(new Request("http://localhost"), db, user.id, { provider: "google", verifiedEmail: env.ADMIN_GOOGLE_EMAIL });
        return { user, cookie: header.split(";")[0] };
    }
    async function task(cookie: string, suffix = "") {
        const response = await request("tasks", "POST", { title: `Fix leaking tap ${suffix}`, description: "The kitchen tap leaks and needs replacement", category: "plumbing", lat: 55.751234, lng: 37.611234, area: "Test area", budget: 2000 }, cookie);
        assert.equal(response.status, 201); return (await response.json() as { task: { id: string } }).task;
    }
    return { sqlite, db, env, request, identity, professional, admin, task };
}

