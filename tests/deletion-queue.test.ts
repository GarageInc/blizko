import assert from 'node:assert/strict';
import test from 'node:test';
import {maintainAccountDeletions, processAccountDeletion, requestAccountDeletion} from '../lib/server/account-deletion.ts';
import {fixture} from './server-fixture.ts';

test('maintenance rotates past an outstanding writer to finish the next deletion', async () => {
    const f = fixture();
    try {
        const writer = await f.identity('waiting-for-storage');
        const later = await f.identity('ready-for-deletion');
        f.env.BUCKET = {async delete() {}} as unknown as R2Bucket;
        f.sqlite.prepare("INSERT INTO account_uploads(id,user_id,object_key,status,started_at) VALUES('upload',?,'photo','writing',?)")
            .run(writer.user.id, new Date().toISOString());

        const waitingJob = await requestAccountDeletion(f.env, writer.user.id) as {id: string};
        await processAccountDeletion(f.env, waitingJob.id);
        const readyJob = await requestAccountDeletion(f.env, later.user.id) as {id: string};
        // Give the jobs distinct ages independently of the system clock's millisecond resolution.
        f.sqlite.prepare("UPDATE account_deletions SET updated_at=CASE WHEN id=? THEN '2001-01-01' ELSE '2001-01-02' END")
            .run(waitingJob.id);
        const status = (id: string) => f.sqlite.prepare('SELECT status FROM account_deletions WHERE id=?').get(id)!.status;

        await maintainAccountDeletions(f.env, 1);
        assert.equal(status(waitingJob.id), 'processing');
        assert.equal(status(readyJob.id), 'pending');
        await maintainAccountDeletions(f.env, 1);
        assert.equal(status(readyJob.id), 'completed');
        assert.equal(status(waitingJob.id), 'processing');
        assert.equal(f.sqlite.prepare("SELECT status FROM account_uploads WHERE id='upload'").get()!.status, 'writing');
    } finally {
        f.sqlite.close();
    }
});
