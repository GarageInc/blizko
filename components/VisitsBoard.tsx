"use client";

import { useCallback, useLayoutEffect, useEffect, useRef, useState } from "react";
import type { Category, Profile, User } from "../lib/server/contracts";
import type { Visit } from "../lib/server/visits";
import type { Lang } from "../lib/client/i18n";
import { api, isUncertain } from "../lib/client/api";
import Icon from "./Icon";
import "./visits.css";

const copy = {
    ru: {
        title: "Попутный мастер", intro: "Один район. Один выезд. Несколько отдельных заказов.",
        explain: "Мастер планирует поездку в район. Присоединитесь со своей задачей — договорённость и переписка останутся личными.",
        nearby: "Выезды рядом", mine: "Мои выезды", publish: "Запланировать выезд", refresh: "Обновить", loading: "Загружаем выезды…", empty: "Пока нет подходящих выездов", emptyNote: "Здесь появятся реальные поездки мастеров. Новую задачу можно разместить в обычном списке заданий.",
        newTitle: "Запланируйте поездку в район", profile: "Сначала заполните анкету мастера и район работы.", setup: "Заполнить анкету", profileLoading: "Загружаем анкету…", dateStart: "Начало окна", dateEnd: "Конец окна", localTime: "Время показано в вашем часовом поясе", capacity: "Мест для отдельных заказов", individual: "Выезд к одному клиенту", shared: "Выезд при 2+ подтверждённых заказах", prices: "Стоимость выезда на одного клиента, ₽", terms: "Это цена только за выезд. Работы и материалы согласуются отдельно. Совместный тариф действует от двух подтверждённых заказов; согласованную цену нельзя автоматически повысить при отмене соседа.",
        window: "От 15 минут до 90 дней вперёд; окно до 12 часов.", save: "Опубликовать выезд", saving: "Сохраняем…", close: "Закрыть", discard: "Отменить изменения в выезде?", savingNote: "Укажите в анкете район без точного адреса. Выезд использует сохранённые район и категорию.",
        anonymous: "Мастер рядом", area: "Примерный район", place: "Свободных мест", reserved: "Заявок", confirmed: "Подтверждено", join: "Присоединиться со своей задачей", loginJoin: "Войти и присоединиться", own: "Ваш выезд", full: "Все места заняты", cancelled: "Выезд отменён", past: "Приём заявок завершён", cancel: "Отменить выезд", cancelPrompt: "Закрыть выезд для новых заявок? Уже созданные задания сохранятся. Обсудите отмену с каждым клиентом в его задании.", cancelYes: "Да, закрыть выезд", keep: "Оставить выезд", share: "Поделиться выездом", copied: "Ссылка скопирована", shareFailed: "Не удалось скопировать ссылку", sharedView: "Выезд по ссылке", all: "Показать выезды рядом", login: "Войти", loginNote: "Войдите, чтобы запланировать выезд.", retry: "Попробовать снова", failed: "Не удалось загрузить или сохранить выезд. Попробуйте снова.", invalid: "Проверьте даты, число мест и цены. Совместный выезд не может стоить дороже индивидуального.", invalidTime: "Начало — минимум через 15 минут и не позже 90 дней. Окончание — после начала, окно до 12 часов.", limit: "У вас уже 10 предстоящих выездов. Закройте ненужный перед публикацией нового.", forbidden: "Для публикации нужна доступная анкета мастера с районом работы.", unavailable: "Выезд недоступен. Обновите список.", auth: "Войдите, чтобы продолжить.", success: "Выезд опубликован. Поделитесь ссылкой с соседями.", cancelSuccess: "Выезд закрыт для новых заявок.", noNames: "Имя мастера и район доступны после входа. Точные адреса здесь не публикуются.", plumbing: "Сантехника", electrical: "Электрика", handyman: "Мелкий ремонт",
    },
    en: {
        title: "Shared neighbourhood visit", intro: "One neighbourhood. One trip. Separate jobs.", explain: "A professional plans a trip nearby. Join with your own task — your agreement and messages stay private.", nearby: "Nearby visits", mine: "My visits", publish: "Plan a visit", refresh: "Refresh", loading: "Loading visits…", empty: "No matching visits yet", emptyNote: "Real planned visits will appear here. You can still post a regular task in the task list.", newTitle: "Plan a neighbourhood visit", profile: "First complete your professional profile and work area.", setup: "Set up profile", profileLoading: "Loading your profile…", dateStart: "Window starts", dateEnd: "Window ends", localTime: "Times shown in your time zone", capacity: "Places for separate jobs", individual: "Trip to one customer", shared: "Trip with 2+ confirmed jobs", prices: "Trip fee per customer, ₽", terms: "Trip fee only. Work and materials are agreed separately. The shared fee requires two confirmed jobs; an agreed price must never rise automatically if a neighbour cancels.", window: "15 minutes to 90 days ahead; a window of up to 12 hours.", save: "Publish visit", saving: "Saving…", close: "Close", discard: "Discard the visit changes?", savingNote: "Use an area without an exact address in your profile. The visit uses your saved area and service.", anonymous: "Nearby professional", area: "Approximate area", place: "Places left", reserved: "Requests", confirmed: "Confirmed", join: "Join with my own task", loginJoin: "Sign in and join", own: "Your visit", full: "All places taken", cancelled: "Visit cancelled", past: "Requests closed", cancel: "Cancel visit", cancelPrompt: "Close this visit to new requests? Existing tasks remain. Discuss cancellation with each customer in their task.", cancelYes: "Yes, close visit", keep: "Keep visit", share: "Share visit", copied: "Link copied", shareFailed: "Could not copy the link", sharedView: "Shared visit", all: "Show nearby visits", login: "Sign in", loginNote: "Sign in to plan a visit.", retry: "Try again", failed: "Could not load or save the visit. Please try again.", invalid: "Check the dates, places and prices. A shared trip cannot cost more than an individual trip.", invalidTime: "Start at least 15 minutes and no more than 90 days ahead. End after the start, within 12 hours.", limit: "You already have 10 upcoming visits. Close an unused one first.", forbidden: "Publishing requires a visible professional profile with a work area.", unavailable: "Visit unavailable. Refresh the list.", auth: "Sign in to continue.", success: "Visit published. Share the link with neighbours.", cancelSuccess: "Visit closed to new requests.", noNames: "Sign in to see the professional’s name and area. Exact addresses are never published here.", plumbing: "Plumbing", electrical: "Electrical", handyman: "Handyman",
    },
    de: {
        title: "Gemeinsame Anfahrt", intro: "Ein Viertel. Eine Anfahrt. Eigene Aufträge.", explain: "Eine Fachkraft plant einen Termin in der Nähe. Machen Sie mit Ihrem eigenen Auftrag mit — Absprachen und Nachrichten bleiben privat.", nearby: "Anfahrten in der Nähe", mine: "Meine Anfahrten", publish: "Anfahrt planen", refresh: "Aktualisieren", loading: "Anfahrten werden geladen…", empty: "Noch keine passenden Anfahrten", emptyNote: "Hier erscheinen echte geplante Anfahrten. Einen normalen Auftrag können Sie weiterhin in der Auftragsliste erstellen.", newTitle: "Anfahrt ins Viertel planen", profile: "Vervollständigen Sie zuerst Ihr Fachprofil und Ihr Arbeitsgebiet.", setup: "Profil einrichten", profileLoading: "Profil wird geladen…", dateStart: "Zeitfenster beginnt", dateEnd: "Zeitfenster endet", localTime: "Zeiten in Ihrer Zeitzone", capacity: "Plätze für einzelne Aufträge", individual: "Anfahrt zu einem Kunden", shared: "Anfahrt ab 2 bestätigten Aufträgen", prices: "Anfahrtskosten pro Kunde, ₽", terms: "Nur die Anfahrt. Arbeiten und Material werden separat vereinbart. Der gemeinsame Tarif gilt ab zwei bestätigten Aufträgen. Ein vereinbarter Preis wird bei Absage eines Nachbarn nicht automatisch erhöht.", window: "15 Minuten bis 90 Tage im Voraus; Zeitfenster höchstens 12 Stunden.", save: "Anfahrt veröffentlichen", saving: "Wird gespeichert…", close: "Schließen", discard: "Änderungen an der Anfahrt verwerfen?", savingNote: "Geben Sie im Profil ein Gebiet ohne genaue Adresse an. Verwendet werden das gespeicherte Gebiet und Gewerk.", anonymous: "Fachkraft in der Nähe", area: "Ungefähres Gebiet", place: "Freie Plätze", reserved: "Anfragen", confirmed: "Bestätigt", join: "Mit eigenem Auftrag teilnehmen", loginJoin: "Anmelden und teilnehmen", own: "Ihre Anfahrt", full: "Alle Plätze belegt", cancelled: "Anfahrt abgesagt", past: "Anfragen geschlossen", cancel: "Anfahrt absagen", cancelPrompt: "Anfahrt für neue Anfragen schließen? Bestehende Aufträge bleiben erhalten. Besprechen Sie die Absage mit jedem Kunden in seinem Auftrag.", cancelYes: "Ja, Anfahrt schließen", keep: "Anfahrt behalten", share: "Anfahrt teilen", copied: "Link kopiert", shareFailed: "Link konnte nicht kopiert werden", sharedView: "Geteilte Anfahrt", all: "Anfahrten in der Nähe anzeigen", login: "Anmelden", loginNote: "Melden Sie sich an, um eine Anfahrt zu planen.", retry: "Erneut versuchen", failed: "Anfahrt konnte nicht geladen oder gespeichert werden. Bitte erneut versuchen.", invalid: "Prüfen Sie Zeiten, Plätze und Preise. Die gemeinsame Anfahrt darf nicht teurer sein als die einzelne.", invalidTime: "Beginn in 15 Minuten bis 90 Tagen. Das Ende muss danach liegen, innerhalb von 12 Stunden.", limit: "Sie haben bereits 10 geplante Anfahrten. Schließen Sie zuerst eine unbenutzte.", forbidden: "Ein sichtbares Fachprofil mit Arbeitsgebiet ist erforderlich.", unavailable: "Anfahrt nicht verfügbar. Bitte aktualisieren.", auth: "Bitte anmelden, um fortzufahren.", success: "Anfahrt veröffentlicht. Teilen Sie den Link mit Nachbarn.", cancelSuccess: "Anfahrt für neue Anfragen geschlossen.", noNames: "Name und Gebiet der Fachkraft sind nach Anmeldung sichtbar. Genaue Adressen werden hier nie veröffentlicht.", plumbing: "Sanitär", electrical: "Elektrik", handyman: "Kleinreparaturen",
    },
};

export default function VisitsBoard({ lang, user, profile, center, category = "all", initialVisitId, onAuth, onProfileSetup, onJoin }: {
    lang: Lang;
    user: User | null;
    profile?: Profile | null;
    center?: { lat: number; lng: number };
    category?: Category | "all";
    initialVisitId?: string;
    onAuth: () => void;
    onProfileSetup: () => void;
    onJoin: (visit: Visit) => void;
}) {
    const t = copy[lang];
    const signedIn = Boolean(user);
    const lat = center?.lat, lng = center?.lng;
    const [now, setNow] = useState(0);
    useEffect(() => { const tick = () => setNow(Date.now()); tick(); const timer = setInterval(tick, 30_000); return () => clearInterval(timer); }, []);
    const [mine, setMine] = useState(false), [visitId, setVisitId] = useState(initialVisitId || "");
    const [visits, setVisits] = useState<Visit[]>([]), [loading, setLoading] = useState(true);
    const [error, setError] = useState(""), [notice, setNotice] = useState("");
    const [editing, setEditing] = useState(false), [dirty, setDirty] = useState(false);
    const [busy, setBusy] = useState(false), [cancelId, setCancelId] = useState<string | null>(null);
    const [ownProfile, setOwnProfile] = useState<Profile | null>(null), [profileLoading, setProfileLoading] = useState(false);
    const [timezone, setTimezone] = useState("");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Resolve browser timezone after hydration; server and first client output remain identical.
    useEffect(() => { setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone); }, []);
    const requestSequence = useRef(0);
    const viewer = user?.id || "guest";
    const viewerRef = useRef(viewer);
    useLayoutEffect(() => { viewerRef.current = viewer; }, [viewer, signedIn]);
    const [loadedKey, setLoadedKey] = useState("");
    const queryKey = JSON.stringify([viewer, mine, visitId, center?.lat, center?.lng, category]);
    const queryRef = useRef(queryKey);
    useLayoutEffect(() => { queryRef.current = queryKey; }, [queryKey]);
    const savedProfile = profile === undefined ? ownProfile : profile;
    const visible = loadedKey === queryKey ? visits : [];
    function errorLabel(code: string) {
        if (code === "INVALID_VISIT_TIME") return t.invalidTime;
        if (code === "INVALID_INPUT" || code === "INVALID_CATEGORY") return t.invalid;
        if (code === "VISIT_LIMIT") return t.limit;
        if (code === "PROFILE_REQUIRED" || code === "FORBIDDEN") return t.forbidden;
        if (code === "AUTH_REQUIRED") return t.auth;
        if (code === "NOT_FOUND") return t.unavailable;
        return t.failed;
    }
    const load = useCallback(async () => {
        const sequence = ++requestSequence.current;
        setLoading(true); setError("");
        const params = new URLSearchParams();
        if (visitId) params.set("visitId", visitId);
        if (mine) params.set("mine", "true");
        if (!mine && !visitId) {
            if (lat !== undefined && lng !== undefined) { params.set("lat", String(lat)); params.set("lng", String(lng)); params.set("radiusKm", "30"); }
            if (category !== "all") params.set("category", category);
        }
        try {
            const data = await api<{ visits: Visit[] }>(`/visits?${params}`);
            if (sequence === requestSequence.current && queryRef.current === queryKey) { setVisits(data.visits); setLoadedKey(queryKey); }
        } catch (e) {
            if (sequence === requestSequence.current && queryRef.current === queryKey) setError((e as Error).message);
        } finally {
            if (sequence === requestSequence.current && queryRef.current === queryKey) setLoading(false);
        }
    }, [queryKey, mine, visitId, category, lat, lng]);
    const invalidateRequests = useCallback(() => { requestSequence.current++; }, []);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Begin remote visit loading and synchronously mark the request pending; stale request tokens are invalidated.
    useEffect(() => { void load(); return invalidateRequests; }, [load, invalidateRequests]);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Synchronize the externally supplied shared-link selection when browser navigation changes it.
    useEffect(() => { setVisitId(initialVisitId || ""); }, [initialVisitId]);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Discard privileged UI state when the authenticated viewer changes; never show the prior account form.
        setEditing(false); setDirty(false); setCancelId(null); setNotice(""); setOwnProfile(null);
        if (!signedIn) setMine(false);
    }, [viewer, signedIn]);
    useEffect(() => {
        if (!signedIn || profile !== undefined) return;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Mark the external profile request pending before loading; cleanup rejects stale results.
        let stale = false; setProfileLoading(true);
        void api<{ profile: Profile | null }>("/profile").then(data => { if (!stale) setOwnProfile(data.profile); }).catch(() => {}).finally(() => { if (!stale) setProfileLoading(false); });
        return () => { stale = true; };
    }, [viewer, signedIn, profile]);
    useEffect(() => {
        if (!dirty) return;
        const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
        window.addEventListener("beforeunload", protect);
        return () => window.removeEventListener("beforeunload", protect);
    }, [dirty]);
    useEffect(() => {
        const timer = setInterval(() => { if (!editing && !busy && document.visibilityState === "visible" && navigator.onLine) void load(); }, 30_000);
        return () => clearInterval(timer);
    }, [load, editing, busy]);
    const money = (price: number) => new Intl.NumberFormat(lang, { style: "currency", currency: "RUB", maximumFractionDigits: 2 }).format(price);
    const date = (value: string) => new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
    const [publishLocked,setPublishLocked]=useState(false);
    const publishRequest=useRef<{fingerprint:string;clientId:string}|null>(null);
    async function publish(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault(); if (busy) return;
        const form = new FormData(event.currentTarget), actor = viewer;
        setBusy(true); setError(""); setNotice("");
        try {
            const startsAt = new Date(String(form.get("startsAt"))), endsAt = new Date(String(form.get("endsAt")));
            if (!publishLocked && (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()))) throw new Error("INVALID_VISIT_TIME");
            const payload=publishLocked && publishRequest.current ? JSON.parse(publishRequest.current.fingerprint) : { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), capacity: Number(form.get("capacity")), individualPrice: Number(form.get("individualPrice")), sharedPrice: Number(form.get("sharedPrice")) }; const fingerprint=JSON.stringify(payload);if(publishRequest.current?.fingerprint!==fingerprint)publishRequest.current={fingerprint,clientId:crypto.randomUUID()};
            const response = await api<{ id: string }>("/visits", { method: "POST", body: JSON.stringify({...payload,clientId:publishRequest.current.clientId}) });
            publishRequest.current=null;setPublishLocked(false);
            if (viewerRef.current !== actor) return;
            setEditing(false); setDirty(false); setNotice(t.success); setVisitId(response.id); setMine(true);
        } catch (e) { const uncertain=isUncertain(e);setPublishLocked(uncertain);if(!uncertain)publishRequest.current=null;if (viewerRef.current === actor) setError((e as Error).message); }
        finally { setBusy(false); }
    }
    async function cancel(id: string) {
        if (busy) return;
        const actor = viewer; setBusy(true); setError("");
        try {
            await api(`/visits/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status: "cancelled" }) });
            if (viewerRef.current !== actor) return;
            setCancelId(null); setNotice(t.cancelSuccess); await load();
        } catch (e) { if (viewerRef.current === actor) setError((e as Error).message); }
        finally { setBusy(false); }
    }
    async function share(id: string) {
        const url = new URL(location.origin); url.search = new URLSearchParams({ tab: "tasks", visit: id }).toString();
        try {
            if (navigator.share) await navigator.share({ title: t.title, url: url.href });
            else { await navigator.clipboard.writeText(url.href); setNotice(t.copied); }
        } catch (e) { if ((e as Error).name !== "AbortError") setNotice(t.shareFailed); }
    }
    return <section className="visits-board" aria-labelledby="visits-title">
        <header className="visits-header"><div><p className="visits-eyebrow"><Icon name="pin" size={16} /> {t.title}</p><h2 id="visits-title">{t.intro}</h2><p>{t.explain}</p></div><button className="primary-button" onClick={() => { if (!user) onAuth(); else { setEditing(true); setError(""); } }}><Icon name="plus" size={18} />{t.publish}</button></header>
        <div className="visits-toolbar"><div className="visits-tabs"><button aria-pressed={!mine} onClick={() => { setMine(false); setVisitId(""); }}>{t.nearby}</button>{user && <button aria-pressed={mine} onClick={() => { setMine(true); setVisitId(""); }}>{t.mine}</button>}</div><button className="visits-refresh" disabled={loading} onClick={() => void load()}><Icon name="refresh" size={16} />{t.refresh}</button></div>
        {notice && <p className="visits-notice" role="status">{notice}</p>}
        {error && <div className="visits-error" role="alert"><p>{errorLabel(error)}</p>{!editing && <button onClick={() => void load()}>{t.retry}</button>}</div>}
        {editing && user && <section className="visits-editor" aria-labelledby="visit-editor-title"><div className="visits-editor-heading"><h3 id="visit-editor-title">{t.newTitle}</h3><button className="icon-button" aria-label={t.close} disabled={busy} onClick={() => { if (!dirty || window.confirm(t.discard)) { setEditing(false); setDirty(false); } }}><Icon name="close" /></button></div>
            {profileLoading ? <p role="status">{t.profileLoading}</p> : !savedProfile || savedProfile.hidden || !savedProfile.area ? <div className="visits-empty"><p>{t.profile}</p><button className="primary-button" onClick={onProfileSetup}>{t.setup}</button></div> : <form onSubmit={publish} onChange={() => setDirty(true)}><fieldset className="draft-fields" disabled={publishLocked}>
                <p className="visits-saved-area"><Icon name={savedProfile.category} size={18} />{t[savedProfile.category]} · {savedProfile.area}</p><p className="visits-help">{t.savingNote}</p>
                <div className="visits-form-grid"><label>{t.dateStart}<input type="datetime-local" name="startsAt" required disabled={busy} /></label><label>{t.dateEnd}<input type="datetime-local" name="endsAt" required disabled={busy} /></label></div><p className="visits-help">{t.localTime} ({timezone}). {t.window}</p>
                <label>{t.capacity}<select name="capacity" defaultValue="3" disabled={busy}>{[2, 3, 4, 5, 6].map(value => <option key={value} value={value}>{value}</option>)}</select></label>
                <fieldset><legend>{t.prices}</legend><div className="visits-form-grid"><label>{t.individual}<input type="number" name="individualPrice" required min="0" max="10000000" step="0.01" inputMode="decimal" disabled={busy} /></label><label>{t.shared}<input type="number" name="sharedPrice" required min="0" max="10000000" step="0.01" inputMode="decimal" disabled={busy} /></label></div></fieldset><p className="visits-terms">{t.terms}</p></fieldset><button className="primary-button" disabled={busy}>{busy ? t.saving : t.save}<Icon name="arrow" size={18} /></button>
            </form>}
        </section>}
        {visitId && <div className="visits-shared"><span>{t.sharedView}</span><button onClick={() => { setVisitId(""); setMine(false); }}>{t.all}<Icon name="arrow" size={16} /></button></div>}
        <p className="visits-help">{t.localTime} ({timezone}).</p>
        {loading && !visible.length ? <p className="visits-empty" role="status">{t.loading}</p> : !visible.length && !error ? <div className="visits-empty"><Icon name="pin" size={32} /><h3>{visitId ? t.unavailable : t.empty}</h3><p>{t.emptyNote}</p></div> : <div className="visits-grid">{visible.map(visit => {
            const own = Boolean(user && visit.proId === user.id), anonymous = !user || visit.anonymous;
            const closed = visit.status === "cancelled" || Date.parse(visit.startsAt) <= now;
            return <article key={visit.id} className={`visit-card ${visitId === visit.id ? "visit-card-selected" : ""}`}>
                <div className="visit-card-top"><span className="visit-service"><Icon name={visit.category} size={18} />{t[visit.category]}</span><button className="icon-button" onClick={() => void share(visit.id)} aria-label={t.share}><Icon name="send" size={18} /></button></div>
                <h3>{date(visit.startsAt)}<span>— {date(visit.endsAt)}</span></h3><p className="visit-area"><Icon name="pin" size={15} />{anonymous ? t.area : visit.area}{visit.distanceKm !== undefined && <span> · {new Intl.NumberFormat(lang).format(visit.distanceKm)} km</span>}</p><p className="visit-pro">{own ? t.own : anonymous ? t.anonymous : visit.proName}</p>
                <div className="visit-prices"><div><span>{t.individual}</span><strong>{money(visit.individualPrice)}</strong></div><div><span>{t.shared}</span><strong>{money(visit.sharedPrice)}</strong></div></div>
                <dl className="visit-counts"><div><dt>{t.place}</dt><dd>{closed ? "—" : `${visit.remainingPlaces} / ${visit.capacity}`}</dd></div><div><dt>{t.reserved}</dt><dd>{visit.reservedCount}</dd></div><div><dt>{t.confirmed}</dt><dd>{visit.confirmedCount}</dd></div></dl>
                <p className="visits-help">{t.terms}</p>{anonymous && <p className="visits-help">{t.noNames}</p>}
                {closed ? <p className="visit-closed">{visit.status === "cancelled" ? t.cancelled : t.past}</p> : own ? <button className="outline-button" onClick={() => setCancelId(visit.id)}>{t.cancel}</button> : <button className="primary-button" disabled={visit.remainingPlaces <= 0 || busy} onClick={() => onJoin(visit)}>{visit.remainingPlaces <= 0 ? t.full : user ? t.join : t.loginJoin}<Icon name="arrow" size={18} /></button>}
                {cancelId === visit.id && <div className="visit-cancel" role="alert"><p>{t.cancelPrompt}</p><button className="outline-button danger" disabled={busy} onClick={() => void cancel(visit.id)}>{t.cancelYes}</button><button className="text-button" disabled={busy} onClick={() => setCancelId(null)}>{t.keep}</button></div>}
            </article>;
        })}</div>}
    </section>;
}
