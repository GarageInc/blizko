"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { Lang } from "../lib/client/i18n";
import { mobileWords } from "../lib/client/mobile-text";
import { installController } from "../lib/client/pwa-install";
import Modal from "./Modal";
import Icon from "./Icon";
import "./mobile-support.css";

export default function MobileInstall({ lang }: { lang: Lang }) {
    const words = mobileWords[lang];
    const state = useSyncExternalStore(installController.subscribe, installController.snapshot, () => "manual");
    const [help, setHelp] = useState(false);
    const [ios, setIos] = useState(false);
    const [message, setMessage] = useState<"accepted" | "failed" | null>(null);
    useEffect(() => {
        const dismissHelp = () => setHelp(false);
        window.addEventListener("popstate", dismissHelp);
        return () => window.removeEventListener("popstate", dismissHelp);
    }, []);
    if (state === "installed") return null;
    async function install() {
        setIos(/iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
        setMessage(null);
        if (state !== "available") { setHelp(true); return; }
        const outcome = await installController.install();
        if (outcome === "accepted") setMessage("accepted");
        if (outcome === "failed") { setMessage("failed"); setHelp(true); }
    }
    return (
        <>
            <section className="mobile-install-card">
                <span className="mobile-install-icon"><Icon name="grid" size={24} /></span>
                <div><h3>{words.title}</h3><p>{words.subtitle}</p>{message && <p role="status">{words[message]}</p>}</div>
                <button className="outline-button" disabled={state === "prompting"} onClick={() => void install()}>
                    {state === "prompting" ? words.installing : state === "available" ? words.install : words.action}
                    <Icon name="plus" size={16} />
                </button>
            </section>
            {help && <Modal title={words.helpTitle} closeLabel={words.close} onClose={() => setHelp(false)}>
                <div className="mobile-install-help"><h2>{words.helpTitle}</h2><p>{message === "failed" && <span role="status">{words.failed} </span>}{ios ? words.ios : words.browser}</p><p className="muted">{words.note}</p><button className="primary-button full" onClick={() => setHelp(false)}>{words.close}</button></div>
            </Modal>}
        </>
    );
}
