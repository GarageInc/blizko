import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PHOTO_INPUT_BYTES, MAX_PHOTO_OUTPUT_BYTES, photoDimensions, preparePhoto, updatePhotoDraft, type PhotoDraftStore } from "../lib/client/prepare-photo.ts";

async function browser<T>(options: { bitmap?: "absent" | "reject"; imageFails?: boolean; width?: number; height?: number; outputTooLarge?: boolean }, run: (calls: { closed: number; decoded: number; urls: number; revoked: number; draws: number[][]; formats: string[]; fills: string[] }) => Promise<T>): Promise<T> {
    const calls = { closed: 0, decoded: 0, urls: 0, revoked: 0, draws: [] as number[][], formats: [] as string[], fills: [] as string[] };
    const width = options.width ?? 6000, height = options.height ?? 4000;
    const original = new Map<string, PropertyDescriptor | undefined>();
    function global(name: string, value: unknown) { original.set(name, Object.getOwnPropertyDescriptor(globalThis, name)); Object.defineProperty(globalThis, name, { configurable: true, writable: true, value }); }
    const createURL = URL.createObjectURL, revokeURL = URL.revokeObjectURL;
    global("createImageBitmap", options.bitmap === "absent" ? undefined : async () => { calls.decoded++; if (options.bitmap === "reject") throw new Error("unsupported decoder"); return { width, height, close() { calls.closed++; } }; });
    global("Image", class {
        naturalWidth = width; naturalHeight = height; onload: (() => void) | null = null; onerror: (() => void) | null = null;
        set src(value: string) { if (value) queueMicrotask(() => options.imageFails ? this.onerror?.() : this.onload?.()); }
    });
    global("document", { createElement(name: string) {
        assert.equal(name, "canvas");
        const context = { fillStyle: "", fillRect() { calls.fills.push(this.fillStyle); }, drawImage(_image: unknown, _x: number, _y: number, w: number, h: number) { calls.draws.push([w, h]); } };
        return { width: 0, height: 0, getContext() { return context; }, toBlob(callback: BlobCallback, format: string) { calls.formats.push(format); const blob = new Blob(["encoded pixel data"], { type: format }); if (options.outputTooLarge) Object.defineProperty(blob, "size", { value: MAX_PHOTO_OUTPUT_BYTES + 1 }); callback(blob); } };
    } });
    URL.createObjectURL = () => { calls.urls++; return "blob:photo-test"; };
    URL.revokeObjectURL = () => { calls.revoked++; };
    try { return await run(calls); }
    finally { for (const [name, descriptor] of original) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name); } URL.createObjectURL = createURL; URL.revokeObjectURL = revokeURL; }
}

test("photo dimensions preserve aspect ratio, avoid upscaling and reject more than 40MP", () => {
    assert.deepEqual(photoDimensions(6000, 4000), { width: 1600, height: 1067 });
    assert.deepEqual(photoDimensions(400, 600), { width: 400, height: 600 });
    assert.deepEqual(photoDimensions(4000, 10000), { width: 640, height: 1600 });
    for (const pair of [[8000, 6000], [0, 100], [NaN, 50], [10.5, 10]]) assert.throws(() => photoDimensions(pair[0], pair[1]), { code: "PHOTO_TOO_MANY_PIXELS" });
});

test("photo queue preserves prepared bytes and operation ID; removed and signed-out drafts cannot be resurrected", () => {
    const original = new File(["camera data"], "camera.heic", { type: "image/heic" });
    const prepared = new File(["jpeg bytes"], "task-photo.jpg", { type: "image/jpeg" });
    const store: PhotoDraftStore = { generation: 4, entries: new Map([["customer:task", [{ original, clientId: "stable-upload-id", state: "preparing" }]]]) };
    assert.equal(updatePhotoDraft(store, "customer:task", 4, "stable-upload-id", { prepared, state: "uploading" }), true);
    assert.equal(updatePhotoDraft(store, "customer:task", 4, "stable-upload-id", { state: "error", error: "PHOTO_INTERRUPTED" }), true);
    const retry = store.entries.get("customer:task")![0];
    assert.equal(retry.original, original); assert.equal(retry.prepared, prepared); assert.equal(retry.clientId, "stable-upload-id");
    assert.equal(updatePhotoDraft(store, "customer:task", 4, "stable-upload-id", null), true);
    assert.equal(updatePhotoDraft(store, "customer:task", 4, "stable-upload-id", { prepared }), false);
    store.entries.set("customer:task", [retry]); store.generation++; store.entries.clear();
    assert.equal(updatePhotoDraft(store, "customer:task", 4, "stable-upload-id", { state: "uploading" }), false);
    assert.equal(store.entries.size, 0);
});

test("preparing re-encodes only pixels as JPEG, bounds dimensions and releases decoded bitmap", async () => {
    await browser({}, async calls => {
        const file = new File(["original EXIF GPS camera metadata"], "private-location.png", { type: "image/png", lastModified: 42 });
        const result = await preparePhoto(file);
        assert.equal(result.type, "image/jpeg"); assert.equal(result.name, "task-photo.jpg"); assert.equal(result.lastModified, 42);
        assert.equal(await result.text(), "encoded pixel data");
        assert.deepEqual(calls.draws, [[1600, 1067]]); assert.deepEqual(calls.formats, ["image/jpeg"]); assert.deepEqual(calls.fills, ["#ffffff"]); assert.equal(calls.closed, 1);
    });
});

test("native image fallback handles HEIC and browsers without createImageBitmap, revoking object URLs", async () => {
    for (const bitmap of ["absent", "reject"] as const) await browser({ bitmap }, async calls => {
        const output = await preparePhoto(new File(["native HEIC"], "camera.HEIC", { type: "image/heic" }));
        assert.equal(output.type, "image/jpeg"); assert.equal(calls.urls, 1); assert.equal(calls.revoked, 1);
    });
    await browser({ bitmap: "reject", imageFails: true }, async calls => {
        await assert.rejects(preparePhoto(new File(["HEIC unsupported"], "camera.heic", { type: "image/heic" })), { code: "PHOTO_HEIC_UNSUPPORTED" });
        assert.equal(calls.revoked, 1);
    });
});

test("oversized inputs stop before decoding; oversized decoded/output images fail and release resources", async () => {
    await browser({}, async calls => {
        const oversized = new File(["placeholder"], "large.jpg", { type: "image/jpeg" });
        Object.defineProperty(oversized, "size", { value: MAX_PHOTO_INPUT_BYTES + 1 });
        await assert.rejects(preparePhoto(oversized), { code: "PHOTO_INPUT_TOO_LARGE" });
        await assert.rejects(preparePhoto(new File(["<svg/>"], "vector.svg", { type: "image/svg+xml" })), { code: "PHOTO_FORMAT" });
        assert.equal(calls.decoded, 0);
    });
    await browser({ width: 8000, height: 6000 }, async calls => {
        await assert.rejects(preparePhoto(new File(["photo"], "large.jpg", { type: "image/jpeg" })), { code: "PHOTO_TOO_MANY_PIXELS" });
        assert.equal(calls.closed, 1); assert.equal(calls.draws.length, 0);
    });
    await browser({ outputTooLarge: true }, async calls => {
        await assert.rejects(preparePhoto(new File(["photo"], "photo.jpg", { type: "image/jpeg" })), { code: "PHOTO_OUTPUT_TOO_LARGE" });
        assert.equal(calls.formats.length, 4); assert.equal(calls.closed, 1);
    });
});

test("aborted preparation cannot return a file and closes a bitmap that completes after cancellation", async () => {
    await browser({}, async calls => {
        const controller = new AbortController();
        const operation = preparePhoto(new File(["photo"], "camera.jpg", { type: "image/jpeg" }), controller.signal);
        controller.abort();
        await assert.rejects(operation, { name: "AbortError" });
        assert.equal(calls.closed, 1); assert.equal(calls.draws.length, 0); assert.equal(calls.urls, 0);
    });
});
