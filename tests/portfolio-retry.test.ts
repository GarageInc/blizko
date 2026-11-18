import assert from 'node:assert/strict';
import test from 'node:test';
import {cleanupPortfolio} from '../lib/server/portfolio.ts';
import {fixture, handleApi} from './server-fixture.ts';

const bytes = new Uint8Array([137,80,78,71,13,10,26,10,1]);

function upload(env: Cloudflare.Env, cookie: string) {
    return handleApi(new Request('http://localhost/api/profile/portfolio', {
        method: 'POST',
        headers: {
            Cookie: cookie, 'Content-Type': 'image/png', 'X-Client-Id': 'overlapping-retry',
            'X-Publication-Consent': 'true', 'X-Publication-Version': 'test-v1',
        },
        body: bytes,
    }), env);
}

test('overlapping uploads with the same retry key preserve one published photo and receipt', async () => {
    const f = fixture();
    const started = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    try {
        const owner = await f.professional('portfolio-retry');
        const objects = new Map<string, Uint8Array>();
        let writes = 0;
        f.env.BUCKET = {
            async put(key: string, bytes: Uint8Array) {
                if (++writes === 1) {
                    started.resolve();
                    await resume.promise;
                }
                objects.set(key, bytes);
            },
            async get(key: string) { return objects.has(key) ? {body: objects.get(key)} : null; },
            async delete(key: string) { objects.delete(key); },
        } as unknown as R2Bucket;
        const first = upload(f.env, owner.cookie);
        await started.promise;
        const winner = await upload(f.env, owner.cookie);
        resume.resolve();
        const duplicate = await first;
        assert.equal(winner.status, 201);
        assert.equal(duplicate.status, 200);
        const photo = await winner.json() as {id: string; url: string};
        assert.deepEqual(await duplicate.json(), photo);
        const media = await f.request('portfolio-photos/' + photo.id);
        assert.equal(media.status, 200);
        assert.deepEqual(new Uint8Array(await media.arrayBuffer()), bytes);
        assert.equal(objects.size, 1);
        assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM consent_receipts WHERE purpose='publication'").get()!.n, 1);
    } finally {
        resume.resolve();
        f.sqlite.close();
    }
});

test('a stale storage delete acknowledgement preserves cleanup of a later portfolio write', async () => {
    const f = fixture();
    const writing = Promise.withResolvers<void>(), finishWrite = Promise.withResolvers<void>();
    const deleteApplied = Promise.withResolvers<void>(), acknowledgeDelete = Promise.withResolvers<void>();
    try {
        const owner = await f.professional('withdraw-during-retry');
        const objects = new Set<string>();
        let writes = 0, deletes = 0;
        f.env.BUCKET = {
            async put(key: string) {
                if (++writes === 1) {
                    writing.resolve();
                    await finishWrite.promise;
                }
                objects.add(key);
            },
            async delete(key: string) {
                if (++deletes === 2) throw new Error('Temporary storage failure');
                objects.delete(key);
                if (deletes === 1) {
                    deleteApplied.resolve();
                    await acknowledgeDelete.promise;
                }
            },
        } as unknown as R2Bucket;

        const late = upload(f.env, owner.cookie);
        await writing.promise;
        const published = await upload(f.env, owner.cookie);
        assert.equal(published.status, 201);
        const {id} = await published.json() as {id: string};
        const withdrawal = f.request('portfolio-photos/' + id, 'DELETE', undefined, owner.cookie);
        await deleteApplied.promise;
        assert.equal((await f.request('portfolio-photos/' + id)).status, 404);

        finishWrite.resolve();
        assert.equal((await late).status, 500); // Immediate compensation failed and must remain queued.
        acknowledgeDelete.resolve();
        assert.equal((await withdrawal).status, 200);
        assert.equal(objects.size, 1);
        const pending = f.sqlite.prepare('SELECT status,object_key FROM portfolio_photos WHERE id=?').get(id)!;
        assert.equal(pending.status, 'deleting');
        assert.equal(pending.object_key, 'portfolio/' + id);

        await cleanupPortfolio(f.env);
        assert.equal(objects.size, 0);
        assert.equal(f.sqlite.prepare('SELECT status FROM portfolio_photos WHERE id=?').get(id)!.status, 'deleted');
        assert.equal((await upload(f.env, owner.cookie)).status, 409);
    } finally {
        finishWrite.resolve();
        acknowledgeDelete.resolve();
        f.sqlite.close();
    }
});
