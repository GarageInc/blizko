"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "../lib/client/api";
import {
    dictionaries,
    detectLanguage,
    errorText,
    type Lang,
} from "../lib/client/i18n";
import type { AuthProvider, Task } from "../lib/server/contracts";
import Icon from "./Icon";
import Modal from "./Modal";
import AdminDirectory from "./AdminDirectory";
import ComplianceAdmin from "./ComplianceAdmin";
import AdminAnalytics from './AdminAnalytics';
import PilotMetrics from "./PilotMetrics";
import { createRequestGate } from "../lib/client/request-gate";
const words = {
    ru: {
        title: "Администрирование",
        subtitle:
            "Пользователи, анкеты мастеров, жалобы и споры.",
        users: "Пользователи и мастера", cases: "Жалобы и споры", google: "Войти через Google", setup: "Вход Google ещё не настроен.", guide: "Инструкция в README",
        reports: "Жалобы",
        disputes: "Споры по заданиям",
        empty: "Открытых обращений нет",
        hide: "Скрыть объект",
        dismiss: "Отклонить жалобу",
        resume: "Вернуть в работу",
        cancel: "Закрыть без выполнения",
        confirm: "Подтвердить действие",
        confirmNote:
            "Проверьте объект и причину обращения. Скрытие задания отменяет незавершённый заказ. Возврат в работу снова потребует подтверждения выполнения заказчиком.",
        restricted:
            "Доступ только через разрешённый аккаунт Google с подтверждённым email. Другие способы входа не дают прав администратора.",
        home: "К сервису",
        reason: "Причина",
        target: "Объект",
        customer: "Заказчик",
        pro: "Исполнитель",
    },
    en: {
        title: "Administration",
        subtitle:
            "Users, professional profiles, reports and disputes.",
        users: "Users and professionals", cases: "Reports and disputes", google: "Sign in with Google", setup: "Google sign-in is not configured yet.", guide: "Setup instructions in README",
        reports: "Reports",
        disputes: "Task disputes",
        empty: "No open cases",
        hide: "Hide content",
        dismiss: "Dismiss report",
        resume: "Resume work",
        cancel: "Close without completion",
        confirm: "Confirm action",
        confirmNote:
            "Review the target and reason. Hiding a task cancels unfinished work. Resuming work still requires the customer to confirm completion.",
        restricted:
            "Access requires the allowed Google account with a verified email. Other sign-in methods do not grant administrator access.",
        home: "Back to Blizko",
        reason: "Reason",
        target: "Target",
        customer: "Customer",
        pro: "Professional",
    },
    de: {
        title: "Administration",
        subtitle:
            "Nutzer, Dienstleisterprofile, Meldungen und Konflikte.",
        users: "Nutzer und Profis", cases: "Meldungen und Konflikte", google: "Mit Google anmelden", setup: "Die Google-Anmeldung ist noch nicht eingerichtet.", guide: "Anleitung in README",
        reports: "Meldungen",
        disputes: "Auftragskonflikte",
        empty: "Keine offenen Fälle",
        hide: "Inhalt ausblenden",
        dismiss: "Meldung ablehnen",
        resume: "Arbeit fortsetzen",
        cancel: "Ohne Abschluss schließen",
        confirm: "Aktion bestätigen",
        confirmNote:
            "Ziel und Grund prüfen. Das Ausblenden eines Auftrags beendet unfertige Arbeiten. Nach Fortsetzung muss der Kunde den Abschluss bestätigen.",
        restricted:
            "Zugriff nur mit dem freigegebenen Google-Konto und bestätigter E-Mail. Andere Anmeldemethoden gewähren keine Administratorrechte.",
        home: "Zurück zu Blizko",
        reason: "Grund",
        target: "Ziel",
        customer: "Kunde",
        pro: "Profi",
    },
};
interface Report {
    id: string;
    targetType: string;
    targetId: string;
    reason: string;
    status: string;
    createdAt: string;
}
interface Dispute extends Task {
    disputeReason: string;
}
interface Action {
    path: string;
    resolution: string;
    label: string;
    context: string;
}
export default function AdminConsole() {
    const [lang, setLang] = useState<Lang>("ru");
    const t = dictionaries[lang],
        w = words[lang];
    const [allowed, setAllowed] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [reports, setReports] = useState<Report[]>([]);
    const [reportCursor,setReportCursor]=useState<string|null>(null);
    const [moreBusy,setMoreBusy]=useState(false);
    const reportRequest=useRef(false);
    const [disputes, setDisputes] = useState<Dispute[]>([]);
    const [action, setAction] = useState<Action | null>(null);
    const [busy, setBusy] = useState(false);
    const [section, setSection] = useState<"users" | "cases" | "compliance" | "analytics">("users");
    const [googleAvailable, setGoogleAvailable] = useState(false);
    const [authError, setAuthError] = useState("");
    const requests = useRef(createRequestGate());
    const accessLost = useCallback(() => {
        requests.current.invalidate();
        setAllowed(false); setReports([]); setReportCursor(null); setMoreBusy(false); reportRequest.current=false; setDisputes([]); setAction(null); setLoading(false);
    }, []);
    const load = useCallback(async () => {
        const current = requests.current.begin();
        setError("");
        setLoading(true);
        setAllowed(false); setReports([]); setReportCursor(null); setMoreBusy(false); reportRequest.current=false; setDisputes([]); setAction(null);
        try {
            const [me, auth] = await Promise.all([api<{ isAdmin: boolean }>("/me"), api<{ providers: AuthProvider[] }>("/auth/providers")]);
            if (!current()) return;
            setGoogleAvailable(auth.providers.some((provider) => provider.id === "google" && provider.available));
            setAllowed(me.isAdmin);
            if (!me.isAdmin) return;
            const [reports, disputes] = await Promise.all([
                api<{ reports: Report[];nextCursor:string|null }>("/admin/reports?status=open&limit=100"),
                api<{ disputes: Dispute[] }>("/admin/disputes"),
            ]);
            if (current()) {
                setReports(reports.reports);setReportCursor(reports.nextCursor);
                setDisputes(disputes.disputes);
            }
        } catch (e) {
            if (!current()) return;
            accessLost();
            setError(errorText((e as Error).message, t));
        } finally {
            if (current()) setLoading(false);
        }
    }, [t, accessLost]);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Read browser language and consume OAuth error only after hydration; server output stays deterministic.
        setLang(detectLanguage());
        const url = new URL(location.href);
        const code = url.searchParams.get("authError");
        if (code) {
            setAuthError(code);
            url.searchParams.delete("authError");
            history.replaceState(history.state, "", url.pathname + url.search);
        }
    }, []);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Start the external session request on mount; load resets privileged data before awaiting the response.
        void load();
        const gate = requests.current;
        return () => gate.invalidate();
    }, [load]);
    async function moreReports(){
        if(!reportCursor||reportRequest.current||loading)return;
        reportRequest.current=true;setMoreBusy(true);setError('');
        const current=requests.current.begin();
        try{
            const result=await api<{reports:Report[];nextCursor:string|null}>('/admin/reports?status=open&limit=100&cursor='+encodeURIComponent(reportCursor));
            if(!current())return;
            setReports(previous=>[...new Map([...previous,...result.reports].map(report=>[report.id,report])).values()]);setReportCursor(result.nextCursor);
        }catch(error){if(current()){if(error instanceof ApiError&&[401,403].includes(error.status))accessLost();else setError(errorText((error as Error).message,t));}}
        finally{if(current()){reportRequest.current=false;setMoreBusy(false);}}
    }
    async function resolve() {
        if (!action) return;
        setBusy(true);
        try {
            await api(action.path, {
                method: "PATCH",
                body: JSON.stringify({ resolution: action.resolution }),
            });
            setAction(null);
            await load();
        } catch (e) {
            if (["AUTH_REQUIRED", "FORBIDDEN"].includes((e as Error).message)) accessLost();
            setError(errorText((e as Error).message, t));
        } finally {
            setBusy(false);
        }
    }
    return (
        <main className="admin-shell">
            <Link prefetch={false} className="text-button" href="/">
                <Icon name="arrow" style={{ transform: "rotate(180deg)" }} />
                {w.home}
            </Link>
            <div className="section-title">
                <div>
                    <p className="eyebrow">BLIZKO OPERATIONS</p>
                    <h1>{w.title}</h1>
                    <p>{w.subtitle}</p>
                </div>
                <button className="outline-button" onClick={() => void load()}>
                    <Icon name="refresh" />
                    {t.reload}
                </button>
            </div>
            {(error || authError) && (
                <div className="error-banner" role="alert">
                    {error || errorText(authError, t)}
                </div>
            )}
            {loading ? (
                <p>{t.loading}</p>
            ) : !allowed ? (
                <div className="admin-login-card">
                    <p>{w.restricted}</p>
                    {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- OAuth must perform a full top-level navigation without prefetch. */}
                    {googleAvailable ? <a className="primary-button" href="/auth/google/start?returnTo=%2Fadmin" target="_top">{w.google}<Icon name="arrow" size={18} /></a> : <>
                        <p>{w.setup}</p><a className="text-button" href="https://github.com/GarageInc/blizko#настройка-google-oauth-и-доступ-в-админку" target="_blank" rel="noopener noreferrer">{w.guide}<Icon name="arrow" size={16} /></a>
                    </>}
                </div>
            ) : (
                <>
                <PilotMetrics lang={lang}/>
                <nav className="segmented-control admin-section-tabs" aria-label={w.title}>
                    <button className={section === "users" ? "active" : ""} aria-pressed={section === "users"} onClick={() => setSection("users")}>{w.users}</button>
                    <button className={section === "cases" ? "active" : ""} aria-pressed={section === "cases"} onClick={() => setSection("cases")}>{w.cases}</button>
                    <button className={section==="analytics"?"active":""} aria-pressed={section==="analytics"} onClick={()=>setSection("analytics")}>{lang==='ru'?'Воронка':lang==='de'?'Trichter':'Funnel'}</button>
                    <button className={section === "compliance" ? "active" : ""} onClick={()=>setSection("compliance")}>Privacy / Email</button>
                    <button onClick={() => { accessLost(); void api("/auth/logout", { method: "POST", body: "{}" }).catch((error: Error) => setError(errorText(error.message, t))); }}>{t.logout}</button>
                </nav>
                {section === "analytics"?<AdminAnalytics lang={lang} onAccessLost={accessLost}/>:section === "compliance" ? <ComplianceAdmin/> : section === "users" ? <AdminDirectory lang={lang} t={t} onAccessLost={accessLost} /> :
                <div className="admin-columns">
                    <section>
                        <h2>
                            {w.reports}{" "}
                            <span className="count">{reports.length}</span>
                        </h2>
                        {!reports.length && (
                            <p className="empty-state">{w.empty}</p>
                        )}
                        {reports.map((r) => (
                            <article className="admin-case" key={r.id}>
                                <span className="badge">{r.targetType}</span>
                                <code>{r.targetId}</code>
                                <p>{r.reason}</p>
                                <time>
                                    {new Date(r.createdAt).toLocaleString(lang)}
                                </time>
                                <div>
                                    <button
                                        className="outline-button"
                                        onClick={() =>
                                            setAction({
                                                path: `/admin/reports/${r.id}`,
                                                resolution: "dismiss",
                                                label: w.dismiss,
                                                context: r.reason,
                                            })
                                        }
                                    >
                                        {w.dismiss}
                                    </button>
                                    <button
                                        className="outline-button danger"
                                        onClick={() =>
                                            setAction({
                                                path: `/admin/reports/${r.id}`,
                                                resolution: "hide",
                                                label: w.hide,
                                                context: `${r.targetType} ${r.targetId}: ${r.reason}`,
                                            })
                                        }
                                    >
                                        {w.hide}
                                    </button>
                                </div>
                            </article>
                        ))}
                        {reportCursor&&<button className="outline-button" disabled={moreBusy||busy} onClick={()=>void moreReports()}>{moreBusy?t.loading:lang==='ru'?'Ещё жалобы':lang==='de'?'Weitere Meldungen':'More reports'}</button>}
                    </section>
                    <section>
                        <h2>
                            {w.disputes}{" "}
                            <span className="count">{disputes.length}</span>
                        </h2>
                        {!disputes.length && (
                            <p className="empty-state">{w.empty}</p>
                        )}
                        {disputes.map((d) => (
                            <article className="admin-case" key={d.id}>
                                <h3>{d.title}</h3>
                                <code>{d.id}</code>
                                <p>{d.disputeReason}</p>
                                <dl>
                                    <dt>{w.customer}</dt>
                                    <dd>{d.customerId}</dd>
                                    <dt>{w.pro}</dt>
                                    <dd>{d.proId}</dd>
                                </dl>
                                <div>
                                    <button
                                        className="outline-button"
                                        onClick={() =>
                                            setAction({
                                                path: `/admin/disputes/${d.id}`,
                                                resolution: "resume",
                                                label: w.resume,
                                                context: `${d.title}: ${d.disputeReason}`,
                                            })
                                        }
                                    >
                                        {w.resume}
                                    </button>
                                    <button
                                        className="outline-button danger"
                                        onClick={() =>
                                            setAction({
                                                path: `/admin/disputes/${d.id}`,
                                                resolution: "cancel",
                                                label: w.cancel,
                                                context: `${d.title}: ${d.disputeReason}`,
                                            })
                                        }
                                    >
                                        {w.cancel}
                                    </button>
                                </div>
                            </article>
                        ))}
                    </section>
                </div>
                }
                </>
            )}
            {action && (
                <Modal
                    title={w.confirm}
                    closeLabel={t.close}
                    onClose={() => setAction(null)}
                >
                    <h2>{action.label}</h2>
                    <p className="task-description">{action.context}</p>
                    <div className="notice">
                        <Icon name="info" />
                        {w.confirmNote}
                    </div>
                    {error && <p className="error-banner">{error}</p>}
                    <button
                        className="primary-button full"
                        disabled={busy}
                        onClick={() => void resolve()}
                    >
                        {w.confirm}
                        <Icon name="check" />
                    </button>
                </Modal>
            )}
        </main>
    );
}
