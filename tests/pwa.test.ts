import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
function worker() {
    const handlers: Record<string, (event: any) => void> = {};
    const cached: string[] = [];
    const offline = new Response("offline explanation");
    runInNewContext(
        readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"),
        {
            self: {
                location: { origin: "https://blizko.test" },
                addEventListener: (
                    name: string,
                    handler: (event: any) => void,
                ) => {
                    handlers[name] = handler;
                },
            },
            URL,
            caches: {
                open: async () => ({
                    addAll: async (paths: string[]) => {
                        cached.push(...paths);
                    },
                }),
                keys: async () => [],
                match: async () => offline,
            },
            fetch: async () => {
                throw new Error("offline");
            },
        },
    );
    return { handlers, cached };
}
test("PWA install caches only public offline assets, never signed-in pages or APIs", async () => {
    const { handlers, cached } = worker();
    let pending: Promise<unknown> | undefined;
    handlers.install({
        waitUntil: (promise: Promise<unknown>) => {
            pending = promise;
        },
    });
    await pending;
    assert.deepEqual(cached, ["/offline.html", "/icons/icon-192.png"]);
});
test("offline fallback intercepts navigations only; API/auth and writes stay untouched", async () => {
    const { handlers } = worker();
    let response: Promise<Response> | undefined;
    const invoke = (
        path: string,
        mode: string,
        method = "GET",
    ): Promise<Response> | undefined => {
        response = undefined;
        handlers.fetch({
            request: { url: `https://blizko.test${path}`, mode, method },
            respondWith: (value: Promise<Response>) => {
                response = value;
            },
        });
        return response;
    };
    assert.equal(invoke("/api/tasks", "navigate"), undefined);
    assert.equal(invoke("/auth/google/callback", "navigate"), undefined);
    assert.equal(invoke("/api/tasks", "cors", "POST"), undefined);
    const result = invoke("/", "navigate");
    assert.ok(result);
    assert.equal(await (await result).text(), "offline explanation");
});
