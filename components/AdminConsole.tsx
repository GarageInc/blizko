"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/client/api";
import {
    dictionaries,
    detectLanguage,
    errorText,
    type Lang,
} from "../lib/client/i18n";
import type { Task } from "../lib/server/contracts";
import Icon from "./Icon";
import Modal from "./Modal";
const words = {
    ru: {
        title: "Рабочее место оператора",
        subtitle:
            "Жалобы и споры. Доступ определяется серверным списком администраторов.",
        reports: "Жалобы",
        disputes: "Споры по заданиям",
        empty: "Открытых обращений нет",
        hide: "Скрыть объект",
        dismiss: "Отклонить жалобу",
        resume: "Вернуть в работу",
        cancel: "Закрыть без выполнения",
        confirm: "Подтвердить действие",
        confirmNote:
            "Проверьте объект и причину обращения. Возврат в работу снова потребует подтверждения выполнения заказчиком.",
        restricted:
            "Нужны права оператора. Войдите в разрешённую учётную запись и настройте ADMIN_USER_IDS на сервере.",
        home: "К сервису",
        reason: "Причина",
        target: "Объект",
        customer: "Заказчик",
        pro: "Исполнитель",
    },
    en: {
        title: "Operator workspace",
        subtitle:
            "Reports and disputes. Access requires a server-managed admin allowlist.",
        reports: "Reports",
        disputes: "Task disputes",
        empty: "No open cases",
        hide: "Hide content",
        dismiss: "Dismiss report",
        resume: "Resume work",
        cancel: "Close without completion",
        confirm: "Confirm action",
        confirmNote:
            "Review the target and reason. Resuming work still requires the customer to confirm completion.",
        restricted:
            "Operator access required. Sign in with an allowed account and configure ADMIN_USER_IDS on the server.",
        home: "Back to Blizko",
        reason: "Reason",
        target: "Target",
        customer: "Customer",
        pro: "Professional",
    },
    de: {
        title: "Arbeitsplatz für Moderation",
        subtitle:
            "Meldungen und Konflikte. Zugriff nur für serverseitig freigegebene Administratoren.",
        reports: "Meldungen",
        disputes: "Auftragskonflikte",
        empty: "Keine offenen Fälle",
        hide: "Inhalt ausblenden",
        dismiss: "Meldung ablehnen",
        resume: "Arbeit fortsetzen",
        cancel: "Ohne Abschluss schließen",
        confirm: "Aktion bestätigen",
        confirmNote:
            "Ziel und Grund prüfen. Nach Fortsetzung muss der Kunde den Abschluss bestätigen.",
        restricted:
            "Moderatorzugriff erforderlich. Mit freigegebenem Konto anmelden und ADMIN_USER_IDS am Server einrichten.",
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
    const [disputes, setDisputes] = useState<Dispute[]>([]);
    const [action, setAction] = useState<Action | null>(null);
    const [busy, setBusy] = useState(false);
    const load = useCallback(async () => {
        setError("");
        setLoading(true);
        try {
            const me = await api<{ isAdmin: boolean }>("/me");
            setAllowed(me.isAdmin);
            if (!me.isAdmin) return;
            const [reports, disputes] = await Promise.all([
                api<{ reports: Report[] }>("/admin/reports"),
                api<{ disputes: Dispute[] }>("/admin/disputes"),
            ]);
            setReports(reports.reports.filter((r) => r.status === "open"));
            setDisputes(disputes.disputes);
        } catch (e) {
            setError(errorText((e as Error).message, t));
        } finally {
            setLoading(false);
        }
    }, [t]);
    useEffect(() => {
        setLang(detectLanguage());
    }, []);
    useEffect(() => {
        void load();
    }, [load]);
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
            setError(errorText((e as Error).message, t));
        } finally {
            setBusy(false);
        }
    }
    return (
        <main className="admin-shell">
            <a className="text-button" href="/">
                <Icon name="arrow" style={{ transform: "rotate(180deg)" }} />
                {w.home}
            </a>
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
            {error && (
                <div className="error-banner" role="alert">
                    {error}
                </div>
            )}
            {loading ? (
                <p>{t.loading}</p>
            ) : !allowed ? (
                <div className="notice">
                    <Icon name="shield" />
                    {w.restricted}
                </div>
            ) : (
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
