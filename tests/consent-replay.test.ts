import assert from 'node:assert/strict';
import test from 'node:test';
import {getPublicProfile} from '../lib/server/public-catalog.ts';
import {fixture} from './server-fixture.ts';

test('replaying an old processing withdrawal preserves a newly consented publication and import', async () => {
    const f = fixture();
    try {
        const owner = await f.professional('consent-replay');
        const receipt = f.sqlite.prepare("SELECT id FROM consent_receipts WHERE user_id=? AND purpose='processing'").get(owner.user.id)!;
        const withdraw = () => f.request('legal/consents/' + receipt.id, 'DELETE', undefined, owner.cookie);
        const content = {name: 'Public name', bio: 'Description by the owner', city: 'Moscow'};
        const processing = {processingVersion: 'test-v1', processingConsent: true};
        async function publishAndImport() {
            assert.equal((await f.request('profile/publication', 'PATCH', {
                ...processing, ...content, published: true, publicationVersion: 'test-v1', publicationConsent: true,
            }, owner.cookie)).status, 200);
            const result = await f.request('profile/imports', 'POST', {
                ...processing, sourceKind: 'own-file', rightsConfirmed: true, importVersion: 'test-v1', importConsent: true, draft: content,
            }, owner.cookie);
            assert.equal(result.status, 201);
            return (await result.json() as {id: string}).id;
        }

        const original = await publishAndImport();
        assert.equal((await withdraw()).status, 200);
        assert.equal(await getPublicProfile(f.env, owner.user.id), null);
        assert.equal(f.sqlite.prepare('SELECT id FROM profile_imports WHERE id=?').get(original), undefined);

        const newer = await publishAndImport();
        assert.equal((await withdraw()).status, 200);
        assert.equal((await getPublicProfile(f.env, owner.user.id))?.name, content.name);
        const drafts = await f.request('profile/imports', 'GET', undefined, owner.cookie);
        assert.deepEqual((await drafts.json() as {imports: {id: string}[]}).imports.map(draft => draft.id), [newer]);
    } finally {
        f.sqlite.close();
    }
});
