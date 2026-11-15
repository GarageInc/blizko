export interface InstallPrompt {
    prompt(): Promise<unknown>;
    userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}
export type InstallState = "manual" | "available" | "prompting" | "installed";
export function createInstallController() {
    let state: InstallState = "manual";
    let pending: InstallPrompt | null = null;
    const listeners = new Set<() => void>();
    const snapshot = () => state;
    const update = (next: InstallState) => {
        state = next;
        for (const listener of listeners) listener();
    };
    return {
        snapshot,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        offer(prompt: InstallPrompt) {
            if (state === "installed" || state === "prompting") return;
            pending = prompt;
            update("available");
        },
        installed() {
            pending = null;
            update("installed");
        },
        async install(): Promise<"accepted" | "dismissed" | "unavailable" | "failed"> {
            if (!pending || state !== "available") return "unavailable";
            const prompt = pending;
            pending = null; // Browser installation events may only be used once.
            update("prompting");
            try {
                await prompt.prompt();
                const choice = await prompt.userChoice;
                return choice.outcome;
            } catch {
                return "failed";
            } finally {
                if (snapshot() === "prompting") update("manual");
            }
        },
    };
}
// Updated only by browser events after hydration; contains no account or session data.
export const installController = createInstallController();
