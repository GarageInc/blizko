// Each screen owns a gate. A late response may update the screen only while
// its request is still the latest one; closing the screen invalidates it.
export function createRequestGate() {
    let generation = 0;
    return {
        begin() {
            const requestGeneration = ++generation;
            return () => requestGeneration === generation;
        },
        invalidate() {
            generation++;
        },
    };
}
