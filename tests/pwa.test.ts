import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
interface WorkerEvents {
    install: { waitUntil(promise: Promise<unknown>): void };
    activate: { waitUntil(promise: Promise<unknown>): void };
    fetch: { request: { url: string; mode: string; method: string }; respondWith(value: Promise<Response>): void };
    notificationclick: { notification: { data: { url: string }; close(): void }; waitUntil(promise: Promise<unknown>): void };
}
type WorkerHandlers = { [K in keyof WorkerEvents]: (event: WorkerEvents[K]) => void };
function captureHandlers(handlers: Partial<WorkerHandlers>) {
    return <K extends keyof WorkerEvents>(name: K, handler: WorkerHandlers[K]) => {
        handlers[name] = handler;
    };
}
function worker() {
    const handlers: Partial<WorkerHandlers> = {};
    const cached: string[] = [];
    const offline = new Response("offline explanation");
    runInNewContext(
        readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"),
        {
            self: {
                location: { origin: "https://blizko.test" },
                addEventListener: captureHandlers(handlers),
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
    assert.ok(handlers.install);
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
        assert.ok(handlers.fetch);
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

test('push click messages an existing app without reloading; missing receiver opens a separate window',async()=>{
    for(const acknowledge of [true,false]){
        const handlers:Partial<WorkerHandlers>={};let focused=0,opened=0,posted=0;
        let deadline:(()=>void)|undefined;
        // Control delivery/deadline explicitly; a 30ms wall-clock timer races
        // Node's MessageChannel under a parallel build or a resumed laptop.
        class TestChannel {
            port1={onmessage:undefined as ((event:{data:unknown})=>void)|undefined,close(){}};
            port2={postMessage:(data:unknown)=>this.port1.onmessage?.({data}),close(){}};
        }
        runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),{
            self:{location:{origin:'https://blizko.test'},addEventListener:captureHandlers(handlers)},URL,MessageChannel:TestChannel,
            setTimeout:(fn:()=>void)=>{deadline=fn;return 1;},clearTimeout:()=>{deadline=undefined;},
            clients:{matchAll:async()=>[{url:'https://blizko.test/',visibilityState:'visible',navigate:()=>{throw new Error('must preserve editing client');},focus:async()=>{focused++;},postMessage:(data:{type:string;path:string},ports:MessagePort[])=>{posted++;assert.equal(data.type,'BLIZKO_OPEN_TASK');if(acknowledge)ports[0].postMessage({handled:true});}}],openWindow:async()=>{opened++;}}
        });
        let pending:Promise<unknown>|undefined;
        assert.ok(handlers.notificationclick);
        handlers.notificationclick({notification:{data:{url:'/?tab=mine&task=task123'},close(){}},waitUntil:(p:Promise<unknown>)=>{pending=p;}});
        await Promise.resolve();if(!acknowledge){assert.ok(deadline);deadline();}await pending;
        assert.equal(posted,1);assert.equal(focused,acknowledge?1:0);assert.equal(opened,acknowledge?0:1);
    }
});
