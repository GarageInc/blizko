import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

interface StoredMetadata { key: string; contentType?: string; uploaded: string; etag: string }
function storageError(cause: unknown) { const error = new Error("Private object storage operation failed", { cause }); error.name = "R2_ERROR"; return error; }
function missing(error: unknown) { return Boolean(error && typeof error === "object" && "code" in error && error.code === "ENOENT"); }
/** Private filesystem store; object names are hashed, never resolved as client paths or served statically. */
export class FilesystemBucket {
    readonly root: string;
    constructor(root: string) { this.root = resolve(root); }
    private location(key: string) {
        if (typeof key !== "string" || !key || key.length > 1024) throw storageError(new Error("Invalid object key"));
        const id = createHash("sha256").update(key).digest("hex");
        return join(this.root, id.slice(0, 2), `${id}.object`);
    }
    async put(key: string, value: ArrayBuffer | ArrayBufferView | Blob | string, options?: { httpMetadata?: { contentType?: string } }) {
        const path = this.location(key), temporary = `${path}.${randomUUID()}.tmp`;
        try {
            const bytes = typeof value === "string" ? Buffer.from(value) : value instanceof Blob ? Buffer.from(await value.arrayBuffer()) : ArrayBuffer.isView(value) ? Buffer.from(value.buffer, value.byteOffset, value.byteLength) : Buffer.from(value);
            // One file contains both metadata and bytes, so an overwrite cannot publish a mismatched pair.
            const metadata: StoredMetadata = { key, contentType: options?.httpMetadata?.contentType, uploaded: new Date().toISOString(), etag: createHash("sha256").update(bytes).digest("hex") };
            const header = Buffer.from(JSON.stringify(metadata) + "\n");
            await mkdir(join(path, ".."), { recursive: true, mode: 0o700 });
            await writeFile(temporary, Buffer.concat([header, bytes]), { mode: 0o600, flag: "wx", flush: true });
            await rename(temporary, path);
            const directory = await open(join(path, ".."), "r");
            try { await directory.sync(); } finally { await directory.close(); }
            return { key, size: bytes.length, etag: metadata.etag, uploaded: new Date(metadata.uploaded) };
        } catch (error) { await unlink(temporary).catch(() => {}); throw storageError(error); }
    }
    async get(key: string) {
        try {
            const file = await readFile(this.location(key));
            const split = file.indexOf(10);
            if (split < 0 || split > 4096) throw new Error("Invalid object header");
            const metadata = JSON.parse(file.subarray(0, split).toString("utf8")) as StoredMetadata;
            if (metadata.key !== key) throw new Error("Object key mismatch");
            const bytes = new Uint8Array(file.subarray(split + 1));
            return { key, size: bytes.byteLength, etag: metadata.etag, uploaded: new Date(metadata.uploaded), httpMetadata: { contentType: metadata.contentType }, body: new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytes); controller.close(); } }), arrayBuffer: async () => bytes.slice().buffer };
        } catch (error) { if (missing(error)) return null; throw storageError(error); }
    }
    async delete(keys: string | string[]) {
        try { for (const key of Array.isArray(keys) ? keys : [keys]) await unlink(this.location(key)).catch(error => { if (!missing(error)) throw error; }); }
        catch (error) { throw storageError(error); }
    }
}
