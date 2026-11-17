"use client";
import Image from "next/image";
import { useEffect, useState } from "react";
import type { AdminAccount, Profile } from "../lib/server/contracts";
import type { Lang, Text } from "../lib/client/i18n";
import { errorText } from "../lib/client/i18n";
import { api } from "../lib/client/api";
import { directoryWords } from "../lib/client/admin-directory-text";
import Icon from "./Icon";
import Modal from "./Modal";
import "./admin-directory.css";

interface Page { users: AdminAccount[]; total: number; page: number; pageSize: number }
interface Detail { user: AdminAccount; profile: Profile | null }
export default function AdminDirectory({ lang, t, onAccessLost }: { lang: Lang; t: Text; onAccessLost: () => void }) {
    const w = directoryWords[lang];
    const [query, setQuery] = useState("");
    const [search, setSearch] = useState("");
    const [role, setRole] = useState("all");
    const [page, setPage] = useState(1);
    const [attempt, setAttempt] = useState(0);
    const [result, setResult] = useState<{ key: string; value: Page } | null>(null);
    const [failure, setFailure] = useState("");
    const [loading, setLoading] = useState(true);
    const [selected, setSelected] = useState<string | null>(null);
    const [detail, setDetail] = useState<Detail | null>(null);
    const [detailError, setDetailError] = useState("");
    const [detailAttempt, setDetailAttempt] = useState(0);
    const key = `${role}:${search}:${page}`;
    const data = result?.key === key ? result.value : null;
    useEffect(() => {
        let stale = false;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset the external request status before fetching a new filter/page; stale responses are ignored.
        setLoading(true); setFailure("");
        const params = new URLSearchParams({ role, page: String(page) });
        if (search) params.set("q", search);
        api<Page>(`/admin/users?${params}`).then((value) => {
            if (!stale) setResult({ key, value });
        }).catch((error: Error) => {
            if (stale) return;
            setResult(null);
            if (["AUTH_REQUIRED", "FORBIDDEN"].includes(error.message)) onAccessLost();
            else setFailure(errorText(error.message, t));
        }).finally(() => { if (!stale) setLoading(false); });
        return () => { stale = true; };
    }, [key, role, search, page, attempt, t, onAccessLost]);
    useEffect(() => {
        let stale = false;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Clear the previous account detail before requesting another account; stale responses are ignored.
        setDetail(null); setDetailError("");
        if (selected) api<Detail>(`/admin/users/${encodeURIComponent(selected)}`).then((value) => {
            if (!stale) setDetail(value);
        }).catch((error: Error) => {
            if (stale) return;
            if (["AUTH_REQUIRED", "FORBIDDEN"].includes(error.message)) onAccessLost();
            else setDetailError(errorText(error.message, t));
        });
        return () => { stale = true; };
    }, [selected, detailAttempt, t, onAccessLost]);
    const date = (value: string) => new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
    const number = (value: number) => new Intl.NumberFormat(lang).format(value);
    const current = detail?.user.id === selected ? detail : null;
    return (
        <section className="admin-directory">
            <form className="admin-directory-filters" onSubmit={(event) => { event.preventDefault(); setSearch(query.trim()); setPage(1); setAttempt(attempt + 1); }}>
                <label><span>{w.search}</span><input name="directorySearch" autoComplete="off" maxLength={100} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
                <label><span>{w.role}</span><select name="directoryRole" value={role} onChange={(event) => { setRole(event.target.value); setPage(1); }}><option value="all">{w.all}</option><option value="customer">{w.customers}</option><option value="pro">{w.pros}</option></select></label>
                <button className="primary-button" type="submit"><Icon name="search" size={18} />{w.find}</button>
            </form>
            {failure && <div className="error-banner" role="alert">{failure}<button className="text-button" onClick={() => setAttempt(attempt + 1)}>{t.retry}</button></div>}
            <p className="admin-directory-count" role="status">{loading ? t.loading : `${w.total}: ${number(data?.total || 0)}`}</p>
            <div className="admin-user-grid" aria-busy={loading}>
                {!loading && data?.users.length === 0 && <p className="empty-state">{w.empty}</p>}
                {!loading && data?.users.map((user) => <article className="admin-user-card" key={user.id}>
                    <div className="admin-user-heading"><span className="admin-user-icon"><Icon name={user.hasProfile ? "handyman" : "user"} size={23} /></span><div><h3>{user.name}</h3><span>{user.role === "pro" ? t.pro : t.customer}</span></div></div>
                    <code>{user.id}</code>
                    {user.googleEmail && <p className="admin-user-email">{user.googleEmail}</p>}
                    <p className="muted small">{w.created}: {date(user.createdAt)}</p>
                    {user.hasProfile && <span className={`badge ${user.profileHidden ? "admin-hidden" : ""}`}>{user.profileHidden ? w.hidden : w.visible}</span>}
                    <button className="outline-button full" onClick={() => setSelected(user.id)}>{w.open}<Icon name="arrow" size={16} /></button>
                </article>)}
            </div>
            {data && data.total > data.pageSize && <nav className="admin-directory-pages" aria-label={w.page}>
                <button className="outline-button" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>{w.previous}</button>
                <span>{w.page} {number(page)} / {number(Math.max(1, Math.ceil(data.total / data.pageSize)))}</span>
                <button className="outline-button" disabled={page * data.pageSize >= data.total || loading} onClick={() => setPage(page + 1)}>{w.next}</button>
            </nav>}
            {selected && <Modal title={w.open} closeLabel={t.close} onClose={() => setSelected(null)} wide>
                {detailError ? <div className="error-banner" role="alert">{detailError}<button className="text-button" onClick={() => setDetailAttempt(detailAttempt + 1)}>{t.retry}</button></div> : !current ? <p role="status">{t.loading}</p> : <div className="admin-user-detail">
                    <h2>{current.user.name}</h2><p className="muted">{current.user.role === "pro" ? t.pro : t.customer}</p>
                    {current.user.avatarUrl?.startsWith("https://") && <Image unoptimized className="avatar" src={current.user.avatarUrl} width={64} height={64} alt={current.user.name} referrerPolicy="no-referrer" />}
                    <h3>{w.account}</h3>
                    <dl><dt>ID</dt><dd><code>{current.user.id}</code></dd><dt>{w.created}</dt><dd>{date(current.user.createdAt)}</dd><dt>{w.providers}</dt><dd>{current.user.providers.join(", ") || "—"}</dd><dt>{w.email}</dt><dd>{current.user.googleEmail || "—"}</dd></dl>
                    {current.profile ? <>
                        <h3>{w.profile}</h3><p className="badge">{current.profile.hidden ? w.hidden : w.visible}</p>
                        <dl><dt>{w.category}</dt><dd>{t[current.profile.category]}</dd><dt>{w.price}</dt><dd>{new Intl.NumberFormat(lang, { style: "currency", currency: "RUB", maximumFractionDigits: 0 }).format(current.profile.priceFrom)}</dd><dt>{w.area}</dt><dd>{current.profile.area}</dd><dt>{w.coordinates}</dt><dd>{number(current.profile.lat)}, {number(current.profile.lng)}</dd><dt>{t.available}</dt><dd>{current.profile.available ? w.available : w.unavailable}</dd></dl>
                        <dl><dt>{t.review}</dt><dd>{number(current.profile.reviewCount)}{current.profile.reviewCount > 0 && ` · ★ ${new Intl.NumberFormat(lang, { minimumFractionDigits: 1 }).format(current.profile.rating)}`}</dd><dt>{t.completed}</dt><dd>{number(current.profile.completedCount)}</dd></dl>
                        <h3>{w.about}</h3><p className="task-description">{current.profile.bio}</p>
                    </> : <p className="notice">{w.noProfile}</p>}
                </div>}
            </Modal>}
        </section>
    );
}
