"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { User } from "../lib/server/contracts";
import type { Lang } from "../lib/client/i18n";
import { api, ApiError } from "../lib/client/api";
import { chatWords, chatEventText, type ChatThread } from "../lib/client/chat-text";
import Icon from "./Icon";
import "./chat.css";

interface Props { lang: Lang; user: User; onOpen: (taskId: string, proId: string) => void }
export default function ChatInbox(props: Props) {
    return <InboxSession key={props.user.id} {...props} />;
}
function InboxSession({ lang, user, onOpen }: Props) {
    const w = chatWords[lang];
    const [threads, setThreads] = useState<ChatThread[]>([]);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [online, setOnline] = useState(true);
    const refresh = useRef<() => void>(() => {});
    useEffect(() => {
        let alive = true;
        let request: AbortController | null = null;
        async function load() {
            if (!alive || document.visibilityState !== "visible" || !navigator.onLine || request) return;
            const controller = new AbortController();
            request = controller;
            try {
                const result = await api<{ threads: ChatThread[] }>("/chats", { signal: controller.signal, cache: "no-store" });
                if (alive && !controller.signal.aborted) { setThreads(result.threads); setFailed(false); }
            } catch (error) {
                if (alive && !controller.signal.aborted) {
                    if (error instanceof ApiError && ["AUTH_REQUIRED", "FORBIDDEN", "NOT_FOUND"].includes(error.code)) setThreads([]);
                    setFailed(true);
                }
            } finally {
                if (alive) setLoading(false);
                if (request === controller) request = null;
            }
        }
        function sync() {
            setOnline(navigator.onLine);
            if (navigator.onLine && document.visibilityState === "visible") void load();
            else { request?.abort(); request = null; }
        }
        refresh.current = () => void load();
        sync();
        const timer = window.setInterval(() => void load(), 15000);
        document.addEventListener("visibilitychange", sync);
        window.addEventListener("online", sync);
        window.addEventListener("offline", sync);
        return () => {
            alive = false;
            request?.abort();
            clearInterval(timer);
            document.removeEventListener("visibilitychange", sync);
            window.removeEventListener("online", sync);
            window.removeEventListener("offline", sync);
        };
    }, [user.id]);
    const unread = threads.reduce((sum, thread) => sum + thread.unread, 0);
    return <section className="bz-inbox" aria-label={w.inbox}>
        <header className="bz-inbox-heading">
            <div><p className="bz-chat-eyebrow">BLIZKO</p><h2>{w.inbox}{unread > 0 && <span className="bz-unread" aria-label={`${unread} ${w.unread}`}>{unread > 99 ? "99+" : unread}</span>}</h2><p>{w.inboxHint}</p></div>
            <button type="button" className="bz-icon-button" onClick={() => refresh.current()} aria-label={w.reload} disabled={!online}><Icon name="refresh" size={20} /></button>
        </header>
        {!online && <p className="bz-chat-notice" role="status">{w.offline}</p>}
        {failed && <div className="bz-chat-error" role="alert"><span>{w.loadError}</span><button type="button" onClick={() => refresh.current()} disabled={!online}>{w.retry}</button></div>}
        {loading && online ? <p className="bz-chat-empty" role="status">{w.loading}</p> : !threads.length ? <div className="bz-chat-empty"><span className="bz-empty-icon"><Icon name="message" size={28} /></span><h3>{w.emptyInbox}</h3><p>{w.emptyInboxHint}</p></div> : <ul className="bz-thread-list">
            {threads.map((thread) => <li key={`${thread.taskId}:${thread.proId}`}>
                <button type="button" className="bz-thread" onClick={() => onOpen(thread.taskId, thread.proId)}>
                    <span className="bz-chat-avatar" aria-hidden="true">{thread.peer.avatarUrl ? <Image unoptimized src={thread.peer.avatarUrl} alt="" width={48} height={48} loading="lazy" referrerPolicy="no-referrer" /> : thread.peer.name.trim().slice(0, 1).toLocaleUpperCase(lang)}</span>
                    <span className="bz-thread-copy"><strong>{thread.peer.name}</strong><span className="bz-thread-task">{thread.title}</span><span className="bz-thread-preview">{thread.lastMessage?.senderId === user.id ? `${w.you}: ` : ""}{thread.lastMessage ? chatEventText(thread.lastMessage.kind,lang) || thread.lastMessage.body || w.attachmentOnly : w.noMessages}</span></span>
                    <span className="bz-thread-side">{thread.lastMessage && <time dateTime={thread.lastMessage.createdAt}>{new Date(thread.lastMessage.createdAt).toLocaleDateString(lang, { day: "numeric", month: "short" })}</time>}{thread.unread > 0 && <span className="bz-unread" aria-label={`${thread.unread} ${w.unread}`}>{thread.unread > 99 ? "99+" : thread.unread}</span>}{thread.status === "cancelled" && <span className="bz-thread-closed">{w.closed}</span>}</span>
                </button>
            </li>)}
        </ul>}
    </section>;
}
