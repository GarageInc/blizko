import { test } from "node:test";
import assert from "node:assert/strict";
import { createInstallController } from "../lib/client/pwa-install.ts";
import { visibleViewport } from "../lib/client/mobile-viewport.ts";

test("install offers survive screen changes and a browser prompt is consumed only once", async () => {
    const controller = createInstallController();
    let calls = 0;
    let choose: (choice: { outcome: "dismissed" }) => void = () => {};
    const prompt = {
        prompt: async () => { calls++; },
        userChoice: new Promise<{ outcome: "dismissed" }>((resolve) => { choose = resolve; }),
    };
    controller.offer(prompt);
    assert.equal(controller.snapshot(), "available");
    const first = controller.install();
    assert.equal(controller.snapshot(), "prompting");
    assert.equal(await controller.install(), "unavailable");
    choose({ outcome: "dismissed" });
    assert.equal(await first, "dismissed");
    assert.equal(controller.snapshot(), "manual");
    assert.equal(await controller.install(), "unavailable");
    assert.equal(calls, 1);
});

test("installation completion wins over a late prompt outcome; accepted alone is not installed", async () => {
    const controller = createInstallController();
    controller.offer({ prompt: async () => {}, userChoice: Promise.resolve({ outcome: "accepted" }) });
    assert.equal(await controller.install(), "accepted");
    assert.equal(controller.snapshot(), "manual");
    let choose: (choice: { outcome: "dismissed" }) => void = () => {};
    controller.offer({ prompt: async () => {}, userChoice: new Promise((resolve) => { choose = resolve; }) });
    const pending = controller.install();
    controller.installed();
    choose({ outcome: "dismissed" });
    await pending;
    assert.equal(controller.snapshot(), "installed");
});

test("prompt failure restores usable manual installation and unsubscribed screens stop receiving changes", async () => {
    const controller = createInstallController();
    let updates = 0;
    const unsubscribe = controller.subscribe(() => updates++);
    controller.offer({ prompt: async () => { throw new Error("not permitted"); }, userChoice: Promise.resolve({ outcome: "dismissed" }) });
    assert.equal(await controller.install(), "failed");
    assert.equal(controller.snapshot(), "manual");
    assert.ok(updates >= 2);
    unsubscribe();
    const before = updates;
    controller.installed();
    assert.equal(updates, before);
});

test("modal viewport follows the keyboard but preserves pinch zoom and invalid-metric fallback", () => {
    assert.deepEqual(visibleViewport({ height: 420, offsetTop: 35, scale: 1 }), { height: 420, top: 35 });
    assert.equal(visibleViewport({ height: 400, offsetTop: 0, scale: 2 }), null);
    assert.equal(visibleViewport({ height: NaN, offsetTop: 0, scale: 1 }), null);
    assert.equal(visibleViewport(undefined), null);
    assert.deepEqual(visibleViewport({ height: 900, offsetTop: -5, scale: 1 }), { height: 900, top: 0 });
});
