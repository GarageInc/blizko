import { test } from "node:test";
import assert from "node:assert/strict";
import { taskGuidance } from "../lib/client/task-guidance.ts";
import { uxWords } from "../lib/client/ux-text.ts";
import type { Task, User } from "../lib/server/contracts.ts";
const owner: User = {
    id: "customer",
    role: "customer",
    name: "Customer",
    avatarUrl: null,
};
const pro: User = { id: "pro", role: "pro", name: "Pro", avatarUrl: null };
const task: Task = {revision:0,
    id: "task",
    customerId: "customer",
    proId: "pro",
    invitedProId: null,
    title: "Task",
    description: "Details",
    category: "plumbing",
    lat: 55,
    lng: 37,
    area: "Area",
    budget: 0,
    status: "open",
    createdAt: "2026-11-14T00:00:00Z",
};
test("each role gets an appropriate next step, including invitations and confirmation", () => {
    for (const lang of ["ru", "en", "de"] as const) {
        const u = uxWords[lang];
        assert.equal(
            taskGuidance({ ...task, invitedProId: "pro" }, owner, false, lang),
            u.waitingInvite,
        );
        assert.equal(
            taskGuidance({ ...task, status: "assigned" }, owner, false, lang),
            u.agree,
        );
        assert.equal(
            taskGuidance({ ...task, status: "assigned" }, pro, false, lang),
            u.finish,
        );
        assert.equal(
            taskGuidance(
                { ...task, status: "completion_requested" },
                owner,
                false,
                lang,
            ),
            u.confirm,
        );
        assert.equal(
            taskGuidance({ ...task, status: "completed" }, owner, false, lang),
            u.reviewNext,
        );
        assert.equal(
            taskGuidance({ ...task, status: "completed" }, owner, true, lang),
            u.done,
        );
    }
});
