"use client";
import { useEffect } from "react";
import { registerServiceWorker } from "../lib/client/service-worker";
import { installController, type InstallPrompt } from "../lib/client/pwa-install";
export default function PwaSetup() {
    useEffect(() => {
        const displayMode = window.matchMedia("(display-mode: standalone)");
        const syncInstalled = () => {
            if (displayMode.matches || (navigator as Navigator & { standalone?: boolean }).standalone)
                installController.installed();
        };
        const offerInstall = (event: Event) => {
            const prompt = event as Event & InstallPrompt;
            if (typeof prompt.prompt !== "function" || !prompt.userChoice) return;
            event.preventDefault();
            installController.offer(prompt);
        };
        syncInstalled();
        displayMode.addEventListener("change", syncInstalled);
        window.addEventListener("beforeinstallprompt", offerInstall);
        window.addEventListener("appinstalled", installController.installed);
        if (
            process.env.NODE_ENV === "production" &&
            "serviceWorker" in navigator
        ) {
            registerServiceWorker().catch(() => {
                /* Installation is optional; the online app remains usable. */
            });
        }
        return () => {
            displayMode.removeEventListener("change", syncInstalled);
            window.removeEventListener("beforeinstallprompt", offerInstall);
            window.removeEventListener("appinstalled", installController.installed);
        };
    }, []);
    return null;
}
