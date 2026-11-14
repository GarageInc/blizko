export interface TaskDraft {
    bidMessage: string;
    price: string;
    message: string;
    comment: string;
    rating: number;
}
export type TaskDrafts = Map<string, TaskDraft>;
const key = (viewer: string | null, task: string | null) =>
    JSON.stringify([viewer, task]);
export function readTaskDraft(
    store: TaskDrafts,
    viewer: string | null,
    task: string | null,
): TaskDraft {
    return (
        store.get(key(viewer, task)) || {
            bidMessage: "",
            price: "",
            message: "",
            comment: "",
            rating: 5,
        }
    );
}
export function writeTaskDraft<K extends keyof TaskDraft>(
    store: TaskDrafts,
    viewer: string | null,
    task: string | null,
    field: K,
    value: TaskDraft[K],
) {
    store.set(key(viewer, task), {
        ...readTaskDraft(store, viewer, task),
        [field]: value,
    });
}
export function clearTaskDraft(
    store: TaskDrafts,
    viewer: string | null,
    task: string | null,
) {
    store.delete(key(viewer, task));
}
