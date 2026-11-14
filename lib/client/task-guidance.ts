import type { Task, User } from "../server/contracts";
import type { Lang } from "./i18n.ts";
import { uxWords } from "./ux-text.ts";
export function taskGuidance(
    task: Task,
    user: User | null,
    hasReview: boolean,
    lang: Lang,
) {
    const u = uxWords[lang],
        owner = task.customerId === user?.id;
    if (task.status === "open")
        return owner
            ? task.invitedProId
                ? u.waitingInvite
                : u.waiting
            : u.offerHelp;
    if (task.status === "assigned") return owner ? u.agree : u.finish;
    if (task.status === "completion_requested")
        return owner ? u.confirm : u.waitConfirm;
    if (task.status === "completed")
        return owner && !hasReview ? u.reviewNext : u.done;
    return task.status === "disputed" ? u.stopped : u.cancelled;
}
