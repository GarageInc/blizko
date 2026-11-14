import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequestGate } from "../lib/client/request-gate.ts";

test("a delayed task A response cannot overwrite the selected task B", async () => {
    const gate = createRequestGate();
    let visible = "";
    let resolveA!: (value: string) => void;
    let resolveB!: (value: string) => void;
    const requestA = new Promise<string>((resolve) => {
        resolveA = resolve;
    });
    const requestB = new Promise<string>((resolve) => {
        resolveB = resolve;
    });
    const currentA = gate.begin();
    const pendingA = requestA.then((value) => {
        if (currentA()) visible = value;
    });
    const currentB = gate.begin();
    const pendingB = requestB.then((value) => {
        if (currentB()) visible = value;
    });
    resolveB("task-B");
    await pendingB;
    resolveA("task-A");
    await pendingA;
    assert.equal(visible, "task-B");
});
test("closing a task invalidates its in-flight response", () => {
    const gate = createRequestGate();
    const current = gate.begin();
    gate.invalidate();
    assert.equal(current(), false);
});
