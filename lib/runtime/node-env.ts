import { resolve, join } from "node:path";
import { SqliteDatabase } from "./sqlite.ts";
import { FilesystemBucket } from "./filesystem-bucket.ts";

const native = globalThis as typeof globalThis & { __blizkoNodeStorage?: { root: string; database: SqliteDatabase; bucket: FilesystemBucket } };
function storage() {
    const root = resolve(process.env.BLIZKO_DATA_DIR || "/var/lib/blizko");
    if (!native.__blizkoNodeStorage) native.__blizkoNodeStorage = { root, database: new SqliteDatabase(join(root, "app.sqlite")), bucket: new FilesystemBucket(join(root, "objects")) };
    if (native.__blizkoNodeStorage.root !== root) throw new Error("Storage directory cannot change while the server is running");
    return native.__blizkoNodeStorage;
}
// Server-only webpack replacement for cloudflare:workers. Never copy trusted Sites identity into native deployments.
export function createRuntimeEnv(): Cloudflare.Env { return new Proxy({} as Cloudflare.Env, {
    get(_target, property: string | symbol) {
        if (typeof property !== "string") return undefined;
        if (property === "DB") return storage().database as unknown as D1Database;
        if (property === "BUCKET") return storage().bucket as unknown as R2Bucket;
        if (property === "RUNTIME_KIND") return "node";
        if (property === "SITES_AUTH_ENABLED") return "false";
        if (property === "CONNECTORS" || property === "ADMIN_USER_IDS") return undefined;
        return process.env[property];
    },
}); }
export const env = createRuntimeEnv();
