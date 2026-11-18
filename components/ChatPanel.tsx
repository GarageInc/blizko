"use client";
import Image from "next/image";
import { useEffectEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { User } from "../lib/server/contracts";
import type { Lang } from "../lib/client/i18n";
import { api, ApiError, isUncertain } from "../lib/client/api";
import { chatWords, chatEventText, chatErrorText, type ChatAttachment, type ChatDetail, type ChatMessage, type ChatQuote, type ChatDraft, type ChatDraftUpload, type ChatOutgoing } from "../lib/client/chat-text";
import {webAnalytics} from '../lib/client/analytics';
import Icon from "./Icon";
import {useServerDraft} from "../lib/client/use-server-draft";
import "./chat.css";

interface Props { lang: Lang; user: User; taskId: string; proId: string; onChanged?: () => void; onDraftChange?: () => void; drafts?: Map<string, ChatDraft> }
type Upload = ChatDraftUpload;
type Outgoing = ChatOutgoing;
const fileTypes = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
const mergeMessages = (previous: ChatMessage[], next: ChatMessage[]) => [...new Map([...previous, ...next].map((message) => [message.id, message])).values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
function localDateInput(iso: string) {
    const date = new Date(iso);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
const denied = (error: unknown) => error instanceof ApiError && ["AUTH_REQUIRED", "FORBIDDEN", "NOT_FOUND"].includes(error.code);

export default function ChatPanel(props: Props) {
    return <ChatSession key={JSON.stringify([props.user.id, props.taskId, props.proId])} {...props} />;
}
function ChatSession({ lang, user, taskId, proId, onChanged, onDraftChange, drafts }: Props) {
    const w = chatWords[lang];
    const draftKey = JSON.stringify([user.id, taskId, proId]);
    const saved = useRef(drafts?.get(draftKey)).current;
    const path = `/chats/${encodeURIComponent(taskId)}/${encodeURIComponent(proId)}`;
    const [detail, setDetail] = useState<ChatDetail | null>(null);
    const conversationReady=Boolean(detail);
    useEffect(()=>{if(conversationReady)webAnalytics.emit('conversation_opened','succeeded');},[conversationReady]);
    const detailRef = useRef(detail);
    detailRef.current = detail;
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [online, setOnline] = useState(true);
    const [body, setBody] = useState(saved?.body || "");
    const [uploads, setUploads] = useState<Upload[]>(() => (saved?.uploads || []).map((file) => file.state === "uploading" ? { ...file, state: "error" } : file));
    const uploadsRef = useRef(uploads);
    uploadsRef.current = uploads;
    const [fileError, setFileError] = useState("");
    const [sending, setSending] = useState(false);
    const [sendFailed, setSendFailed] = useState(Boolean(saved?.pendingSend));
    const [sendErrorCode, setSendErrorCode] = useState(saved?.pendingSend ? "NETWORK_ERROR" : "");
    const pendingSend = useRef<Outgoing | null>(saved?.pendingSend || null);
    const sendBusy = useRef(false);
    const [olderLoading, setOlderLoading] = useState(false);
    const olderBusy = useRef(false);
    const olderLoaded = useRef(false);
    const [jump, setJump] = useState(false);
    const [showQuote, setShowQuote] = useState(Boolean(saved?.quote));
    const [quoteDraft,setQuoteDraft]=useState<Record<string,string>>(saved?.quote || {});
    const pendingQuote=useRef(saved?.pendingQuote || null);
    const [quoteBusy, setQuoteBusy] = useState(false);
    const quoteBusyRef = useRef(false);
    const [actionError, setActionError] = useState("");
    const list = useRef<HTMLDivElement>(null);
    const historyEnd = useRef<HTMLSpanElement>(null);
    const endVisible = useRef(false);
    const fileInput = useRef<HTMLInputElement>(null);
    const stickToBottom = useRef(true);
    const previousLast = useRef<string | null>(null);
    const historyAnchor = useRef<{ top: number; height: number } | null>(null);
    const alive = useRef(false);
    const requests = useRef(new Set<AbortController>());
    const uploadRequests = useRef(new Map<string, AbortController>());
    const refresh = useRef<(force?: boolean) => Promise<void>>(async () => {});
    const changed = useRef(onChanged);
    changed.current = onChanged;
    const lastRead = useRef<string | null>(null);
    const reading = useRef(false);
    const serverDraft=useServerDraft(user.id,`chat:${taskId}:${proId}`,body||uploads.length||pendingSend.current||Object.keys(quoteDraft).length||pendingQuote.current?{
        body,uploads:uploads.filter(u=>u.state==='ready'&&u.attachment).map(u=>({key:u.key,attachment:u.attachment,name:u.file.name,type:u.file.type})),pendingSend:pendingSend.current,quote:quoteDraft,pendingQuote:pendingQuote.current
    }:null,value=>{
        if(typeof value.body==='string')setBody(value.body.slice(0,4000));
        if(value.quote&&typeof value.quote==='object'&&!Array.isArray(value.quote)){setQuoteDraft(value.quote as Record<string,string>);setShowQuote(Object.keys(value.quote).length>0);}
        if(value.pendingSend&&typeof value.pendingSend==='object'){pendingSend.current=value.pendingSend as Outgoing;setSendFailed(true);}
        if(value.pendingQuote&&typeof value.pendingQuote==='object'){pendingQuote.current=value.pendingQuote as NonNullable<ChatDraft['pendingQuote']>;setActionError(w.actionError);}
        if(Array.isArray(value.uploads))setUploads(value.uploads.filter(u=>u&&typeof u==='object'&&u.attachment&&typeof u.name==='string').slice(0,4).map(u=>({key:u.key,file:new File([],u.name,{type:u.type}),state:'ready' as const,attachment:u.attachment})));
    },Boolean(saved));
    useEffect(() => {
        if (!drafts) return;
        if (body || uploads.length || pendingSend.current || Object.keys(quoteDraft).length || pendingQuote.current) drafts.set(draftKey, { body, uploads, pendingSend: pendingSend.current,quote:Object.keys(quoteDraft).length?quoteDraft:undefined,pendingQuote:pendingQuote.current });
        else drafts.delete(draftKey);
        onDraftChange?.();
    }, [body, uploads, sending, sendFailed, drafts, draftKey,quoteDraft,quoteBusy,onDraftChange]);
    const readVisible = useEffectEvent(() => markRead());
    useEffect(() => {
        const end = historyEnd.current;
        if (!end) return;
        const observer = new IntersectionObserver(([entry]) => {
            endVisible.current = entry.isIntersecting;
            if (entry.isIntersecting) void readVisible();
        }, { threshold: 1 });
        observer.observe(end);
        return () => observer.disconnect();
    }, []);

    function controller() {
        const next = new AbortController();
        requests.current.add(next);
        return next;
    }
    useEffect(() => {
        alive.current = true;
        let current: AbortController | null = null;
        async function load(force = false) {
            if (!alive.current || !navigator.onLine || document.visibilityState !== "visible") return;
            if (current && !force) return;
            current?.abort();
            const request = controller();
            current = request;
            try {
                const result = await api<ChatDetail>(path, { signal: request.signal, cache: "no-store" });
                if (!alive.current || request.signal.aborted) return;
                setDetail((previous) => ({ ...result, messages: mergeMessages(previous?.messages || [], result.messages), hasMore: olderLoaded.current && previous ? previous.hasMore : result.hasMore }));
                setLoadError(false);
            } catch (error) {
                if (!alive.current || request.signal.aborted) return;
                if (denied(error)) setDetail(null);
                setLoadError(true);
            } finally {
                requests.current.delete(request);
                if (current === request) current = null;
                if (alive.current) setLoading(false);
            }
        }
        function sync() {
            setOnline(navigator.onLine);
            if (navigator.onLine && document.visibilityState === "visible") void load();
            else { current?.abort(); current = null; }
        }
        refresh.current = load;
        sync();
        const timer = window.setInterval(() => void load(), 12000);
        document.addEventListener("visibilitychange", sync);
        window.addEventListener("online", sync);
        window.addEventListener("offline", sync);
        const activeRequests = requests.current;
        return () => {
            alive.current = false;
            activeRequests.forEach((request) => request.abort());
            activeRequests.clear();
            clearInterval(timer);
            document.removeEventListener("visibilitychange", sync);
            window.removeEventListener("online", sync);
            window.removeEventListener("offline", sync);
        };
    }, [path]);

    async function markRead() {
        const message = detailRef.current?.messages.at(-1);
        if (!endVisible.current || !message || reading.current || lastRead.current === message.id || !stickToBottom.current || !navigator.onLine || document.visibilityState !== "visible") return;
        reading.current = true;
        const request = controller();
        try {
            await api(`${path}/read`, { method: "POST", body: JSON.stringify({ messageId: message.id }), signal: request.signal });
            if (alive.current && !request.signal.aborted) { lastRead.current = message.id; window.dispatchEvent(new Event("blizko:notifications-read")); changed.current?.(); }
        } catch { /* The next visible refresh retries the unread cursor. */ }
        finally { requests.current.delete(request); reading.current = false; }
    }
    useLayoutEffect(() => {
        const area = list.current;
        if (!area || !detail) return;
        if (historyAnchor.current) {
            area.scrollTop = historyAnchor.current.top + area.scrollHeight - historyAnchor.current.height;
            historyAnchor.current = null;
        } else if (stickToBottom.current) {
            area.scrollTop = area.scrollHeight;
            setJump(false);
        } else if (previousLast.current && previousLast.current !== detail.messages.at(-1)?.id) setJump(true);
        previousLast.current = detail.messages.at(-1)?.id || null;
        void readVisible();
    }, [detail]);

    async function loadOlder() {
        const first = detailRef.current?.messages[0];
        if (!first || olderBusy.current || !navigator.onLine) return;
        olderBusy.current = true;
        setOlderLoading(true);
        const request = controller();
        try {
            const result = await api<ChatDetail>(`${path}?before=${encodeURIComponent(first.id)}`, { signal: request.signal, cache: "no-store" });
            if (!alive.current || request.signal.aborted) return;
            if (list.current) historyAnchor.current = { top: list.current.scrollTop, height: list.current.scrollHeight };
            olderLoaded.current = true;
            stickToBottom.current = false;
            setDetail((previous) => previous && ({ ...previous, messages: mergeMessages(result.messages, previous.messages), hasMore: result.hasMore }));
            setLoadError(false);
        } catch (error) {
            if (alive.current && !request.signal.aborted) { if (denied(error)) setDetail(null); setLoadError(true); }
        } finally {
            requests.current.delete(request);
            olderBusy.current = false;
            if (alive.current) setOlderLoading(false);
        }
    }
    async function upload(item: Upload) {
        if (uploadRequests.current.has(item.key) || !navigator.onLine) return;
        const request = controller();
        uploadRequests.current.set(item.key, request);
        setUploads((current) => current.map((file) => file.key === item.key ? { ...file, state: "uploading" } : file));
        try {
            const response = await fetch(`/api${path}/attachments`, {
                method: "POST", body: item.file, credentials: "same-origin", cache: "no-store", signal: request.signal,
                headers: { "Content-Type": item.file.type, "X-File-Name": encodeURIComponent(item.file.name), "X-Client-Id":item.key },
            });
            if (!response.ok) {
                const failure = await response.json().catch(() => null) as { error?: { code?: string } } | null;
                throw new ApiError(failure?.error?.code || "UPLOAD_FAILED");
            }
            const result = await response.json() as { attachment: ChatAttachment };
            if (alive.current && !request.signal.aborted) setUploads((current) => current.map((file) => file.key === item.key ? { ...file, state: "ready", attachment: result.attachment } : file));
        } catch (error) {
            if (alive.current && !request.signal.aborted) setUploads((current) => current.map((file) => file.key === item.key ? { ...file, state: "error", error: error instanceof ApiError ? error.code : "NETWORK_ERROR" } : file));
        } finally { requests.current.delete(request); uploadRequests.current.delete(item.key); }
    }
    function chooseFiles(selected: FileList | null) {
        if (!selected || sendBusy.current || pendingSend.current) return;
        setFileError("");
        const candidates = Array.from(selected);
        if (uploadsRef.current.length + candidates.length > 4) { setFileError(w.tooMany); return; }
        if (candidates.some((file) => !fileTypes.has(file.type) || file.size > 8 * 1024 * 1024 || file.size === 0)) { setFileError(w.invalidFile); return; }
        const next: Upload[] = candidates.map((file) => ({ key: crypto.randomUUID(), file, state: navigator.onLine ? "uploading" : "error" }));
        uploadsRef.current = [...uploadsRef.current, ...next];
        setUploads(uploadsRef.current);
        next.forEach((file) => void upload(file));
    }
    async function send() {
        if (sendBusy.current || !navigator.onLine || !detailRef.current?.canWrite) return;
        if (!pendingSend.current) {
            if ((!body.trim() && !uploads.length) || uploads.some((file) => file.state !== "ready" || !file.attachment)) return;
            pendingSend.current = { clientId: crypto.randomUUID(), body: body.trim(), attachmentIds: uploads.flatMap((file) => file.attachment ? [file.attachment.id] : []) };
        }
        sendBusy.current = true;
        drafts?.set(draftKey, { body, uploads: uploadsRef.current, pendingSend: pendingSend.current });
        setSending(true);
        setSendFailed(false);
        setSendErrorCode("");
        const request = controller();
        try {
            const result = await api<{ message: ChatMessage }>(`${path}/messages`, { method: "POST", body: JSON.stringify(pendingSend.current), signal: request.signal });
            if (!alive.current || request.signal.aborted) return;
            pendingSend.current = null;
            drafts?.delete(draftKey);
            setBody("");
            setUploads([]);
            uploadsRef.current = [];
            stickToBottom.current = true;
            setDetail((previous) => previous && ({ ...previous, messages: mergeMessages(previous.messages, [result.message]) }));
            changed.current?.();
            void refresh.current(true);
        } catch (error) {
            if (alive.current && !request.signal.aborted) {
                const code = error instanceof ApiError ? error.code : "NETWORK_ERROR";
                const rejected = ["MESSAGE_NOT_SENT", "INVALID_INPUT", "INVALID_STATE"].includes(code);
                if (rejected) pendingSend.current = null;
                setSendFailed(!rejected);
                setSendErrorCode(code);
                if (denied(error) || code === "INVALID_STATE") void refresh.current(true);
            }
        } finally {
            requests.current.delete(request);
            sendBusy.current = false;
            if (alive.current) setSending(false);
        }
    }
    async function quoteAction(endpoint: string, payload: Record<string,unknown>) {
        if (quoteBusyRef.current || !navigator.onLine) return false;
        if(pendingQuote.current && pendingQuote.current.endpoint!==endpoint){setActionError(w.actionError);return false;}
        quoteBusyRef.current = true;
        setQuoteBusy(true);
        setActionError("");
        const request = controller();
        try {
            if(!pendingQuote.current) pendingQuote.current={endpoint,payload:{...payload,clientId:crypto.randomUUID()}};
            await api(pendingQuote.current.endpoint, { method: "POST", body: JSON.stringify(pendingQuote.current.payload), signal: request.signal });
            pendingQuote.current=null;
            if (!alive.current || request.signal.aborted) return false;
            await refresh.current(true);
            changed.current?.();
            return true;
        } catch (error) {
            if(error instanceof ApiError && !isUncertain(error)) {pendingQuote.current=null;void refresh.current(true);}
            if (alive.current && !request.signal.aborted) { setActionError(chatErrorText(error instanceof ApiError ? error.code : "", lang, w.actionError)); if (denied(error)) void refresh.current(true); }
            return false;
        } finally {
            requests.current.delete(request);
            quoteBusyRef.current = false;
            if (alive.current) setQuoteBusy(false);
        }
    }
    const events = detail ? [
        ...detail.messages.map((message) => ({ kind: "message" as const, id: message.id, at: message.createdAt, message })),
        ...detail.quotes.map((quote) => ({ kind: "quote" as const, id: quote.id, at: quote.createdAt, quote })),
    ].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)) : [];
    const draftLocked = sending || sendFailed || serverDraft.status==='loading';
    return <section className="bz-chat" aria-label={w.private}>
        {serverDraft.status==='loading'&&<p role="status">{w.loading}</p>}
        {(serverDraft.status==='error'||serverDraft.status==='conflict')&&<p role="alert" className="bz-chat-error">{lang==='ru'?(serverDraft.status==='conflict'?'Черновик изменён в другой вкладке. Скопируйте текст перед обновлением.':'Черновик пока не сохранён. Проверьте подключение.') :lang==='de'?'Entwurf nicht gespeichert. Verbindung oder andere Tabs prüfen.':'Draft not saved. Check your connection or other tabs.'}{serverDraft.status==='error'&&<button type="button" onClick={serverDraft.retry}>{w.retry}</button>}</p>}

        <header className="bz-chat-header">
            <span className="bz-chat-avatar" aria-hidden="true">{detail?.peer.avatarUrl ? <Image unoptimized src={detail.peer.avatarUrl} alt="" width={44} height={44} referrerPolicy="no-referrer" /> : <Icon name="message" size={23} />}</span>
            <div><p className="bz-chat-eyebrow"><Icon name="shield" size={12} />{w.private}</p><h3>{detail?.peer.name || w.loading}</h3>{detail && <p className="bz-chat-task">{detail.task.title}</p>}</div>
            <button className="bz-icon-button" type="button" onClick={() => void refresh.current()} disabled={!online} aria-label={w.reload}><Icon name="refresh" size={19} /></button>
        </header>
        {!online && <p className="bz-chat-notice" role="status">{w.offline}</p>}
        {loadError && <div className="bz-chat-error" role="alert"><span>{w.loadError}</span><button type="button" onClick={() => void refresh.current()} disabled={!online}>{w.retry}</button></div>}
        {actionError && <div className="bz-chat-error" role="alert">{actionError}{pendingQuote.current && <button type="button" disabled={quoteBusy||!online} onClick={()=>{const pending=pendingQuote.current;if(pending)void quoteAction(pending.endpoint,pending.payload);}}>{w.retry}</button>}</div>}
        <div className="bz-chat-history" ref={list} role="log" aria-label={w.inbox} aria-live={olderLoading ? "off" : "polite"} aria-relevant="additions text" tabIndex={0} onScroll={() => {
            const area = list.current;
            if (!area) return;
            stickToBottom.current = area.scrollHeight - area.scrollTop - area.clientHeight < 40;
            if (stickToBottom.current) { setJump(false); void markRead(); }
        }}>
            {loading && online && <p className="bz-chat-empty" role="status">{w.loading}</p>}
            {detail?.hasMore && <button type="button" className="bz-load-older" disabled={olderLoading || !online} onClick={() => void loadOlder()}>{olderLoading ? w.loading : w.older}</button>}
            {!loading && detail && !events.length && <div className="bz-chat-empty"><span className="bz-empty-icon"><Icon name="message" size={27} /></span><h4>{w.noMessages}</h4><p>{w.noMessagesHint}</p></div>}
            {events.map((event, index) => {
                const day = new Date(event.at).toLocaleDateString(lang, { day: "numeric", month: "long" });
                const showDay = index === 0 || new Date(events[index - 1].at).toDateString() !== new Date(event.at).toDateString();
                return <div key={`${event.kind}:${event.id}`} className="bz-chat-event">
                    {showDay && <div className="bz-chat-day"><time dateTime={event.at}>{day}</time></div>}
                    {event.kind === "message" ? <article className={`bz-bubble ${event.message.senderId === user.id ? "bz-own" : ""}`}>
                        <span className="bz-message-author">{event.message.senderId === user.id ? w.you : event.message.senderName}</span>
                        {event.message.attachments.length > 0 && <div className="bz-attachments">{event.message.attachments.map((attachment) => <Attachment key={attachment.id} attachment={attachment} lang={lang} />)}</div>}
                        {(event.message.kind || event.message.body) && <p>{chatEventText(event.message.kind,lang) || event.message.body}</p>}
                        <time dateTime={event.at}>{new Date(event.at).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" })}</time>
                    </article> : <QuoteCard quote={event.quote} lang={lang} accepted={detail?.acceptedQuoteId === event.quote.id} canAccept={Boolean(detail?.canAccept && event.quote.proId !== user.id)} busy={quoteBusy || !online} onAccept={() => void quoteAction(`${path}/quotes/${encodeURIComponent(event.quote.id)}/accept`, {expectedQuoteId:detail?.acceptedQuoteId ?? null})} />}
                </div>;
            })}
            <span ref={historyEnd} className="bz-history-end" aria-hidden="true" />
        </div>
        {jump && <button className="bz-new-messages" type="button" onClick={() => {
            stickToBottom.current = true;
            if (list.current) list.current.scrollTop = list.current.scrollHeight;
            setJump(false);
            void markRead();
        }}>{w.newMessages}<Icon name="arrow" size={16} /></button>}
        {detail?.visit && <div className="bz-visit-window"><Icon name="clock" size={17} /><div><strong>{w.visitWindow}</strong><p>{new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).formatRange(new Date(detail.visit.startsAt), new Date(detail.visit.endsAt))}</p></div></div>}
        {detail?.canQuote && <div className="bz-quote-tools"><button type="button" className="bz-quote-toggle" aria-expanded={showQuote} disabled={serverDraft.status==='loading'} onClick={() => setShowQuote((open) => !open)}><Icon name={showQuote ? "close" : "plus"} size={18} />{showQuote ? w.closeQuote : w.newQuote}</button></div>}
        {showQuote && detail?.canQuote && <form className="bz-quote-form" onChange={event=>setQuoteDraft(Object.fromEntries(new FormData(event.currentTarget)) as Record<string,string>)} onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const fields = new FormData(form);
            const labor = Number(fields.get("labor")), materials = Number(fields.get("materials")), travel = Number(fields.get("travel"));
            const appointment = new Date(String(fields.get("appointment")));
            const scope = String(fields.get("scope") || "").trim();
            if (scope.length < 5 || !Number.isFinite(appointment.getTime()) || appointment.getTime() <= Date.now() || appointment.getTime() > Date.now() + 90 * 86400000 || [labor, materials, travel].some((amount) => !Number.isInteger(amount) || amount < 0 || amount > 10000000)) { setActionError(chatErrorText("INVALID_INPUT", lang, w.quoteInvalid)); return; }
            if (await quoteAction(`${path}/quotes`, { labor, materials, travel, scope, appointmentAt: appointment.toISOString() })) { setShowQuote(false); setQuoteDraft({}); stickToBottom.current = true; }
        }}>
            <label>{w.scope}<textarea name="scope" defaultValue={quoteDraft.scope} required minLength={5} maxLength={2000} placeholder={w.scopeHint} rows={2} readOnly={Boolean(pendingQuote.current)} disabled={quoteBusy} /></label>
            <div className="bz-quote-inputs">{(["labor", "materials", "travel"] as const).map((field) => <label key={field}>{w[field]} · ₽<input name={field} type="number" inputMode="numeric" required min={0} max={10000000} step={1} defaultValue={quoteDraft[field] ?? (field === "travel" ? detail.visit?.sharedPrice || 0 : 0)} readOnly={Boolean(pendingQuote.current)} disabled={quoteBusy} /></label>)}</div>
            <label>{w.appointment}<input name="appointment" type="datetime-local" required defaultValue={quoteDraft.appointment ?? (detail.visit ? localDateInput(detail.visit.startsAt) : undefined)} min={detail.visit ? localDateInput(detail.visit.startsAt) : undefined} max={detail.visit ? localDateInput(detail.visit.endsAt) : undefined} readOnly={Boolean(pendingQuote.current)} disabled={quoteBusy} /></label>
            <p>{w.quoteHelp}</p><button type="submit" className="bz-chat-primary" disabled={quoteBusy || !online}>{quoteBusy ? w.sending : w.propose}<Icon name="arrow" size={17} /></button>
        </form>}
        {detail?.canWrite ? <form className="bz-composer" onSubmit={(event) => { event.preventDefault(); void send(); }}>
            {uploads.length > 0 && <ul className="bz-upload-list">{uploads.map((item) => <li key={item.key}>
                <Icon name="bag" size={20} /><div><strong>{item.file.name}</strong><span role="status">{item.state === "ready" ? w.uploaded : item.state === "uploading" ? w.uploading : chatErrorText(item.error || "", lang, w.uploadError)}</span></div>
                {item.state === "error" && <button type="button" className="bz-icon-button" disabled={!online || draftLocked} onClick={() => void upload(item)} aria-label={`${w.retry}: ${item.file.name}`}><Icon name="refresh" size={18} /></button>}
                <button type="button" className="bz-icon-button" disabled={draftLocked} onClick={() => { uploadRequests.current.get(item.key)?.abort(); setUploads((current) => current.filter((file) => file.key !== item.key)); }} aria-label={`${w.remove}: ${item.file.name}`}><Icon name="close" size={17} /></button>
            </li>)}</ul>}
            {fileError && <p className="bz-chat-error" role="alert">{fileError}</p>}
            {sendErrorCode && <div className="bz-chat-error" role="alert"><span>{chatErrorText(sendErrorCode, lang, w.sendError)}</span>{sendFailed && <button type="button" disabled={!online || sending} onClick={() => void send()}>{w.retry}</button>}</div>}
            <div className="bz-composer-row">
                <input ref={fileInput} className="bz-file-input" type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" tabIndex={-1} aria-label={w.attach} disabled={draftLocked || uploads.length >= 4} onChange={(event) => { chooseFiles(event.target.files); event.target.value = ""; }} />
                <button type="button" className="bz-icon-button bz-attach-button" aria-label={w.attach} title={w.fileHelp} disabled={draftLocked || uploads.length >= 4} onClick={() => fileInput.current?.click()}><Icon name="plus" size={23} /></button>
                <textarea aria-label={w.placeholder} placeholder={w.placeholder} value={body} maxLength={4000} rows={2} readOnly={draftLocked} onChange={(event) => setBody(event.target.value)} />
                <button type="submit" className="bz-send-button" disabled={!online || sending || sendFailed || (!body.trim() && !uploads.length) || uploads.some((file) => file.state !== "ready")} aria-label={sending ? w.sending : w.send}><Icon name="send" size={20} /></button>
            </div>
            <p className="bz-composer-hint">{w.fileHelp}</p>
        </form> : detail && <p className="bz-chat-notice bz-readonly"><Icon name="shield" size={16} />{w.readOnly}</p>}
        <p className="bz-chat-privacy"><Icon name="shield" size={13} />{w.privateHint}</p>
    </section>;
}

function Attachment({ attachment, lang }: { attachment: ChatAttachment; lang: Lang }) {
    const [failed, setFailed] = useState(false);
    const w = chatWords[lang];
    // Build a same-origin authenticated URL rather than trusting an arbitrary link.
    const url = `/api/attachments/${encodeURIComponent(attachment.id)}`;
    const image = attachment.mime.startsWith("image/") && fileTypes.has(attachment.mime);
    return <a className={`bz-attachment ${image && !failed ? "bz-attachment-image" : ""}`} href={url} target="_blank" rel="noopener noreferrer" aria-label={`${w.openFile}: ${attachment.name}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- Authenticated attachments have unknown dimensions and must bypass optimizer caching. */}
        {image && !failed ? <img src={url} alt={attachment.name} loading="lazy" onError={() => setFailed(true)} /> : <span className="bz-file-symbol">{attachment.mime === "application/pdf" ? "PDF" : <Icon name="bag" size={20} />}</span>}
        <span className="bz-attachment-caption"><strong>{attachment.name}</strong><small>{new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(attachment.size / 1024)} KiB</small></span>
    </a>;
}
function QuoteCard({ quote, lang, accepted, canAccept, busy, onAccept }: { quote: ChatQuote; lang: Lang; accepted: boolean; canAccept: boolean; busy: boolean; onAccept: () => void }) {
    const w = chatWords[lang];
    const money = (value: number) => new Intl.NumberFormat(lang, { style: "currency", currency: "RUB", maximumFractionDigits: 0 }).format(value);
    const total = quote.labor + quote.materials + quote.travel;
    return <article className={`bz-quote-card ${accepted ? "bz-quote-accepted" : ""}`}>
        <header><span className="bz-quote-symbol"><Icon name={accepted ? "check" : "bag"} size={20} /></span><div><h4>{w.quote}</h4><span>{accepted ? w.accepted : w.pending}</span></div></header>
        <p className="bz-quote-scope">{quote.scope}</p>
        <dl>{(["labor", "materials", "travel"] as const).map((field) => <div key={field}><dt>{w[field]}</dt><dd>{money(quote[field])}</dd></div>)}{quote.soloTravelFee !== null && quote.soloTravelFee > quote.travel && <div className="bz-solo-travel"><dt>{w.soloTravel}</dt><dd><s>{money(quote.soloTravelFee)}</s></dd></div>}<div className="bz-quote-total"><dt>{w.total}</dt><dd>{money(total)}</dd></div></dl>
        <p className="bz-quote-appointment"><Icon name="clock" size={17} /><time dateTime={quote.appointmentAt}>{new Date(quote.appointmentAt).toLocaleString(lang, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}</time></p>
        {!accepted && canAccept && <><p className="bz-quote-confirm-note">{w.confirmNote}</p><button type="button" className="bz-chat-primary" disabled={busy} onClick={onAccept}>{w.accept} · {money(total)}<Icon name="check" size={18} /></button></>}
    </article>;
}
