import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture, handleApi } from './server-fixture.ts';
import { handleOAuth } from '../lib/server/auth.ts';
import { decryptEmailBody } from '../lib/server/email-subscriptions.ts';

async function expectError(response: Response, status: number, code: string, route?: string) {
    assert.equal(response.status, status, route);
    assert.equal(response.headers.get('cache-control'), 'no-store', route);
    const data = await response.json() as { error: { code: string }; requestId: string };
    assert.equal(data.error.code, code, route);
    assert.ok(data.requestId, route);
    assert.equal(data.requestId, response.headers.get('x-request-id'), route);
}

test('import listing, deletion and consent history belong to the signed-in account', async () => {
    const f = fixture();
    try {
        const owner = await f.identity('import-account'), other = await f.identity('another-account');
        const config = await f.request('legal/config');
        assert.equal(config.status, 200);
        const { policyVersion } = await config.json() as { policyVersion: string };
        assert.equal(policyVersion, 'test-v1');
        const draft = { name: 'Fixture professional', bio: 'Independent description for import', city: 'Москва', yearsExperience: 2 };
        const created = await f.request('profile/imports', 'POST', {
            processingConsent: true, processingVersion: policyVersion, importConsent: true,
            importVersion: policyVersion, rightsConfirmed: true, sourceKind: 'own-file', draft,
        }, owner.cookie);
        assert.equal(created.status, 201);
        const { id } = await created.json() as { id: string };
        async function list(cookie: string) {
            const response = await f.request('profile/imports', 'GET', undefined, cookie);
            assert.equal(response.status, 200);
            return (await response.json() as { imports: { id: string; payload: typeof draft }[] }).imports;
        }
        async function consents(cookie: string) {
            const response = await f.request('legal/consents', 'GET', undefined, cookie);
            assert.equal(response.status, 200);
            return (await response.json() as { consents: { purpose: string; version: string }[] }).consents;
        }
        assert.deepEqual(await list(other.cookie), []);
        assert.deepEqual(await consents(other.cookie), []);
        const receipts = await consents(owner.cookie);
        assert.deepEqual(receipts.map(r => r.purpose).sort(), ['import', 'processing']);
        assert.ok(receipts.every(r => r.version === policyVersion));
        const path = 'profile/imports/' + id;
        await expectError(await f.request(path + '/apply', 'DELETE', undefined, owner.cookie), 404, 'NOT_FOUND');
        assert.equal((await f.request(path, 'DELETE', undefined, other.cookie)).status, 200);
        const remaining = await list(owner.cookie);
        assert.deepEqual(remaining.map(row => [row.id, row.payload.name]), [[id, draft.name]]);
        for (let attempt = 0; attempt < 2; attempt++) {
            assert.equal((await f.request(path, 'DELETE', undefined, owner.cookie)).status, 200);
            assert.deepEqual(await list(owner.cookie), []);
        }
    } finally { f.sqlite.close(); }
});

test('only quote routes accept a quote id and accept suffix', async () => {
    const f = fixture();
    try {
        const owner = await f.identity('chat-owner'), pro = await f.professional('chat-bidder');
        const task = await f.task(owner.cookie);
        assert.equal((await f.request('tasks/' + task.id + '/bids', 'POST', { message: 'Available for this job' }, pro.cookie)).status, 201);
        const path = 'chats/' + task.id + '/' + pro.user.id;
        for (const action of ['messages', 'read', 'attachments']) {
            const response = await f.request(path + '/' + action + '/unused/accept', 'POST', { body: 'Fixture message', clientId: 'fixture-attempt' }, owner.cookie);
            await expectError(response, 404, 'NOT_FOUND', action);
        }
        assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM messages WHERE kind='text'").get()!.n, 0);
        await expectError(await f.request(path + '/messages', 'PATCH', {}, owner.cookie), 404, 'NOT_FOUND');
    } finally { f.sqlite.close(); }
});

test('task photo media rejects unsupported methods without reading or removing the object', async () => {
    const f = fixture();
    try {
        const owner = await f.identity('photo-owner'), task = await f.task(owner.cookie);
        const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0]);
        let reads = 0, deletes = 0;
        f.env.BUCKET = {
            put: async () => {},
            get: async () => { reads++; return { body: bytes }; },
            delete: async () => { deletes++; },
        } as unknown as R2Bucket;
        const uploaded = await handleApi(new Request('http://localhost/api/tasks/' + task.id + '/photos', {
            method: 'POST', headers: { Cookie: owner.cookie, 'Content-Type': 'image/png', 'X-Client-Id': 'photo-method-fixture' }, body: bytes,
        }), f.env);
        assert.equal(uploaded.status, 201);
        const { photo } = await uploaded.json() as { photo: { id: string } };
        const path = 'task-photos/' + photo.id;
        for (const method of ['PATCH', 'POST']) await expectError(await f.request(path, method, {}, owner.cookie), 404, 'NOT_FOUND');
        assert.equal(reads, 0);
        assert.equal(deletes, 0);
        const media = await f.request(path, 'GET', undefined, owner.cookie);
        assert.equal(media.status, 200);
        assert.deepEqual(new Uint8Array(await media.arrayBuffer()), bytes);
        assert.equal(reads, 1);
    } finally { f.sqlite.close(); }
});

test('push unsubscribe only removes the signed-in owner’s endpoint and is retry-safe', async () => {
    const f = fixture();
    try {
        const owner = await f.identity('push-owner'), other = await f.identity('push-other');
        const endpoint = 'https://fcm.googleapis.com/fcm/send/fixture';
        f.env.VAPID_PUBLIC_KEY = 'fixture-public';
        f.env.VAPID_PRIVATE_KEY = 'fixture-private';
        const receiver = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
        const keys = {
            p256dh: Buffer.from(await crypto.subtle.exportKey('raw', receiver.publicKey)).toString('base64url'),
            auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url'),
        };
        const created = await f.request('notifications/subscriptions', 'POST', { endpoint, keys }, owner.cookie);
        assert.equal(created.status, 200);
        const device = created.headers.get('set-cookie')!.split(';')[0];
        const cookie = owner.cookie + '; ' + device;
        async function subscribed() {
            const response = await f.request('notifications', 'GET', undefined, cookie);
            assert.equal(response.status, 200);
            const { subscriptionCount, deviceSubscribed } = await response.json() as {subscriptionCount: number; deviceSubscribed: boolean};
            return { subscriptionCount, deviceSubscribed };
        }
        assert.equal((await f.request('notifications/subscriptions', 'DELETE', { endpoint }, other.cookie)).status, 200);
        assert.deepEqual(await subscribed(), { subscriptionCount: 1, deviceSubscribed: true });
        for (let attempt = 0; attempt < 2; attempt++) {
            assert.equal((await f.request('notifications/subscriptions', 'DELETE', { endpoint }, cookie)).status, 200);
            assert.deepEqual(await subscribed(), { subscriptionCount: 0, deviceSubscribed: false });
        }
    } finally { f.sqlite.close(); }
});

test('subscriber opt-in, confirmation, campaign preview and withdrawal use the shared API dispatcher', async () => {
    const f = fixture();
    try {
        Object.assign(f.env, {
            EMAIL_SUBSCRIPTIONS_ENABLED: 'true', EMAIL_OUTBOX_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'),
            SMTP_HOST: 'smtp.example.test', SMTP_FROM: 'mail@example.test',
        });
        const config = await f.request('email/subscriptions/config?lang=en');
        assert.equal(config.status, 200);
        const settings = await config.json() as {ready: boolean; processingPolicyVersion: string; advertisingPolicyVersion: string};
        assert.equal(settings.ready, true);
        const subscribe = await f.request('email/subscriptions', 'POST', {
            email: 'fixture@example.test', processingConsent: true, advertisingConsent: true, lang: 'en',
            processingPolicyVersion: settings.processingPolicyVersion, advertisingPolicyVersion: settings.advertisingPolicyVersion,
        });
        assert.equal(subscribe.status, 202);
        const outbox = f.sqlite.prepare("SELECT body FROM email_outbox WHERE kind='confirmation'").get()!;
        const mail = await decryptEmailBody(f.env, String(outbox.body));
        function mailToken(action: string) {
            const link = mail.split('\n').find(line => line.startsWith(f.env.APP_ORIGIN + '/subscription/' + action + '#'));
            assert.ok(link);
            return new URLSearchParams(new URL(link).hash.slice(1)).get('token');
        }
        const admin = await f.admin(), other = await f.identity('email-other');
        const audience = async () => {
            const result = await f.request('email/admin/audience', 'GET', undefined, admin.cookie);
            assert.equal(result.status, 200);
            return (await result.json() as {count: number}).count;
        };
        assert.equal(await audience(), 0);
        assert.equal((await f.request('email/confirm', 'POST', { token: mailToken('confirm') })).status, 200);
        assert.equal(await audience(), 1);
        const draft = { subject: 'Fixture announcement', body: 'Campaign prepared for local preview.' };
        const path = 'email/admin/campaigns';
        await expectError(await f.request(path, 'GET', undefined, other.cookie), 403, 'FORBIDDEN');
        await expectError(await f.request(path, 'POST', draft, other.cookie), 403, 'FORBIDDEN');
        await expectError(await f.request(path, 'POST', { ...draft, subject: '' }, admin.cookie), 400, 'INVALID_INPUT');
        const created = await f.request(path, 'POST', draft, admin.cookie);
        assert.equal(created.status, 201);
        const { id } = await created.json() as { id: string };
        const list = await f.request(path, 'GET', undefined, admin.cookie);
        assert.equal(list.status, 200);
        const { campaigns, sendEnabled } = await list.json() as {campaigns: {id: string; subject: string; body: string; status: string}[]; sendEnabled: boolean};
        assert.equal(sendEnabled, false);
        assert.deepEqual(campaigns.map(({id, subject, body, status}) => ({id, subject, body, status})), [{id, ...draft, status: 'draft'}]);
        assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE kind='campaign'").get()!.n, 0);
        assert.equal((await f.request('email/unsubscribe', 'POST', { token: mailToken('unsubscribe') })).status, 200);
        assert.equal(await audience(), 0);
    } finally { f.sqlite.close(); }
});

test('admin privacy queue shows pending requests from different owners, each owner sees only their own', async () => {
    const f = fixture();
    try {
        const a = await f.identity('rights-owner-a'), b = await f.identity('rights-owner-b'), admin = await f.admin();
        const cases = [[a, 'access'], [b, 'correction']] as const;
        const ids: string[] = [];
        for (const [owner, kind] of cases) {
            const path = 'legal/requests';
            const created = await f.request(path, 'POST', { kind }, owner.cookie);
            assert.equal(created.status, 201);
            const { id } = await created.json() as { id: string };
            ids.push(id);
            const retry = await f.request(path, 'POST', { kind }, owner.cookie);
            assert.equal(retry.status, 200);
            assert.deepEqual(await retry.json(), {id});
        }
        const queue = await f.request('legal/admin/requests', 'GET', undefined, admin.cookie);
        assert.equal(queue.status, 200);
        const rows = (await queue.json() as { requests: {id: string; userId: string; kind: string; status: string}[] }).requests;
        assert.equal(rows.length, 2);
        for (const [i, [owner, kind]] of cases.entries()) {
            const owned = await f.request('legal/requests', 'GET', undefined, owner.cookie);
            assert.deepEqual((await owned.json() as { requests: {id: string}[] }).requests.map(r => r.id), [ids[i]]);
            assert.ok(rows.some(r => r.id === ids[i] && r.userId === owner.user.id && r.kind === kind && r.status === 'pending'));
        }
    } finally { f.sqlite.close(); }
});

test('provider discovery advertises only configured providers and respects launch readiness', async () => {
    const f = fixture();
    try {
        f.env.GOOGLE_CLIENT_ID = 'fixture-client';
        f.env.GOOGLE_CLIENT_SECRET = 'fixture-secret';
        f.env.SITES_AUTH_ENABLED = 'true';
        async function discover() {
            const response = await f.request('auth/providers');
            assert.equal(response.status, 200);
            return await response.json() as { providers: {id: string; available: boolean; url: string}[]; demoAvailable: boolean; chatgptAvailable: boolean };
        }
        const ready = await discover();
        assert.deepEqual(ready.providers.filter(p => p.available).map(p => p.url), ['/auth/google/start']);
        assert.equal(ready.demoAvailable, false);
        assert.equal(ready.chatgptAvailable, true);
        f.env.RUNTIME_KIND = 'node';
        assert.equal((await discover()).chatgptAvailable, false);
        delete f.env.LEGAL_READY;
        assert.deepEqual((await discover()).providers.filter(p => p.available), []);
        assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get()!.n, 0);
    } finally { f.sqlite.close(); }
});

test('unsupported verbs, malformed JSON and over-limit JSON return structured errors before a write', async () => {
    const f = fixture();
    try {
        const actor = await f.identity('transport-owner');
        const cases = [
            { method: 'PUT', type: 'application/json', body: '{}', status: 405, code: 'METHOD_NOT_ALLOWED' },
            { method: 'POST', type: 'text/plain', body: '{}', status: 415, code: 'JSON_REQUIRED' },
            { method: 'POST', type: 'application/json', body: '{', status: 400, code: 'INVALID_JSON' },
            { method: 'POST', type: 'application/json', body: '[]', status: 400, code: 'INVALID_JSON' },
            { method: 'POST', type: 'application/json', body: JSON.stringify({title: 'x'.repeat(16384)}), status: 413, code: 'BODY_TOO_LARGE' },
        ];
        for (const input of cases) {
            const response = await handleApi(new Request('http://localhost/api/tasks', {
                method: input.method, headers: { Cookie: actor.cookie, 'Content-Type': input.type }, body: input.body,
            }), f.env);
            await expectError(response, input.status, input.code);
        }
        await expectError(await f.request('locations', 'PATCH', {}, actor.cookie), 405, 'METHOD_NOT_ALLOWED');
        assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM tasks').get()!.n, 0);
    } finally { f.sqlite.close(); }
});

test('admin deletion queue, hold and process require the admin session and preserve the public receipt contract', async () => {
    const f = fixture();
    try {
        const account = await f.identity('delete-owner'), other = await f.identity('delete-other'), admin = await f.admin();
        const submitted = await f.request('account/deletion', 'POST', {confirm: true, expectedOwnerId: account.user.id}, account.cookie);
        assert.equal(submitted.status, 202);
        const { id } = await submitted.json() as {id: string};
        const queuePath = 'legal/admin/deletions', actionPath = queuePath + '/' + id;
        const hold = {action: 'hold', reason: 'Review current retention'};
        await expectError(await f.request(queuePath, 'GET', undefined, other.cookie), 403, 'FORBIDDEN');
        await expectError(await f.request(actionPath, 'POST', hold, other.cookie), 403, 'FORBIDDEN');
        const response = await f.request(queuePath, 'GET', undefined, admin.cookie);
        assert.equal(response.status, 200);
        const { deletions } = await response.json() as {deletions: {id: string; userId: string; status: string}[]};
        assert.deepEqual(deletions.map(r => [r.id, r.userId, r.status]), [[id, account.user.id, 'pending']]);
        await expectError(await f.request(actionPath, 'POST', {...hold, reason: ''}, admin.cookie), 400, 'INVALID_INPUT');
        const held = await f.request(actionPath, 'POST', hold, admin.cookie);
        assert.equal(held.status, 200);
        assert.deepEqual(await held.json(), {id, status: 'held'});
        const receipt = 'account/deletion/' + id;
        assert.deepEqual(await (await f.request(receipt)).json(), {status: 'held', completedAt: null});
        const processed = await f.request(actionPath, 'POST', {action: 'process', reason: 'Retention review finished'}, admin.cookie);
        assert.equal(processed.status, 200);
        const status = await (await f.request(receipt)).json() as {status: string; completedAt: string};
        assert.deepEqual(Object.keys(status).sort(), ['completedAt', 'status']);
        assert.equal(status.status, 'completed');
        assert.ok(Number.isFinite(Date.parse(status.completedAt)));
    } finally { f.sqlite.close(); }
});

for (const provider of ['yandex', 'vk', 'x'] as const) {
    test(provider + ' OAuth callback maps its provider response to a non-admin web session', async t => {
        const f = fixture();
        try {
            const origin = 'https://example.test';
            const fixtures = {
                yandex: { token: 'oauth.yandex.ru', profile: 'login.yandex.ru', user: {id: 'fixture-account', display_name: 'Test user'} },
                vk: { token: 'id.vk.ru', profile: 'id.vk.ru', user: {user: {user_id: 42, first_name: 'Test', last_name: 'user'}} },
                x: { token: 'api.x.com', profile: 'api.x.com', user: {data: {id: 'fixture-account', name: 'Test user'}} },
            };
            const fixtureProvider = fixtures[provider];
            Object.assign(f.env, {
                [provider.toUpperCase() + '_CLIENT_ID']: 'fixture-client',
                [provider.toUpperCase() + '_CLIENT_SECRET']: provider === 'vk' ? undefined : 'fixture-secret',
            });
            const base = origin + '/auth/' + provider;
            const start = await handleOAuth(new Request(base + '/start'), f.env, false);
            assert.equal(start.status, 302);
            const authorize = new URL(start.headers.get('location')!);
            assert.equal(authorize.searchParams.get('redirect_uri'), base + '/callback');
            const state = authorize.searchParams.get('state')!;
            let calls = 0;
            t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
                calls++;
                const url = new URL(String(input)), body = new URLSearchParams(String(init?.body ?? ''));
                if (calls === 1) {
                    assert.equal(url.hostname, fixtureProvider.token);
                    assert.equal(init?.method, 'POST');
                    assert.ok(body.get('code_verifier'));
                    if (provider === 'vk') assert.equal(body.get('device_id'), 'fixture-device');
                    if (provider === 'x') assert.match(new Headers(init?.headers).get('Authorization')!, /^Basic /);
                    return Response.json({access_token: 'fixture-token', state});
                }
                assert.equal(calls, 2);
                assert.equal(url.hostname, fixtureProvider.profile);
                if (provider === 'vk') assert.equal(body.get('access_token'), 'fixture-token');
                else assert.equal(new Headers(init?.headers).get('Authorization'), (provider === 'yandex' ? 'OAuth' : 'Bearer') + ' fixture-token');
                return Response.json(fixtureProvider.user);
            });
            const target = new URL(base + '/callback');
            target.search = new URLSearchParams({code: 'fixture-code', state, device_id: 'fixture-device'}).toString();
            const callback = await handleOAuth(new Request(target, {headers: {Cookie: start.headers.get('set-cookie')!.split(';')[0]}}), f.env, false);
            assert.equal(callback.headers.get('location'), '/');
            assert.equal(calls, 2);
            const session = callback.headers.getSetCookie().find(header => header.startsWith('blizko_session='))!;
            assert.ok(session);
            const me = await f.request('me', 'GET', undefined, session.split(';')[0]);
            assert.equal(me.status, 200);
            const info = await me.json() as {user: {name: string}; isAdmin: boolean};
            assert.equal(info.user.name, 'Test user');
            assert.equal(info.isAdmin, false);
        } finally { f.sqlite.close(); }
    });
}
