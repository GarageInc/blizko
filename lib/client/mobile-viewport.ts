export function visibleViewport(viewport?: { height: number; offsetTop: number; scale: number }) {
    if (!viewport || !Number.isFinite(viewport.height) || viewport.height <= 0 ||
        !Number.isFinite(viewport.offsetTop) || !Number.isFinite(viewport.scale) ||
        Math.abs(viewport.scale - 1) > 0.02) return null;
    // Pinch zoom keeps the browser's own panning rather than resizing the dialog.
    return { height: Math.round(viewport.height), top: Math.max(0, Math.round(viewport.offsetTop)) };
}
