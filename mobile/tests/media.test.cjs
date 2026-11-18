const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const maxBytes = 8 * 1024 * 1024;
const selected = { uri: 'file:///cache/selected.pdf', name: 'selected.pdf', mime: 'application/pdf', id: 'stable-upload-id' };
const endpoint = '/chats/task/pro/attachments';
const source = fs.readFileSync(path.join(__dirname, '../src/media.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function uploader(size, read, respond = async () => ({ ok: true })) {
    const events = [];
    const requests = [];
    class File {
        size = size;
        exists = true;
        open(mode) {
            assert.equal(mode, 'r');
            events.push('open');
            return {
                readBytes: limit => { events.push('read'); return read(limit); },
                close: () => events.push('close'),
            };
        }
        delete() { events.push('delete'); }
    }
    const modules = {
        'expo-file-system': { File, FileMode: { ReadOnly: 'r' }, Paths: { cache: { uri: 'file:///cache/' } } },
        './api': { api: async (path, init) => { requests.push({ path, init }); return respond(); } },
    };
    const exports = {};
    vm.runInNewContext(outputText, { exports, require: name => modules[name] || {} });
    return { send: () => exports.upload(endpoint, selected), events, requests };
}

test('oversized uploads are rejected from metadata before opening the file or calling the API', async () => {
    const upload = uploader(maxBytes + 1, () => assert.fail('unexpected read'));
    await assert.rejects(upload.send(), /FILE_TOO_LARGE/);
    assert.deepEqual(upload.events, []);
    assert.deepEqual(upload.requests, []);
});

test('uploads at the limit keep their payload and ID across an uncertain response', async () => {
    const bytes = new Uint8Array(maxBytes);
    let attempt = 0;
    const upload = uploader(maxBytes, limit => {
        assert.equal(limit, maxBytes + 1);
        return bytes;
    }, async () => {
        if (++attempt === 1) throw new Error('network');
        return { ok: true };
    });
    await assert.rejects(upload.send(), /network/);
    assert.deepEqual(upload.events, ['open', 'read', 'close']);
    assert.deepEqual(await upload.send(), { ok: true });
    assert.deepEqual(upload.events, ['open', 'read', 'close', 'open', 'read', 'close', 'delete']);
    assert.equal(upload.requests.length, 2);
    for (const { path, init } of upload.requests) {
        assert.equal(path, endpoint);
        assert.equal(init.method, 'POST');
        assert.equal(init.body, bytes);
        assert.equal(init.headers['X-Client-Id'], selected.id);
        assert.equal(init.headers['Content-Type'], selected.mime);
    }
});

test('failed or changed reads close the handle, preserve the file, and make no request', async () => {
    for (const [read, error] of [
        [async () => { throw new Error('unreadable'); }, /unreadable/],
        [limit => new Uint8Array(limit), /FILE_CHANGED/],
        [() => new Uint8Array(2), /FILE_CHANGED/],
    ]) {
        const upload = uploader(4, read);
        await assert.rejects(upload.send(), error);
        assert.deepEqual(upload.events, ['open', 'read', 'close']);
        assert.deepEqual(upload.requests, []);
    }
});
