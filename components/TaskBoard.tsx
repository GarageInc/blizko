"use client";
import { useLayoutEffect, useCallback, useEffect, useState, useRef } from "react";
import type { Bid, Category, Message, Review, Task, User } from "../lib/server/contracts";
import { api } from "../lib/client/api";
import { errorText, type Text, type Lang } from "../lib/client/i18n";
import {webAnalytics} from '../lib/client/analytics';
import {growthWords} from "../lib/client/growth-text";
import Icon from "./Icon";
import { discoveryWords } from "../lib/client/discovery-text";
import {experienceWords} from "../lib/client/experience-text";
import { uxWords } from "../lib/client/ux-text";
import { taskGuidance } from "../lib/client/task-guidance";
import { createRequestGate } from "../lib/client/request-gate";
import Modal from "./Modal";
import ChatPanel from "./ChatPanel";
import IntentEditor from "./IntentEditor";
import TaskPhotos, {type PhotoDraftStore} from "./TaskPhotos";
import type { ChatDraft } from "../lib/client/chat-text";
import {
    readTaskDraft,
    writeTaskDraft,
    clearTaskDraft,
    type TaskDraft,
    type TaskDrafts,
} from "../lib/client/task-drafts";
interface Detail {
    task: Task;
    bids: Bid[];
    messages: Message[];
    review: Review | null;
    checkin?: { lat: number; lng: number } | null;
}
export default function TaskBoard({
    t,
    lang,
    user,
    mine,
    serviceRadiusKm = 30,
    category: taskCategory,
    onCategoryChange: setTaskCategory,
    canSearchNearby,
    onAuth,
    notify,
    onQuota,
    refreshKey,
    selectedTaskId,
    onSelectTask,
    onCreate,
    onRepeat,
    onProfileSetup,
    onShare,
    drafts,
    initialChatProId,
    photoDrafts,
    chatDrafts,
}: {
    initialChatProId?: string | null;
    photoDrafts: PhotoDraftStore;
    chatDrafts: Map<string,ChatDraft>;
    t: Text;
    lang: Lang;
    user: User | null;
    mine: boolean;
    serviceRadiusKm?: number;
    category: Category | "all";
    onCategoryChange: (category: string) => void;
    canSearchNearby: boolean;
    onAuth: () => void;
    notify: (s: string) => void;
    onQuota: () => void;
    refreshKey: number;
    selectedTaskId: string | null;
    onSelectTask: (id: string | null) => void;
    onCreate: () => void;
    onRepeat:(task:Task)=>void;
    onProfileSetup: () => void;
    onShare: (id: string) => void;
    drafts: TaskDrafts;
}) {
    const experience=experienceWords[lang];
    const [intentDirty,setIntentDirty]=useState(false);
    const [,setChatDraftRevision]=useState(0);
    const onChatDraftChange=useCallback(()=>setChatDraftRevision(value=>value+1),[]);
    const [replacementReason,setReplacementReason]=useState("");
    const replacementRequest=useRef<{clientId:string;reason:string}|null>(null);
    const chatAnchor=useRef<HTMLDivElement>(null);
    const [chatProId,setChatProId]=useState<string|null>(null);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Synchronize the externally selected private conversation.
    useEffect(()=>setChatProId(initialChatProId||null),[selectedTaskId,initialChatProId]);
    const u = uxWords[lang];
    const d = discoveryWords[lang];
    const [onlyNearby, setOnlyNearby] = useState(true);
    const nearby = !mine && canSearchNearby && onlyNearby;
    const [statusFilter, setStatusFilter] = useState("active");
    const [tasks, setTasks] = useState<Task[]>([]);
    const [cursor,setCursor]=useState<string|null>(null),[moreBusy,setMoreBusy]=useState(false),[moreError,setMoreError]=useState(false);
    const moreLock=useRef(false),feedQuery=useRef(""),feedGeneration=useRef(0);
    const [loading, setLoading] = useState(true);
    const [failure, setFailure] = useState("");
    const viewer = user?.id || "guest";
    const viewerRef = useRef(viewer);
    useLayoutEffect(() => { viewerRef.current = viewer; }, [viewer]);
    const [detailCache, setDetailCache] = useState<{
        viewer: string;
        value: Detail;
    } | null>(null);
    const detail = detailCache?.viewer === viewer ? detailCache.value : null;
    const detailTaskId = detail?.task.id;
    useEffect(()=>{
        if(!chatProId || !detailTaskId)return;
        const frame=requestAnimationFrame(()=>chatAnchor.current?.scrollIntoView({block:'start'}));
        return ()=>cancelAnimationFrame(frame);
    },[chatProId,detailTaskId]);
    const setDetail = useCallback((value: Detail | null) =>
        setDetailCache(value ? { viewer, value } : null), [viewer]);
    const [loadedFeedKey, setLoadedFeedKey] = useState("");
    const selectedId = selectedTaskId;
    const setSelectedId = onSelectTask;
    const [busy, setBusy] = useState(false);
    const [cancelPending, setCancelPending] = useState(false);
    const selectedRef = useRef(selectedId);
    useLayoutEffect(() => { selectedRef.current = selectedId; }, [selectedId]);
    const detailGate = useRef(createRequestGate());
    const feedGate = useRef(createRequestGate());
    const feedKey = `${mine}:${user?.id ?? ""}:${taskCategory}:${nearby}:${mine?statusFilter:'open'}`;
    const feedRef = useRef(feedKey);
    useLayoutEffect(() => { feedRef.current = feedKey; }, [feedKey]);
    const [, refreshDraft] = useState(0);
    const draft = readTaskDraft(drafts, user?.id || null, selectedId);
    const { price, bidMessage, message, comment, rating } = draft;
    function setField<K extends keyof TaskDraft>(
        field: K,
        value: TaskDraft[K],
    ) {
        writeTaskDraft(drafts, user?.id || null, selectedId, field, value);
        refreshDraft((n) => n + 1);
    }
    const setPrice = (value: string) => setField("price", value),
        setBidMessage = (value: string) => setField("bidMessage", value),
        setComment = (value: string) => setField("comment", value),
        setRating = (value: number) => setField("rating", value);
    const [share, setShare] = useState(false);
    const [geoConsent, setGeoConsent] = useState(false);
    const [actionError, setActionError] = useState("");
    const load = useCallback(async () => {
        if (mine && !user) {
            setTasks([]);
            setLoading(false);
            return;
        }
        const current = feedGate.current.begin();feedGeneration.current++;
        const requestedKey = `${mine}:${user?.id ?? ""}:${taskCategory}:${nearby}:${mine?statusFilter:'open'}`;
        setLoading(true);
        setFailure("");
        try {
            const params=new URLSearchParams({limit:"30", ...(mine ? { mine: "true",status:statusFilter } : {}), ...(nearby ? { nearby: "true" } : {}), ...(taskCategory !== "all" ? { category: taskCategory } : {}) });
            feedQuery.current=params.toString();setCursor(null);setMoreError(false);
            const r=await api<{tasks:Task[];nextCursor:string|null}>(`/tasks?${params}`);
            if (current() && feedRef.current === requestedKey) {
                setTasks(r.tasks);setCursor(r.nextCursor);
                setLoadedFeedKey(requestedKey);
            }
        } catch (e) {
            if (current() && feedRef.current === requestedKey)
                setFailure(errorText((e as Error).message, t));
        } finally {
            if (current() && feedRef.current === requestedKey)
                setLoading(false);
        }
    }, [mine, user, t, taskCategory, nearby,statusFilter]);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset feed state before issuing a remote request; stale responses are gated.
        void load();
    }, [load, refreshKey]);
    async function loadMore(){
        if(!cursor||moreLock.current)return;moreLock.current=true;setMoreBusy(true);setMoreError(false);
        const key=feedKey,query=feedQuery.current,actor=viewer,generation=feedGeneration.current;const params=new URLSearchParams(query);params.set('cursor',cursor);
        try{const result=await api<{tasks:Task[];nextCursor:string|null}>(`/tasks?${params}`);if(feedGeneration.current!==generation||feedRef.current!==key||viewerRef.current!==actor||feedQuery.current!==query)return;setTasks(previous=>[...new Map([...previous,...result.tasks].map(task=>[task.id,task])).values()]);setCursor(result.nextCursor);}
        catch{if(feedRef.current===key&&viewerRef.current===actor)setMoreError(true);}finally{moreLock.current=false;setMoreBusy(false);}
    }
    const loadDetail = useCallback(
        async (id: string) => {
            const current = detailGate.current.begin();
            const requestedViewer = viewer;
            try {
                const r = await api<Detail>(`/tasks/${encodeURIComponent(id)}`);
                if (
                    current() &&
                    selectedRef.current === id &&
                    viewerRef.current === requestedViewer
                ) {
                    setDetail(r);
                    setActionError("");
                }
            } catch (e) {
                if (
                    current() &&
                    selectedRef.current === id &&
                    viewerRef.current === requestedViewer
                ) {
                    setDetail(null);
                    setActionError(errorText((e as Error).message, t));
                }
            }
        },
        [t, viewer, setDetail],
    );
    useEffect(() => {
        detailGate.current.invalidate();
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Clear prior selected-task state before the new remote request.
        setCancelPending(false);
        if (selectedId) {
            setDetail(null);

            setShare(false);
            setGeoConsent(false);
            void loadDetail(selectedId);
        }
    }, [selectedId, loadDetail, setDetail]);
    useEffect(() => {
        const timer = setInterval(() => {
            if (
                document.visibilityState !== "visible" ||
                !navigator.onLine ||
                busy
            )
                return;
            if (selectedId) void loadDetail(selectedId);
            else {
                void api<{ tasks: Task[] }>(
                    `/tasks?${new URLSearchParams({ ...(mine ? { mine: "true",status:statusFilter } : {}), ...(nearby ? { nearby: "true" } : {}), ...(taskCategory !== "all" ? { category: taskCategory } : {}) })}`,
                )
                    .then((r) => {
                        if (
                            feedRef.current ===
                            `${mine}:${user?.id ?? ""}:${taskCategory}:${nearby}:${mine?statusFilter:'open'}`
                        ) {
                            setTasks(r.tasks);
                            setLoadedFeedKey(
                                `${mine}:${user?.id ?? ""}:${taskCategory}:${nearby}:${mine?statusFilter:'open'}`,
                            );
                        }
                    })
                    .catch(() => {});
            }
        }, 30000);
        return () => clearInterval(timer);
    }, [selectedId, mine, user?.id, taskCategory, nearby, loadDetail, busy, statusFilter]);
    const visibleTasks = (loadedFeedKey === feedKey ? tasks : []).filter(
        (task) =>
            !mine ||
            statusFilter === "all" ||
            (statusFilter === "active"
                ? !["completed", "cancelled"].includes(task.status)
                : ["completed", "cancelled"].includes(task.status)),
    );
    async function action(
        path: string,
        data: unknown = {},
        success?: string,
        method = "POST",
    ) {
        if (
            !selectedId ||
            selectedRef.current !== selectedId ||
            detail?.task.id !== selectedId ||
            busy
        )
            return;
        const taskId = detail.task.id;
        setBusy(true);
        setActionError("");
        try {
            await api(`/tasks/${encodeURIComponent(taskId)}/${path}`, {
                method,
                body: JSON.stringify({...data as object,...(path==="bids"?{expectedTaskRevision:detail.task.revision}:{}),...(path==="select"?{expectedBidRevision:detail.bids.find(b=>b.id===(data as {bidId:string}).bidId)?.revision}:{})}),
            });
            if (selectedRef.current === taskId) await loadDetail(taskId);
            await load();
            onQuota();
            if (success) notify(success);
            return true;
        } catch (e) {
            if (selectedRef.current === taskId)
                setActionError(errorText((e as Error).message, t));
            return false;
        } finally {
            setBusy(false);
        }
    }
    function statusLabel(s: Task["status"]) {
        return s === "completed" ? t.completedStatus : t[s];
    }
    const notificationTaskId=detail?.task.id, notificationUserId=user?.id;
    useEffect(()=>{
        if(!notificationUserId||!notificationTaskId)return;
        void api('/notifications/read',{method:'POST',body:JSON.stringify({taskId:notificationTaskId})}).then(()=>window.dispatchEvent(new Event('blizko:notifications-read'))).catch(()=>{});
    },[notificationUserId,notificationTaskId]);
    const task = detail?.task;
    const viewedTask=task?.id===selectedId?task?.id:null;
    useEffect(()=>{if(viewedTask)webAnalytics.emit('task_viewed','succeeded');},[viewedTask]);
    const owner = task?.customerId === user?.id;
    const assigned = task?.proId === user?.id;
    const chatTarget = chatProId || (user && (assigned || detail?.bids.some(b => b.proId === user.id)) ? user.id : owner ? task?.proId : null);
    const currency = (v: number) =>
        new Intl.NumberFormat(lang, {
            style: "currency",
            currency: "RUB",
            maximumFractionDigits: 0,
        }).format(v);
    async function checkin() {
        if (!geoConsent) {
            setActionError(t.consentRequired);
            return;
        }
        if (!navigator.geolocation) {
            setActionError(t.geoDenied);
            return;
        }
        setBusy(true);
        navigator.geolocation.getCurrentPosition(
            (p) => {
                if (selectedRef.current !== selectedId) {
                    setBusy(false);
                    return;
                }
                void action(
                    "checkin",
                    {
                        lat: p.coords.latitude,
                        lng: p.coords.longitude,
                        consent: true,
                    },
                    t.checkinSaved,
                );
            },
            () => {
                setBusy(false);
                if (selectedRef.current === selectedId)
                    setActionError(t.geoDenied);
            },
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
        );
    }
    return (
        <section className="task-board">
            <div className="section-title">
                <div>
                    <h2>{mine ? t.myTasks : t.jobBoard}</h2>
                    <p>{mine ? t.myTasksSub : t.jobBoardSub}</p>
                </div>
                {mine && (
                    <button className="primary-button" onClick={onCreate}>
                        <Icon name="plus" />
                        {u.newTask}
                    </button>
                )}
                <button className="outline-button" onClick={() => void load()}>
                    <Icon name="refresh" />
                    {t.reload}
                </button>
            </div>
            <div className="task-filter-row">
                {mine ? (
                    <div className="segmented-control">
                        {[
                            ["active", u.activeTasks],
                            ["past", u.pastTasks],
                            ["all", u.allStatuses],
                        ].map(([value, label]) => (
                            <button
                                key={value}
                                className={
                                    statusFilter === value ? "active" : ""
                                }
                                onClick={() => setStatusFilter(value)}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                ) : (
                    <label>
                        {t.category}
                        <select
                            value={taskCategory}
                            onChange={(e) => setTaskCategory(e.target.value)}
                        >
                            <option value="all">{u.allTasks}</option>
                            {["plumbing", "electrical", "handyman"].map((c) => (
                                <option key={c} value={c}>
                                    {t[c as "plumbing"]}
                                </option>
                            ))}
                        </select>
                    </label>
                )}
                {!mine && canSearchNearby && (
                    <label className="nearby-task-filter">
                        <input type="checkbox" checked={onlyNearby} onChange={(e) => setOnlyNearby(e.target.checked)} />
                        {d.localJobs.replace("30",String(serviceRadiusKm))}
                    </label>
                )}
                <span className="small muted">{u.refreshHint}</span>
            </div>
            {!mine && user?.role !== "pro" && (
                <div className="pro-context">
                    <p>{experience.proNote}</p>
                </div>
            )}
            {failure && (
                <div className="error-banner" role="alert">
                    {failure}
                </div>
            )}
            {loading ? (
                <p className="empty-state">{t.loading}</p>
            ) : mine && !user ? (
                <div className="empty-state">
                    <Icon name="user" size={42} />
                    <h3>{t.signInRequired}</h3>
                    <button
                        className="primary-button"
                        onClick={() => {
                            onAuth();
                        }}
                    >
                        {t.login}
                    </button>
                </div>
            ) : visibleTasks.length === 0 ? (
                <div className="empty-state">
                    <Icon name="bag" size={42} />
                    <h3>
                        {mine
                            ? statusFilter === "past"
                                ? u.emptyPast
                                : u.emptyActive
                            : experience.jobsEmpty}
                    </h3>
                    <p>{mine?t.noTasksSub:experience.jobsEmptyNote}</p>
                    {!mine&&<button type="button" className="outline-button" onClick={()=>{if(taskCategory!=='all')setTaskCategory('all');else if(nearby)setOnlyNearby(false);else void load();}}>{taskCategory!=='all'?experience.allTrades:nearby?u.allTasks:t.reload}</button>}
                    {mine && (
                        <button className="primary-button" onClick={onCreate}>
                            {t.create}
                            <Icon name="plus" />
                        </button>
                    )}
                </div>
            ) : (
                <div className="task-grid">
                    {visibleTasks.map((task) => (
                        <button
                            className="task-card"
                            key={task.id}
                            onClick={() => setSelectedId(task.id)}
                        >
                            {task.invitedProId && (
                                <span className="badge invitation-badge">
                                    {u.invited}
                                </span>
                            )}
                            <span className={`status-pill ${task.status}`}>
                                {statusLabel(task.status)}
                            </span>
                            <span className="task-category">
                                <Icon name={task.category} />
                                {t[task.category as "plumbing"] ||
                                    task.category}
                            </span>
                            <h3>{task.title}</h3>
                            <p>{task.description}</p>
                            {task.preferredTime&&<span className="task-time">{experience.time}: {task.preferredTime}</span>}
                            <div className="task-card-bottom">
                                <span>
                                    <Icon name="pin" size={16} />
                                    {task.area}
                                </span>
                                <b>
                                    {task.budget != null
                                        ? currency(task.budget)
                                        : t.noPrice}
                                </b>
                            </div>
                            <span className="task-date">
                                {new Date(task.createdAt).toLocaleDateString(
                                    lang,
                                    { day: "numeric", month: "long" },
                                )}
                                <Icon name="arrow" size={18} />
                            </span>
                        </button>
                    ))}
                </div>
            )}
            {!mine&&visibleTasks.length>0&&user?.role!=='pro'&&<div className="pro-onboarding notice"><Icon name="handyman" size={24}/><div><strong>{u.startProfile}</strong><p>{u.startProfileNote}</p></div><button type="button" className="outline-button" onClick={onProfileSetup}>{u.createProfile}</button></div>}
            {cursor&&loadedFeedKey===feedKey&&<button type="button" className="outline-button" disabled={moreBusy||loading} onClick={()=>void loadMore()}>{moreError?growthWords[lang].retry:growthWords[lang].more}</button>}
            {selectedId && (
                <Modal
                    title={t.taskDetail}
                    closeLabel={t.close}
                    onClose={() => {
                        clearTaskDraft(drafts, user?.id || null, selectedId);
                        setSelectedId(null);
                    }}
                    backLabel={u.back}
                    hasUnsavedChanges={Boolean(intentDirty ||
                        Boolean(user&&selectedId&&photoDrafts.entries.get(`${user.id}:${selectedId}`)?.length) ||
                        [...chatDrafts.entries()].some(([key,draft])=>key.includes(JSON.stringify(selectedId)) && Boolean(draft.quote || draft.pendingQuote || draft.body || draft.uploads.length || draft.pendingSend)) ||
                        message.trim() ||
                            (task?.status === "open" &&
                                bidMessage.trim() &&
                                !detail?.bids.length) ||
                            (task?.status === "completed" &&
                                !detail?.review &&
                                comment.trim()),
                    )}
                    discardText={{
                        title: u.discard,
                        note: u.discardNote,
                        keep: u.keepEditing,
                        discard: u.discardYes,
                    }}
                    wide
                >
                    <div className="task-detail">
                        {!task ? (
                            <>
                                <h2>
                                    {actionError ? t.taskDetail : t.loading}
                                </h2>
                                {actionError && (
                                    <p className="error-banner">
                                        {actionError}
                                    </p>
                                )}
                            </>
                        ) : (
                            <>
                                <div className="detail-heading">
                                    <span
                                        className={`status-pill ${task.status}`}
                                    >
                                        {statusLabel(task.status)}
                                    </span>
                                    <div className="task-title-row">
                                        <h2>{task.title}</h2>
                                        <button
                                            className="icon-button"
                                            aria-label={u.share}
                                            onClick={() => onShare(task.id)}
                                        >
                                            <Icon name="send" />
                                        </button>
                                    </div>
                                    <p className="muted">
                                        <Icon name="pin" size={16} />
                                        {task.area} ·{" "}
                                        {task.budget != null
                                            ? currency(task.budget)
                                            : t.noPrice}
                                    </p>
                                </div>
                                <div className="next-step" role="status">
                                    <Icon name="info" size={19} />
                                    <div>
                                        <strong>{u.next}</strong>
                                        <p>
                                            {taskGuidance(
                                                task,
                                                user,
                                                Boolean(detail.review),
                                                lang,
                                            )}
                                        </p>
                                    </div>
                                </div>
                                <p className="task-description">
                                    {task.description}
                                </p>
                                {owner && ["assigned","completion_requested","cancelled"].includes(task.status) && <form className="form-grid" onSubmit={async event=>{event.preventDefault();if(busy)return;if(replacementRequest.current?.reason!==replacementReason)replacementRequest.current={clientId:crypto.randomUUID(),reason:replacementReason};setBusy(true);try{const result=await api<{task:Task}>(`/tasks/${encodeURIComponent(task.id)}/replace`,{method:"POST",body:JSON.stringify(replacementRequest.current)});replacementRequest.current=null;setReplacementReason("");setSelectedId(result.task.id);void load();}catch(error){setActionError(errorText((error as Error).message,t));void loadDetail(task.id);}finally{setBusy(false);}}}><label>{lang==="ru"?"Почему нужен другой мастер?":lang==="de"?"Warum benötigen Sie eine andere Fachkraft?":"Why do you need a different professional?"}<input minLength={5} maxLength={2000} required value={replacementReason} onChange={event=>setReplacementReason(event.target.value)}/></label><button className="outline-button" disabled={busy}>{lang==="ru"?"Найти другого мастера":lang==="de"?"Andere Fachkraft finden":"Find another professional"}</button></form>}
                                {!owner && user?.role === "pro" && task.status === "open" && (task as Task & {invitedProId?:string}).invitedProId===user.id && <button className="text-button" disabled={busy} onClick={()=>void action("decline",{})}>{lang==="ru"?"Отказаться от приглашения":lang==="de"?"Einladung ablehnen":"Decline invitation"}</button>}
                                <div className="notice compact">
                                    <Icon name="shield" />
                                    {t.addressHint}
                                </div>
                                {actionError && (
                                    <p className="error-banner" role="alert">
                                        {actionError}
                                    </p>
                                )}
                                {user?.id===detail.task.customerId&&detail.task.proId&&['completed','cancelled'].includes(detail.task.status)&&<div className="notice"><button type="button" className="outline-button" onClick={()=>onRepeat(detail.task)}>{growthWords[lang].again}</button><p>{growthWords[lang].priceNote}</p></div>}
                                {owner && task.status==="open" && detail.bids.length===0 && <IntentEditor onDirty={setIntentDirty} key={task.id} task={task} lang={lang} onSaved={()=>{void loadDetail(task.id);void load();}}/>}
                                {user && <TaskPhotos store={photoDrafts} onDraftChange={onChatDraftChange} taskId={task.id} lang={lang} user={user} canUpload={owner && task.status === "open"} />}
                                {(task as Task & {preferredTime?:string}).preferredTime && <p className="notice">{(task as Task & {preferredTime?:string}).preferredTime}</p>}
                                {owner && ["open","assigned","completion_requested"].includes(task.status) && (
                                    <div className="cancel-task-control">
                                        {!cancelPending ? (
                                            <button
                                                className="text-button"
                                                onClick={() =>
                                                    setCancelPending(true)
                                                }
                                            >
                                                {t.cancelTask}
                                            </button>
                                        ) : (
                                            <div className="notice">
                                                <span>
                                                    {t.cancelConfirmNote}
                                                </span>
                                                <button
                                                    className="outline-button danger"
                                                    disabled={busy}
                                                    onClick={() =>
                                                        void action("cancel")
                                                    }
                                                >
                                                    {t.cancelConfirm}
                                                </button>
                                                <button
                                                    className="text-button"
                                                    onClick={() =>
                                                        setCancelPending(false)
                                                    }
                                                >
                                                    {t.back}
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                )}
                                {owner && task.status === "completed" && (
                                    <button
                                        className="text-button"
                                        disabled={busy}
                                        onClick={() =>
                                            void action(
                                                "location-consent",
                                                {
                                                    shareApproximateLocation: false,
                                                },
                                                t.locationHidden,
                                                "PATCH",
                                            )
                                        }
                                    >
                                        <Icon name="pin" size={14} />
                                        {t.withdrawLocation}
                                    </button>
                                )}
                                {assigned && detail.checkin && (
                                    <button
                                        className="text-button"
                                        disabled={busy}
                                        onClick={() =>
                                            void action(
                                                "checkin",
                                                {},
                                                t.locationHidden,
                                                "DELETE",
                                            )
                                        }
                                    >
                                        <Icon name="pin" size={14} />
                                        {t.withdrawLocation}
                                    </button>
                                )}
                                {task.status === "open" &&
                                    !owner &&
                                    detail.bids.length === 0 && (
                                        <div className="detail-section">
                                            <h3>{t.bid}</h3>
                                            {!user ? (
                                                <button
                                                    className="primary-button"
                                                    onClick={() => {
                                                        setSelectedId(null);
                                                        onAuth();
                                                    }}
                                                >
                                                    {t.login}
                                                </button>
                                            ) : (
                                                <form
                                                    onSubmit={async (e) => {
                                                        e.preventDefault();
                                                        if (
                                                            await action(
                                                                "bids",
                                                                {
                                                                    price: price
                                                                        ? Number(
                                                                              price,
                                                                          )
                                                                        : null,
                                                                    message:
                                                                        bidMessage,
                                                                },
                                                            )
                                                        ) {
                                                            setBidMessage("");
                                                            setPrice("");
                                                        }
                                                    }}
                                                >
                                                    <label>
                                                        {t.bidMessage}
                                                        <textarea
                                                            required
                                                            minLength={10}
                                                            maxLength={2000}
                                                            value={bidMessage}
                                                            onChange={(e) =>
                                                                setBidMessage(
                                                                    e.target
                                                                        .value,
                                                                )
                                                            }
                                                        />
                                                    </label>
                                                    <label>
                                                        {t.bidPrice}
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            max="10000000"
                                                            value={price}
                                                            onChange={(e) =>
                                                                setPrice(
                                                                    e.target
                                                                        .value,
                                                                )
                                                            }
                                                        />
                                                    </label>
                                                    <button
                                                        className="primary-button"
                                                        disabled={busy}
                                                    >
                                                        {t.send}
                                                        <Icon name="arrow" />
                                                    </button>
                                                </form>
                                            )}
                                        </div>
                                    )}
                                {(owner ||
                                    assigned ||
                                    detail.bids.length > 0) && (
                                    <div className="detail-section">
                                        <h3>
                                            {t.bids}{" "}
                                            <span className="count">
                                                {detail.bids.length}
                                            </span>
                                        </h3>
                                        {detail.bids.length === 0 ? (
                                            <p className="muted">{t.noBids}</p>
                                        ) : (
                                            detail.bids.map((b) => (
                                                <div
                                                    className="bid-card"
                                                    key={b.id}
                                                >
                                                    <div>
                                                        <strong>
                                                            {b.proName}
                                                        </strong>
                                                        <b>
                                                            {b.price != null
                                                                ? currency(
                                                                      b.price,
                                                                  )
                                                                : t.noPrice}
                                                        </b>
                                                    </div>
                                                    <p>{b.message}</p>
                                                    {b.withdrawnAt&&<p>{lang==='ru'?'Отклик отозван':lang==='de'?'Angebot zurückgezogen':'Bid withdrawn'}</p>}
                                                    {user?.id===b.proId&&task.status==='open'&&!b.withdrawnAt&&<IntentEditor onDirty={setIntentDirty} task={task} bid={b} lang={lang} onSaved={()=>{void loadDetail(task.id);onQuota();}}/>}
                                                    {user && <button type="button" className="outline-button" onClick={()=>{setChatProId(b.proId);requestAnimationFrame(()=>chatAnchor.current?.scrollIntoView({block:"start"}));}}>{lang==='ru'?'Обсудить задание':lang==='de'?'Auftrag besprechen':'Discuss task'}</button>}
                                                    {owner && !b.withdrawnAt &&
                                                        task.status ===
                                                            "open" && (
                                                            <button
                                                                disabled={busy}
                                                                className="outline-button"
                                                                onClick={() =>
                                                                    void action(
                                                                        "select",
                                                                        {
                                                                            bidId: b.id,
                                                                        },
                                                                    )
                                                                }
                                                            >
                                                                {t.selectPro}
                                                                <Icon
                                                                    name="check"
                                                                    size={16}
                                                                />
                                                            </button>
                                                        )}
                                                    {task.proId === b.proId &&
                                                        task.status !==
                                                            "open" && (
                                                            <span className="badge">
                                                                <Icon
                                                                    name="check"
                                                                    size={14}
                                                                />
                                                                {t.chosen}
                                                            </span>
                                                        )}
                                                </div>
                                            ))
                                        )}
                                    </div>
                                )}
                                {assigned &&
                                    [
                                        "assigned",
                                        "completion_requested",
                                    ].includes(task.status) && (
                                        <div className="detail-section">
                                            <h3>{t.works}</h3>
                                            <label className="check-label">
                                                <input
                                                    type="checkbox"
                                                    checked={geoConsent}
                                                    onChange={(e) =>
                                                        setGeoConsent(
                                                            e.target.checked,
                                                        )
                                                    }
                                                />
                                                <span>{t.checkinConsent}</span>
                                            </label>
                                            <button
                                                className="outline-button"
                                                disabled={busy}
                                                onClick={() => void checkin()}
                                            >
                                                <Icon name="locate" />
                                                {t.checkin}
                                            </button>
                                            {task.status === "assigned" && (
                                                <button
                                                    className="primary-button full"
                                                    disabled={busy}
                                                    onClick={() =>
                                                        void action("complete")
                                                    }
                                                >
                                                    {t.requestComplete}
                                                    <Icon name="check" />
                                                </button>
                                            )}
                                        </div>
                                    )}
                                {owner &&
                                    task.status === "completion_requested" && (
                                        <div className="detail-section confirmation">
                                            <h3>{t.confirmComplete}</h3>
                                            <label className="check-label">
                                                <input
                                                    type="checkbox"
                                                    checked={share}
                                                    onChange={(e) =>
                                                        setShare(
                                                            e.target.checked,
                                                        )
                                                    }
                                                />
                                                <span>{t.consentCustomer}</span>
                                            </label>
                                            <button
                                                className="primary-button"
                                                disabled={busy}
                                                onClick={() =>
                                                    void action("confirm", {
                                                        shareApproximateLocation:
                                                            share,
                                                    })
                                                }
                                            >
                                                {t.confirmComplete}
                                                <Icon name="check" />
                                            </button>
                                        </div>
                                    )}
                                {(owner || assigned) &&
                                    [
                                        "assigned",
                                        "completion_requested",
                                    ].includes(task.status) && (
                                        <form
                                            className="inline-form"
                                            onSubmit={async (e) => {
                                                e.preventDefault();
                                                const f = new FormData(
                                                    e.currentTarget,
                                                );
                                                await action("dispute", {
                                                    reason: f.get("reason"),
                                                });
                                            }}
                                        >
                                            <input
                                                name="reason"
                                                aria-label={t.reportReason}
                                                placeholder={t.reportReason}
                                                required
                                                minLength={10}
                                                maxLength={2000}
                                            />
                                            <button
                                                disabled={busy}
                                                className="outline-button danger"
                                                type="submit"
                                            >
                                                {t.dispute}
                                            </button>
                                        </form>
                                    )}
                                {owner &&
                                    task.status === "completed" &&
                                    !detail.review && (
                                        <form
                                            className="detail-section review-form"
                                            onSubmit={async (e) => {
                                                e.preventDefault();
                                                await action(
                                                    "review",
                                                    { rating, comment },
                                                    t.reviewSaved,
                                                );
                                            }}
                                        >
                                            <h3>{t.leaveReview}</h3>
                                            <div
                                                className="rating-picker"
                                                aria-label={t.rate}
                                            >
                                                {[1, 2, 3, 4, 5].map((n) => (
                                                    <button
                                                        aria-label={`${n}/5`}
                                                        aria-pressed={
                                                            rating === n
                                                        }
                                                        type="button"
                                                        key={n}
                                                        onClick={() =>
                                                            setRating(n)
                                                        }
                                                        className={
                                                            n <= rating
                                                                ? "filled"
                                                                : ""
                                                        }
                                                    >
                                                        <Icon
                                                            name="star"
                                                            size={30}
                                                        />
                                                    </button>
                                                ))}
                                            </div>
                                            <textarea
                                                aria-label={t.reviewComment}
                                                placeholder={t.reviewComment}
                                                minLength={10}
                                                maxLength={2000}
                                                required
                                                value={comment}
                                                onChange={(e) =>
                                                    setComment(e.target.value)
                                                }
                                            />
                                            <button
                                                className="primary-button"
                                                disabled={busy}
                                            >
                                                {t.leaveReview}
                                            </button>
                                        </form>
                                    )}
                                {detail.review && (
                                    <div className="review-card">
                                        <strong>
                                            {detail.review.authorName}
                                        </strong>
                                        <span className="stars">
                                            {"★".repeat(detail.review.rating)}
                                        </span>
                                        <p>{detail.review.comment}</p>
                                        <span className="badge">
                                            <Icon name="check" size={14} />
                                            {t.proof}
                                        </span>
                                    </div>
                                )}
                                {user && chatTarget &&
                                    <div ref={chatAnchor} style={{scrollMarginTop:16}}><ChatPanel onDraftChange={onChatDraftChange} drafts={chatDrafts} key={`${task.id}:${chatTarget}`} lang={lang} user={user} taskId={task.id} proId={chatTarget} onChanged={()=>{void loadDetail(task.id);onQuota();}} /></div>}
                            </>
                        )}
                    </div>
                </Modal>
            )}
        </section>
    );
}
