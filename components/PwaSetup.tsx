"use client";
import { useEffect } from "react";
export default function PwaSetup() {
    useEffect(() => {
        if (
            process.env.NODE_ENV === "production" &&
            "serviceWorker" in navigator
        ) {
            navigator.serviceWorker.register("/sw.js").catch(() => {
                /* Installation is optional; the online app remains usable. */
            });
        }
    }, []);
    return null;
}
