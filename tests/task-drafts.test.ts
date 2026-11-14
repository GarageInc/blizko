import { test } from "node:test";
import assert from "node:assert/strict";
import {
    readTaskDraft,
    writeTaskDraft,
    clearTaskDraft,
    type TaskDrafts,
} from "../lib/client/task-drafts.ts";
test("Back navigation retains an unsent message for the same user and task only", () => {
    const drafts: TaskDrafts = new Map();
    writeTaskDraft(
        drafts,
        "customer",
        "task-A",
        "message",
        "Private address later",
    );
    assert.equal(readTaskDraft(drafts, "customer", "task-B").message, "");
    assert.equal(readTaskDraft(drafts, null, "task-A").message, "");
    assert.equal(readTaskDraft(drafts, "other", "task-A").message, "");
    assert.equal(
        readTaskDraft(drafts, "customer", "task-A").message,
        "Private address later",
    );
});
test("explicit discard removes just that task draft and logout can clear every draft", () => {
    const drafts: TaskDrafts = new Map();
    writeTaskDraft(drafts, "pro", "task-A", "bidMessage", "I can help");
    writeTaskDraft(drafts, "pro", "task-B", "price", "0");
    clearTaskDraft(drafts, "pro", "task-A");
    assert.equal(readTaskDraft(drafts, "pro", "task-A").bidMessage, "");
    assert.equal(readTaskDraft(drafts, "pro", "task-B").price, "0");
    drafts.clear();
    assert.equal(readTaskDraft(drafts, "pro", "task-B").price, "");
});
