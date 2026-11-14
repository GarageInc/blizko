"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import type {
    Profile,
    Review,
    User,
    AuthProvider,
    Category,
} from "../lib/server/contracts";
import { api, post } from "../lib/client/api";
import {
    dictionaries,
    detectLanguage,
    errorText,
    reviewCountLabel,
    completedCountLabel,
    type Lang,
} from "../lib/client/i18n";
import {
    defaultCenter,
    demoProfiles,
    demoReviews,
    distanceKm,
} from "../lib/client/demo";
import Icon from "./Icon";
import { profileLocation } from "../lib/client/profile-location";
import Modal from "./Modal";
import TaskBoard from "./TaskBoard";
import type { WorkPoint } from "./LocalMap";
const LocalMap = dynamic(() => import("./LocalMap"), {
    ssr: false,
    loading: () => (
        <div className="map-skeleton">
            <span className="loading-ring" />
            BLIZKO MAP
        </div>
    ),
});
const categories = ["plumbing", "electrical", "handyman"] as const;
const districts = [
    {
        ru: "Хамовники",
        en: "Khamovniki",
        de: "Chamowniki",
        center: [55.744, 37.59] as [number, number],
    },
    {
        ru: "Пресня",
        en: "Presnensky",
        de: "Presnenski",
        center: [55.763, 37.564] as [number, number],
    },
    {
        ru: "Арбат",
        en: "Arbat",
        de: "Arbat",
        center: [55.749, 37.602] as [number, number],
    },
    {
        ru: "Басманный",
        en: "Basmanny",
        de: "Basmanny",
        center: [55.766, 37.666] as [number, number],
    },
];
type ModalKind =
    | "login"
    | "create"
    | "pro"
    | "how"
    | "area"
    | "profile"
    | "pricing"
    | "report"
    | null;
interface Me {
    isAdmin?: boolean;
    user: User | null;
    bidsToday: number;
    dailyBidLimit: number;
}
export default function Marketplace() {
    const [lang, setLang] = useState<Lang>("ru");
    const t = dictionaries[lang];
    const [tab, setTab] = useState<"pros" | "tasks" | "mine">("pros");
    const [modal, setModal] = useState<ModalKind>(null);
    const [profiles, setProfiles] = useState<Profile[]>([]);
    const [demo, setDemo] = useState(true);
    const [ready, setReady] = useState(false);
    const [loadError, setLoadError] = useState("");
    const [me, setMe] = useState<Me>({
        user: null,
        bidsToday: 0,
        dailyBidLimit: 10,
    });
    const [providers, setProviders] = useState<AuthProvider[]>([]);
    const [demoAvailable, setDemoAvailable] = useState(false);
    const [chatgptAvailable, setChatgptAvailable] = useState(false);
    const [category, setCategory] = useState<string>("all");
    const [query, setQuery] = useState("");
    const [search, setSearch] = useState("");
    const [onlyAvailable, setOnlyAvailable] = useState(false);
    const [onlyVerified, setOnlyVerified] = useState(false);
    const [sort, setSort] = useState("distance");
    const [center, setCenter] = useState<[number, number]>(defaultCenter);
    const [districtIndex, setDistrictIndex] = useState(0);
    const [profileCoords, setProfileCoords] = useState<[number, number] | null>(
        null,
    );
    const [selected, setSelected] = useState<string | null>("demo-1");
    const [reviews, setReviews] = useState<Review[]>([]);
    const [works, setWorks] = useState<WorkPoint[]>([]);
    const [mobileView, setMobileView] = useState<"list" | "map">("list");
    const [toast, setToast] = useState("");
    const [busy, setBusy] = useState(false);
    const [formError, setFormError] = useState("");
    const [taskRefresh, setTaskRefresh] = useState(0);
    const close = useCallback(() => {
        setModal(null);
        setFormError("");
    }, []);
    const notify = useCallback((s: string) => setToast(s), []);
    const refreshMe = useCallback(async () => {
        try {
            setMe(await api<Me>("/me"));
        } catch {}
    }, []);
    const loadProfiles = useCallback(async () => {
        setLoadError("");
        try {
            const r = await api<{ profiles: Profile[] }>("/profiles");
            setProfiles(r.profiles);
            if (r.profiles.length) {
                setDemo(false);
                setSelected(r.profiles[0].id);
            }
        } catch (e) {
            setLoadError((e as Error).message);
        } finally {
            setReady(true);
        }
    }, []);
    useEffect(() => {
        setLang(detectLanguage());
        void loadProfiles();
        void refreshMe();
        void api<{
            providers: AuthProvider[];
            demoAvailable: boolean;
            chatgptAvailable: boolean;
        }>("/auth/providers")
            .then((r) => {
                setProviders(r.providers);
                setDemoAvailable(r.demoAvailable);
                setChatgptAvailable(r.chatgptAvailable);
            })
            .catch(() => {});
    }, [loadProfiles, refreshMe]);
    useEffect(() => {
        document.documentElement.lang = lang;
        document.title = `${t.brand} — ${t.title} ${t.title2}`;
    }, [lang, t]);
    useEffect(() => {
        if (!toast) return;
        const timer = setTimeout(() => setToast(""), 5500);
        return () => clearTimeout(timer);
    }, [toast]);
    useEffect(() => {
        const code = new URLSearchParams(location.search).get("authError");
        if (code) {
            setToast(errorText(code, t));
            history.replaceState({}, "", location.pathname);
        }
    }, [t]);
    useEffect(() => {
        setFormError("");
    }, [modal]);
    const shown = useMemo(() => {
        const source = demo ? demoProfiles(t) : profiles;
        const q = search.toLocaleLowerCase(lang);
        return source
            .map((p) => ({
                ...p,
                distanceKm: distanceKm(center, [p.lat, p.lng]),
            }))
            .filter(
                (p) =>
                    (category === "all" || p.category === category) &&
                    (!onlyAvailable || p.available) &&
                    (!onlyVerified || p.completedCount > 0) &&
                    (p.distanceKm || 0) <= 30 &&
                    (!q ||
                        `${p.name} ${p.bio} ${p.area} ${t[p.category as "plumbing"] || p.category}`
                            .toLocaleLowerCase(lang)
                            .includes(q)),
            )
            .sort((a, b) =>
                sort === "rating"
                    ? b.rating - a.rating || b.reviewCount - a.reviewCount
                    : (a.distanceKm || 0) - (b.distanceKm || 0),
            );
    }, [
        demo,
        profiles,
        t,
        lang,
        search,
        category,
        onlyAvailable,
        onlyVerified,
        center,
        sort,
    ]);
    const allProfiles = demo ? demoProfiles(t) : profiles;
    const selectedProfile = allProfiles.find((p) => p.id === selected) || null;
    useEffect(() => {
        setReviews([]);
        setWorks([]);
        if (!selected || demo) {
            if (demo) setReviews(demoReviews(t));
            return;
        }
        let stale = false;
        api<{ profile: Profile; reviews: Review[]; works: WorkPoint[] }>(
            `/profiles/${encodeURIComponent(selected)}`,
        )
            .then((r) => {
                if (!stale) {
                    setReviews(r.reviews);
                    setWorks(r.works || []);
                }
            })
            .catch((e) => {
                if (!stale) notify(errorText((e as Error).message, t));
            });
        return () => {
            stale = true;
        };
    }, [selected, demo, t, notify, profiles]);
    function switchLanguage(next: Lang) {
        setLang(next);
        try {
            localStorage.setItem("blizko:language", next);
        } catch {}
    }
    function requireAuth(next: ModalKind, taskCategory?: Category) {
        if (next === "create" && taskCategory) setCategory(taskCategory);
        if (next === "pro") setProfileCoords(null);
        if (me.user) setModal(next);
        else {
            if (next === "create" || next === "pro") {
                try {
                    sessionStorage.setItem("blizko:intent", next);
                    if (next === "create")
                        sessionStorage.setItem(
                            "blizko:task-category",
                            taskCategory ??
                                (category === "all" ? "plumbing" : category),
                        );
                } catch {}
            }
            setModal("login");
        }
    }
    useEffect(() => {
        if (!me.user || !ready) return;
        try {
            const intent = sessionStorage.getItem("blizko:intent");
            sessionStorage.removeItem("blizko:intent");
            const taskCategory = sessionStorage.getItem("blizko:task-category");
            sessionStorage.removeItem("blizko:task-category");
            if (taskCategory && categories.some((c) => c === taskCategory))
                setCategory(taskCategory);
            if (intent === "create" || intent === "pro") setModal(intent);
        } catch {}
    }, [me.user?.id, ready]);
    function selectProfile(id: string) {
        setSelected(id);
        setModal("profile");
    }
    async function submit(
        e: React.FormEvent<HTMLFormElement>,
        path: string,
        method = "POST",
    ) {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const values = Object.fromEntries(form.entries());
        setBusy(true);
        setFormError("");
        try {
            const body =
                path === "/profile"
                    ? {
                          name: values.name,
                          bio: values.bio,
                          category: values.category,
                          priceFrom: Number(values.priceFrom),
                          area: values.area,
                          ...profileLocation(
                              userProfile,
                              profileCoords,
                              center,
                          ),
                          available: values.available === "on",
                      }
                    : {
                          title: values.title,
                          description: values.description,
                          category: values.category,
                          budget: values.budget ? Number(values.budget) : null,
                          area: values.area,
                          lat: center[0],
                          lng: center[1],
                      };
            await api(path, { method, body: JSON.stringify(body) });
            close();
            notify(path === "/profile" ? t.profileSaved : t.taskCreated);
            await refreshMe();
            await loadProfiles();
            if (path === "/tasks") {
                setTab("mine");
                setTaskRefresh((n) => n + 1);
            }
        } catch (e) {
            setFormError(errorText((e as Error).message, t));
        } finally {
            setBusy(false);
        }
    }
    async function localLogin(role: "customer" | "pro") {
        setBusy(true);
        try {
            await post("/auth/demo", { role });
            await refreshMe();
            close();
        } catch (e) {
            setFormError(errorText((e as Error).message, t));
        } finally {
            setBusy(false);
        }
    }
    function locate(closeAfter = true) {
        if (!navigator.geolocation) {
            notify(t.geoDenied);
            return;
        }
        navigator.geolocation.getCurrentPosition(
            (p) => {
                const point: [number, number] = [
                    p.coords.latitude,
                    p.coords.longitude,
                ];
                if (closeAfter) {
                    setCenter(point);
                    setDistrictIndex(-1);
                    close();
                } else {
                    setProfileCoords(point);
                    notify(t.locationUpdated);
                }
            },
            () => notify(t.geoDenied),
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
        );
    }
    const money = (v: number) =>
        new Intl.NumberFormat(lang, {
            style: "currency",
            currency: "RUB",
            maximumFractionDigits: 0,
        }).format(v);
    const areaName =
        districtIndex < 0 ? t.nearMe : districts[districtIndex][lang];
    const cityName =
        districtIndex < 0
            ? t.nearMe
            : lang === "ru"
              ? "Москва"
              : lang === "de"
                ? "Moskau"
                : "Moscow";
    const userProfile = profiles.find((p) => p.userId === me.user?.id);
    return (
        <div className="app">
            <header className="site-header">
                <a className="wordmark" href="/" aria-label="Blizko">
                    <span className="brand-symbol">
                        <Icon name="pin" size={25} />
                    </span>
                    {t.brand}
                    <span className="brand-period">.</span>
                </a>
                <nav className="main-nav" aria-label={t.specialists}>
                    <button
                        className={tab === "pros" ? "active" : ""}
                        onClick={() => setTab("pros")}
                    >
                        {t.specialists}
                    </button>
                    <button
                        className={tab === "tasks" ? "active" : ""}
                        onClick={() => setTab("tasks")}
                    >
                        {t.tasks}
                    </button>
                    <button onClick={() => setModal("how")}>
                        {t.how}
                        <Icon name="arrow" size={14} />
                    </button>
                </nav>
                <div className="header-actions">
                    <label className="language-select">
                        <Icon name="globe" size={17} />
                        <select
                            value={lang}
                            onChange={(e) =>
                                switchLanguage(e.target.value as Lang)
                            }
                            aria-label="Language / Язык / Sprache"
                        >
                            <option value="ru">RU</option>
                            <option value="en">EN</option>
                            <option value="de">DE</option>
                        </select>
                    </label>
                    <button
                        className="pro-link"
                        onClick={() => requireAuth("pro")}
                    >
                        {me.user?.role === "pro" ? t.account : t.become}
                    </button>
                    <button
                        className="compact-pro-link icon-button"
                        aria-label={t.become}
                        onClick={() => requireAuth("pro")}
                    >
                        <Icon name="handyman" size={20} />
                    </button>
                    <button
                        className="login-button"
                        onClick={() =>
                            me.user ? setTab("mine") : setModal("login")
                        }
                    >
                        <Icon name="user" size={17} />
                        <span>
                            {me.user ? me.user.name.split(" ")[0] : t.login}
                        </span>
                    </button>
                </div>
            </header>
            <main>
                <section className="hero">
                    <div className="hero-copy">
                        <p className="eyebrow">
                            <span className="tiny-star">✳</span>
                            {t.eyebrow}
                        </p>
                        <h1>
                            {t.title}
                            <br />
                            <span>{t.title2}</span>
                            <svg
                                className="hero-scribble"
                                width="72"
                                height="68"
                                viewBox="0 0 72 68"
                                fill="none"
                                aria-hidden="true"
                            >
                                <path
                                    d="m10 51 34-34M33 6l15 7 11-3M52 43l15-5M27 62l9-14"
                                    stroke="currentColor"
                                    strokeWidth="3"
                                    strokeLinecap="round"
                                />
                            </svg>
                        </h1>
                        <p className="hero-subtitle">{t.subtitle}</p>
                    </div>
                    <div className="hero-side">
                        <span className="zero">
                            0<span>%</span>
                        </span>
                        <div>
                            <h3>{t.free}</h3>
                            <p>{t.freeSub}</p>
                            <button onClick={() => setModal("pricing")}>
                                {t.future}
                                <Icon name="arrow" size={15} />
                            </button>
                        </div>
                        <span className="hero-stamp">
                            <Icon name="leaf" size={26} />
                        </span>
                    </div>
                </section>
                <div className="search-and-create">
                    <form
                        className="search-bar"
                        onSubmit={(e) => {
                            e.preventDefault();
                            setSearch(query);
                            setTab("pros");
                        }}
                    >
                        <div className="search-field">
                            <Icon name="search" size={22} />
                            <input
                                aria-label={t.search}
                                placeholder={t.search}
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                            />
                            {query && (
                                <button
                                    className="icon-button"
                                    type="button"
                                    aria-label={t.reset}
                                    onClick={() => {
                                        setQuery("");
                                        setSearch("");
                                    }}
                                >
                                    <Icon name="close" size={16} />
                                </button>
                            )}
                        </div>
                        <button
                            type="button"
                            className="location-field"
                            onClick={() => setModal("area")}
                        >
                            <Icon name="pin" size={19} />
                            <span>
                                {cityName}
                                <small>{areaName}</small>
                            </span>
                            <Icon name="chevron" size={14} />
                        </button>
                        <button className="search-submit" aria-label={t.find}>
                            <Icon name="arrow" size={22} />
                        </button>
                    </form>
                    <button
                        className="create-task-button"
                        onClick={() => requireAuth("create")}
                    >
                        <span className="create-plus">
                            <Icon name="plus" size={24} />
                        </span>
                        <span>
                            <strong>{t.create}</strong>
                            <small>{t.createSub}</small>
                        </span>
                        <Icon name="arrow" size={19} />
                    </button>
                </div>
                <div className="category-row">
                    <div className="category-pills">
                        <button
                            className={category === "all" ? "active" : ""}
                            onClick={() => {
                                setCategory("all");
                                setTab("pros");
                            }}
                        >
                            <Icon name="grid" size={17} />
                            {t.all}
                        </button>
                        {categories.map((c) => (
                            <button
                                className={category === c ? "active" : ""}
                                key={c}
                                onClick={() => {
                                    setCategory(c);
                                    setTab("pros");
                                }}
                            >
                                <Icon name={c} size={18} />
                                {t[c]}
                            </button>
                        ))}
                    </div>
                    <button
                        className="my-tasks-link"
                        onClick={() =>
                            me.user ? setTab("mine") : setModal("login")
                        }
                    >
                        <Icon name="bag" size={17} />
                        {t.myTasks}
                        {me.user && <span className="count">↗</span>}
                    </button>
                </div>
                {me.user?.role === "pro" && (
                    <div className="quota-bar">
                        <span>
                            <Icon name="spark" size={16} />
                            <b>
                                {Math.max(0, me.dailyBidLimit - me.bidsToday)}/
                                {me.dailyBidLimit}
                            </b>{" "}
                            {t.daily}
                        </span>
                        <span>{t.resets}</span>
                        <button onClick={() => setModal("pricing")}>
                            {t.paidTitle}
                            <Icon name="arrow" size={14} />
                        </button>
                    </div>
                )}
                {tab === "pros" ? (
                    <>
                        <div className="results-toolbar">
                            <div className="toggle-filters">
                                <label className="switch-label">
                                    <input
                                        type="checkbox"
                                        checked={onlyAvailable}
                                        onChange={(e) =>
                                            setOnlyAvailable(e.target.checked)
                                        }
                                    />
                                    <span className="switch" />
                                    {t.available}
                                    <i className="dot sage" />
                                </label>
                                <label className="work-filter">
                                    <input
                                        type="checkbox"
                                        checked={onlyVerified}
                                        onChange={(e) =>
                                            setOnlyVerified(e.target.checked)
                                        }
                                    />
                                    <Icon name="shield" size={17} />
                                    {t.verified}
                                </label>
                            </div>
                            <div className="data-mode">
                                <button
                                    className={!demo ? "active" : ""}
                                    onClick={() => {
                                        setDemo(false);
                                        setSelected(null);
                                    }}
                                >
                                    {t.realSwitch}
                                </button>
                                <button
                                    className={demo ? "active" : ""}
                                    onClick={() => {
                                        setDemo(true);
                                        setSelected("demo-1");
                                    }}
                                >
                                    {t.demo}
                                </button>
                            </div>
                        </div>
                        {loadError && (
                            <div className="error-banner" role="alert">
                                {errorText(loadError, t)}{" "}
                                <button onClick={() => void loadProfiles()}>
                                    {t.retry}
                                </button>
                            </div>
                        )}
                        {demo && (
                            <div className="demo-notice">
                                <Icon name="info" size={15} />
                                <span>{t.demoNotice}</span>
                            </div>
                        )}
                        <div className="mobile-map-toggle">
                            <button
                                className={
                                    mobileView === "list" ? "active" : ""
                                }
                                onClick={() => setMobileView("list")}
                            >
                                <Icon name="list" size={16} />
                                {t.list}
                            </button>
                            <button
                                className={mobileView === "map" ? "active" : ""}
                                onClick={() => setMobileView("map")}
                            >
                                <Icon name="map" size={16} />
                                {t.map}
                            </button>
                        </div>
                        <div className={`discovery-grid mobile-${mobileView}`}>
                            <section className="results-panel">
                                <div className="results-heading">
                                    <h2>
                                        {t.nearby}
                                        <span>{shown.length}</span>
                                    </h2>
                                    <label className="sort-select">
                                        <select
                                            value={sort}
                                            aria-label={t.recommended}
                                            onChange={(e) =>
                                                setSort(e.target.value)
                                            }
                                        >
                                            <option value="distance">
                                                {t.recommended}
                                            </option>
                                            <option value="rating">
                                                {t.ratingSort}
                                            </option>
                                        </select>
                                        <Icon name="chevron" size={14} />
                                    </label>
                                </div>
                                <div className="pro-list">
                                    {!ready ? (
                                        <div className="empty-state">
                                            {t.loading}
                                        </div>
                                    ) : shown.length ? (
                                        shown.map((p, i) => (
                                            <article
                                                className={`pro-card ${selected === p.id ? "selected" : ""}`}
                                                key={p.id}
                                                style={{
                                                    animationDelay: `${i * 60}ms`,
                                                }}
                                            >
                                                <div className="pro-main">
                                                    <button
                                                        className="avatar-button"
                                                        onClick={() =>
                                                            selectProfile(p.id)
                                                        }
                                                        aria-label={`${t.profile}: ${p.name}`}
                                                    >
                                                        <Avatar profile={p} />
                                                        <span
                                                            className={`availability-dot ${p.available ? "online" : ""}`}
                                                        />
                                                    </button>
                                                    <div className="pro-identity">
                                                        <div className="pro-name-row">
                                                            <button
                                                                onClick={() =>
                                                                    selectProfile(
                                                                        p.id,
                                                                    )
                                                                }
                                                            >
                                                                <h3>
                                                                    {p.name}
                                                                </h3>
                                                            </button>
                                                            {p.completedCount >
                                                                0 && (
                                                                <Icon
                                                                    name="shield"
                                                                    size={17}
                                                                    className="identity-shield"
                                                                />
                                                            )}
                                                        </div>
                                                        <p>
                                                            {t[
                                                                p.category as "plumbing"
                                                            ] || p.category}
                                                        </p>
                                                        <div className="pro-rating">
                                                            {p.reviewCount ? (
                                                                <>
                                                                    <span className="rating-star">
                                                                        ★
                                                                    </span>
                                                                    <strong>
                                                                        {p.rating.toFixed(
                                                                            1,
                                                                        )}
                                                                    </strong>
                                                                    <span>
                                                                        (
                                                                        {reviewCountLabel(
                                                                            p.reviewCount,
                                                                            lang,
                                                                        )}
                                                                        )
                                                                    </span>
                                                                </>
                                                            ) : (
                                                                <span>
                                                                    {t.noRating}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <button
                                                        className="card-arrow"
                                                        onClick={() =>
                                                            selectProfile(p.id)
                                                        }
                                                        aria-label={t.profile}
                                                    >
                                                        <Icon
                                                            name="arrow"
                                                            size={19}
                                                        />
                                                    </button>
                                                </div>
                                                <div className="pro-card-tags">
                                                    <span>
                                                        <Icon
                                                            name="pin"
                                                            size={14}
                                                        />
                                                        {p.distanceKm?.toFixed(
                                                            1,
                                                        )}{" "}
                                                        {t.distance}
                                                    </span>
                                                    <span
                                                        className={
                                                            p.available
                                                                ? "available-tag"
                                                                : "muted"
                                                        }
                                                    >
                                                        <i
                                                            className={`dot ${p.available ? "sage" : "gray"}`}
                                                        />
                                                        {p.available
                                                            ? t.today
                                                            : t.busy}
                                                    </span>
                                                </div>
                                                <div className="pro-card-bottom">
                                                    <span className="confirmed-mini">
                                                        <Icon
                                                            name="check"
                                                            size={14}
                                                        />
                                                        {completedCountLabel(
                                                            p.completedCount,
                                                            lang,
                                                        )}
                                                    </span>
                                                    <span>
                                                        {t.from}{" "}
                                                        <strong>
                                                            {money(p.priceFrom)}
                                                        </strong>
                                                    </span>
                                                </div>
                                                {p.promoted && (
                                                    <span className="promoted-label">
                                                        {t.promotion}
                                                    </span>
                                                )}
                                            </article>
                                        ))
                                    ) : (
                                        <div className="empty-state">
                                            <div className="empty-icon">
                                                <Icon name="map" size={32} />
                                            </div>
                                            <h3>{t.empty}</h3>
                                            <p>{t.emptySub}</p>
                                            <button
                                                className="outline-button"
                                                onClick={() => {
                                                    setCategory("all");
                                                    setQuery("");
                                                    setSearch("");
                                                    setOnlyAvailable(false);
                                                    setOnlyVerified(false);
                                                }}
                                            >
                                                {t.reset}
                                            </button>
                                            {!demo && (
                                                <button
                                                    className="text-button"
                                                    onClick={() =>
                                                        setDemo(true)
                                                    }
                                                >
                                                    {t.demoSwitch}
                                                    <Icon
                                                        name="arrow"
                                                        size={16}
                                                    />
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                                <div className="results-foot">
                                    <Icon name="shield" size={19} />
                                    <p>
                                        <strong>{t.trust}</strong>
                                        <span>{t.trustSub}</span>
                                    </p>
                                </div>
                            </section>
                            <section className="map-panel">
                                <LocalMap
                                    profiles={shown}
                                    selected={selected}
                                    center={center}
                                    onSelect={selectProfile}
                                    t={t}
                                    works={
                                        shown.some((p) => p.id === selected)
                                            ? works
                                            : []
                                    }
                                    demo={demo}
                                />
                                <button
                                    className="locate-button"
                                    onClick={() => locate()}
                                    aria-label={t.nearMe}
                                    title={t.nearMe}
                                >
                                    <Icon name="locate" size={21} />
                                </button>
                            </section>
                        </div>
                    </>
                ) : (
                    <TaskBoard
                        t={t}
                        lang={lang}
                        user={me.user}
                        mine={tab === "mine"}
                        onAuth={() => setModal("login")}
                        notify={notify}
                        onQuota={() => {
                            void refreshMe();
                            void loadProfiles();
                        }}
                        refreshKey={taskRefresh}
                    />
                )}
                <section className="bottom-strip">
                    <div className="bottom-copy">
                        <span className="bottom-icon">
                            <Icon name="message" size={24} />
                        </span>
                        <p>
                            <strong>{t.direct}</strong>
                            <span>{t.contactHint}</span>
                        </p>
                    </div>
                    <button onClick={() => setModal("how")}>
                        {t.how}
                        <Icon name="arrow" size={18} />
                    </button>
                </section>
            </main>
            <footer>
                <a href="/" className="footer-brand">
                    {t.brand}
                    <span>.</span>
                </a>
                <p>{t.footer}</p>
                <button onClick={() => setModal("pricing")}>
                    {t.paidTitle}
                    <Icon name="arrow" size={14} />
                </button>
                <span>© 2026 BLIZKO</span>
                {me.isAdmin && <a href="/admin">{t.admin}</a>}
                {me.user && (
                    <button
                        onClick={async () => {
                            try {
                                await post("/auth/logout");
                                await refreshMe();
                                if (chatgptAvailable)
                                    window.location.href =
                                        "/signout-with-chatgpt?return_to=/";
                            } catch (error) {
                                notify(errorText((error as Error).message, t));
                            }
                        }}
                    >
                        {t.logout}
                    </button>
                )}
            </footer>
            <nav className="mobile-bottom-nav" aria-label={t.mobileNavigation}>
                <button
                    className={tab === "pros" ? "active" : ""}
                    onClick={() => setTab("pros")}
                >
                    <Icon name="map" size={20} />
                    <span>{t.specialists}</span>
                </button>
                <button
                    className={tab === "tasks" ? "active" : ""}
                    onClick={() => setTab("tasks")}
                >
                    <Icon name="bag" size={20} />
                    <span>{t.tasks}</span>
                </button>
                <button
                    className={tab === "mine" ? "active" : ""}
                    onClick={() =>
                        me.user ? setTab("mine") : requireAuth("login")
                    }
                >
                    <Icon name="message" size={20} />
                    <span>{t.myTasks}</span>
                </button>
                <button onClick={() => requireAuth("pro")}>
                    <Icon name="user" size={20} />
                    <span>
                        {me.user?.role === "pro" ? t.account : t.become}
                    </span>
                </button>
            </nav>
            {toast && (
                <div className="toast" role="status">
                    <Icon name="info" size={19} />
                    <span>{toast}</span>
                    <button
                        className="icon-button"
                        aria-label={t.close}
                        onClick={() => setToast("")}
                    >
                        <Icon name="close" size={16} />
                    </button>
                </div>
            )}
            {modal && (
                <Modal
                    title={
                        modal === "profile" && selectedProfile
                            ? selectedProfile.name
                            : t[
                                  modal === "create"
                                      ? "create"
                                      : modal === "pro"
                                        ? "profileTitle"
                                        : modal === "area"
                                          ? "changeArea"
                                          : modal === "login"
                                            ? "joinTitle"
                                            : modal === "report"
                                              ? "report"
                                              : modal === "pricing"
                                                ? "paidTitle"
                                                : "howTitle"
                              ]
                    }
                    closeLabel={t.close}
                    onClose={close}
                    wide={modal === "profile" || modal === "how"}
                >
                    {modal === "login" && (
                        <div className="auth-content">
                            <div className="modal-symbol">
                                <Icon name="pin" size={28} />
                            </div>
                            <h2>{t.joinTitle}</h2>
                            <p className="muted">{t.joinSub}</p>
                            <div className="auth-providers">
                                {(lang === "ru"
                                    ? ["yandex", "vk", "google", "x"]
                                    : ["google", "x", "yandex", "vk"]
                                ).map((id) => {
                                    const p = providers.find(
                                        (p) => p.id === id,
                                    );
                                    return p?.available ? (
                                        <a
                                            key={id}
                                            className={`oauth-button provider-${id}`}
                                            href={p.url}
                                            target="_top"
                                        >
                                            <span className="provider-symbol">
                                                {id === "yandex"
                                                    ? "Я"
                                                    : id === "google"
                                                      ? "G"
                                                      : id === "vk"
                                                        ? "VK"
                                                        : "𝕏"}
                                            </span>
                                            {p.name}
                                            <Icon name="arrow" size={18} />
                                        </a>
                                    ) : (
                                        <div
                                            key={id}
                                            className="oauth-button disabled"
                                            aria-disabled="true"
                                        >
                                            <span className="provider-symbol">
                                                {id === "yandex"
                                                    ? "Я"
                                                    : id === "google"
                                                      ? "G"
                                                      : id === "vk"
                                                        ? "VK"
                                                        : "𝕏"}
                                            </span>
                                            <span>
                                                {p?.name ||
                                                    {
                                                        yandex: "Yandex",
                                                        google: "Google",
                                                        vk: "VK",
                                                        x: "X",
                                                    }[id]}
                                            </span>
                                            <small>{t.notConfigured}</small>
                                        </div>
                                    );
                                })}
                            </div>
                            <p className="small muted">{t.authSetup}</p>
                            {chatgptAvailable && (
                                <a
                                    className="outline-button full"
                                    href="/signin-with-chatgpt?return_to=/"
                                    target="_top"
                                >
                                    {t.chatgpt}
                                    <Icon name="arrow" size={16} />
                                </a>
                            )}
                            {demoAvailable && (
                                <div className="local-demo">
                                    <span>{t.localDemo}</span>
                                    <div>
                                        <button
                                            className="outline-button"
                                            disabled={busy}
                                            onClick={() =>
                                                void localLogin("customer")
                                            }
                                        >
                                            {t.customer}
                                        </button>
                                        <button
                                            className="outline-button"
                                            disabled={busy}
                                            onClick={() =>
                                                void localLogin("pro")
                                            }
                                        >
                                            {t.pro}
                                        </button>
                                    </div>
                                </div>
                            )}
                            {formError && (
                                <p className="error-banner">{formError}</p>
                            )}
                        </div>
                    )}
                    {modal === "create" && (
                        <>
                            <h2>{t.create}</h2>
                            <p className="muted">{t.createSub}</p>
                            <form onSubmit={(e) => void submit(e, "/tasks")}>
                                <label>
                                    {t.taskTitle}
                                    <input
                                        required
                                        name="title"
                                        minLength={5}
                                        maxLength={120}
                                        placeholder={t.exampleWork}
                                    />
                                </label>
                                <label>
                                    {t.category}
                                    <select
                                        name="category"
                                        defaultValue={
                                            category === "all"
                                                ? "plumbing"
                                                : category
                                        }
                                    >
                                        {categories.map((c) => (
                                            <option key={c} value={c}>
                                                {t[c]}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <label>
                                    {t.taskDescription}
                                    <textarea
                                        name="description"
                                        required
                                        minLength={10}
                                        maxLength={4000}
                                        placeholder={t.descriptionPlaceholder}
                                    />
                                </label>
                                <div className="form-row">
                                    <label>
                                        {t.area}
                                        <input
                                            name="area"
                                            defaultValue={areaName}
                                            required
                                            minLength={2}
                                            maxLength={120}
                                        />
                                    </label>
                                    <label>
                                        {t.budget}
                                        <input
                                            type="number"
                                            name="budget"
                                            min="0"
                                            max="10000000"
                                            placeholder="—"
                                        />
                                    </label>
                                </div>
                                <div className="notice">
                                    <Icon name="shield" />
                                    {t.publicArea}
                                </div>
                                {formError && (
                                    <p className="error-banner" role="alert">
                                        {formError}
                                    </p>
                                )}
                                <button
                                    className="primary-button full"
                                    disabled={busy}
                                >
                                    {busy ? t.loading : t.publish}
                                    <Icon name="arrow" />
                                </button>
                            </form>
                        </>
                    )}
                    {modal === "pro" && (
                        <>
                            <h2>{t.profileTitle}</h2>
                            <p className="muted">{t.profileSub}</p>
                            <form
                                onSubmit={(e) =>
                                    void submit(e, "/profile", "PATCH")
                                }
                            >
                                <label>
                                    {t.name}
                                    <input
                                        required
                                        name="name"
                                        minLength={2}
                                        maxLength={80}
                                        defaultValue={
                                            userProfile?.name || me.user?.name
                                        }
                                    />
                                </label>
                                <label>
                                    {t.category}
                                    <select
                                        name="category"
                                        defaultValue={
                                            userProfile?.category || "plumbing"
                                        }
                                    >
                                        {categories.map((c) => (
                                            <option key={c} value={c}>
                                                {t[c]}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <label>
                                    {t.bio}
                                    <textarea
                                        name="bio"
                                        required
                                        minLength={20}
                                        maxLength={2000}
                                        defaultValue={userProfile?.bio}
                                    />
                                </label>
                                <div className="form-row">
                                    <label>
                                        {t.area}
                                        <input
                                            name="area"
                                            defaultValue={
                                                userProfile?.area || areaName
                                            }
                                            required
                                            minLength={2}
                                            maxLength={120}
                                        />
                                    </label>
                                    <label>
                                        {t.priceFrom}
                                        <input
                                            name="priceFrom"
                                            type="number"
                                            min="0"
                                            max="10000000"
                                            defaultValue={
                                                userProfile?.priceFrom ?? 1000
                                            }
                                            required
                                        />
                                    </label>
                                </div>
                                <label className="check-label">
                                    <input
                                        type="checkbox"
                                        name="available"
                                        defaultChecked={
                                            userProfile?.available ?? true
                                        }
                                    />
                                    {t.available}
                                </label>
                                <div className="notice">
                                    <Icon name="pin" />
                                    {t.mapNote}:{" "}
                                    {profileCoords
                                        ? t.nearMe
                                        : userProfile?.area || areaName}
                                    .{" "}
                                    <button
                                        className="text-button"
                                        type="button"
                                        onClick={() => locate(false)}
                                    >
                                        {t.nearMe}
                                    </button>
                                </div>
                                {formError && (
                                    <p className="error-banner">{formError}</p>
                                )}
                                <button
                                    className="primary-button full"
                                    disabled={busy}
                                >
                                    {busy ? t.loading : t.save}
                                    <Icon name="check" />
                                </button>
                            </form>
                        </>
                    )}
                    {modal === "area" && (
                        <>
                            <h2>{t.changeArea}</h2>
                            <p className="muted">{cityName}</p>
                            <div className="area-options">
                                {districts.map((d, i) => (
                                    <button
                                        key={d.en}
                                        className={
                                            districtIndex === i ? "active" : ""
                                        }
                                        onClick={() => {
                                            setDistrictIndex(i);
                                            setCenter(d.center);
                                            close();
                                        }}
                                    >
                                        <Icon name="pin" />
                                        {d[lang]}
                                        {districtIndex === i ? (
                                            <Icon name="check" />
                                        ) : (
                                            <Icon name="arrow" />
                                        )}
                                    </button>
                                ))}
                            </div>
                            <button
                                className="outline-button full"
                                onClick={() => locate()}
                            >
                                <Icon name="locate" />
                                {t.nearMe}
                            </button>
                        </>
                    )}
                    {modal === "profile" && selectedProfile && (
                        <div className="profile-detail">
                            <div className="profile-top">
                                <Avatar profile={selectedProfile} />
                                <div>
                                    <span className="badge">
                                        {demo
                                            ? t.demo
                                            : selectedProfile.available
                                              ? t.today
                                              : t.busy}
                                    </span>
                                    <h2>{selectedProfile.name}</h2>
                                    <p>
                                        {
                                            t[
                                                selectedProfile.category as "plumbing"
                                            ]
                                        }{" "}
                                        · {selectedProfile.area}
                                    </p>
                                    <div className="pro-rating">
                                        <span className="rating-star">★</span>
                                        <strong>
                                            {selectedProfile.reviewCount
                                                ? selectedProfile.rating.toFixed(
                                                      1,
                                                  )
                                                : "—"}
                                        </strong>
                                        <span>
                                            {reviewCountLabel(
                                                selectedProfile.reviewCount,
                                                lang,
                                            )}
                                        </span>
                                    </div>
                                </div>
                            </div>
                            {demo && (
                                <div className="demo-notice">
                                    <Icon name="info" size={16} />
                                    {t.readOnlyDemo}
                                </div>
                            )}
                            <div className="profile-stats">
                                <div>
                                    <strong>
                                        {selectedProfile.completedCount}
                                    </strong>
                                    <span>{t.completed}</span>
                                </div>
                                <div>
                                    <strong>
                                        {money(selectedProfile.priceFrom)}
                                    </strong>
                                    <span>
                                        {t.from} · {t.perJob}
                                    </span>
                                </div>
                                <div>
                                    <strong>
                                        {distanceKm(center, [
                                            selectedProfile.lat,
                                            selectedProfile.lng,
                                        ]).toFixed(1)}{" "}
                                        {lang === "ru" ? "км" : "km"}
                                    </strong>
                                    <span>{selectedProfile.area}</span>
                                </div>
                            </div>
                            <h3>{t.about}</h3>
                            <p className="bio-copy">{selectedProfile.bio}</p>
                            <h3>{t.works}</h3>
                            <ul className="public-work-list">
                                {demo ? (
                                    <li>
                                        <Icon name="pin" size={18} />
                                        <div>
                                            <strong>{t.exampleWork}</strong>
                                            <span>
                                                {t.demo} · {t.sampleArea}
                                            </span>
                                        </div>
                                    </li>
                                ) : works.length ? (
                                    works.map((work) => (
                                        <li key={work.id}>
                                            <Icon name="pin" size={18} />
                                            <div>
                                                <strong>
                                                    {t[
                                                        work.taskTitle as "plumbing"
                                                    ] || t.worksLegend}
                                                </strong>
                                                <span>
                                                    {work.completedAt
                                                        ? new Date(
                                                              work.completedAt,
                                                          ).toLocaleDateString(
                                                              lang,
                                                              {
                                                                  day: "numeric",
                                                                  month: "long",
                                                                  year: "numeric",
                                                              },
                                                          )
                                                        : ""}{" "}
                                                    · {t.proof}
                                                </span>
                                            </div>
                                        </li>
                                    ))
                                ) : (
                                    <li className="muted small">
                                        {t.noPublicWorks}
                                    </li>
                                )}
                            </ul>
                            <div className="section-inline">
                                <h3>{t.review}</h3>
                                <span className="count">
                                    {selectedProfile.reviewCount}
                                </span>
                            </div>
                            {reviews.length ? (
                                reviews.map((r) => (
                                    <div className="review-card" key={r.id}>
                                        <div className="review-header">
                                            <div>
                                                <strong>{r.authorName}</strong>
                                                <span>
                                                    {t[
                                                        r.taskTitle as "plumbing"
                                                    ] || r.taskTitle}
                                                </span>
                                            </div>
                                            <time>
                                                {new Date(
                                                    r.createdAt,
                                                ).toLocaleDateString(lang, {
                                                    day: "numeric",
                                                    month: "long",
                                                })}
                                            </time>
                                        </div>
                                        <span className="stars">
                                            {"★".repeat(r.rating)}
                                        </span>
                                        <p>{r.comment}</p>
                                        <span className="badge">
                                            <Icon name="check" size={14} />
                                            {t.proof}
                                        </span>
                                    </div>
                                ))
                            ) : (
                                <p className="muted">{t.noReviews}</p>
                            )}
                            <div className="notice">
                                <Icon name="shield" />
                                {t.proofNote}
                            </div>
                            <button
                                className="primary-button full"
                                onClick={() => {
                                    if (demo) notify(t.demoAction);
                                    requireAuth(
                                        "create",
                                        selectedProfile.category,
                                    );
                                }}
                            >
                                {t.invite}
                                <Icon name="arrow" />
                            </button>
                            {!demo && (
                                <button
                                    className="text-button report-button"
                                    onClick={() => requireAuth("report")}
                                >
                                    <Icon name="flag" size={14} />
                                    {t.report}
                                </button>
                            )}
                        </div>
                    )}
                    {modal === "how" && (
                        <>
                            <p className="eyebrow">
                                NEIGHBOURS HELP NEIGHBOURS
                            </p>
                            <h2>{t.howTitle}</h2>
                            <div className="how-steps">
                                {[
                                    {
                                        title: t.step1,
                                        body: t.step1Sub,
                                        icon: "map",
                                    },
                                    {
                                        title: t.step2,
                                        body: t.step2Sub,
                                        icon: "message",
                                    },
                                    {
                                        title: t.step3,
                                        body: t.step3Sub,
                                        icon: "star",
                                    },
                                ].map((s, i) => (
                                    <div className="how-step" key={s.title}>
                                        <span className="step-number">
                                            0{i + 1}
                                        </span>
                                        <Icon name={s.icon} size={34} />
                                        <h3>{s.title}</h3>
                                        <p>{s.body}</p>
                                    </div>
                                ))}
                            </div>
                            <div className="notice">
                                <Icon name="shield" />
                                {t.proofNote}
                            </div>
                            <button
                                className="primary-button"
                                onClick={() => requireAuth("create")}
                            >
                                {t.create}
                                <Icon name="arrow" />
                            </button>
                        </>
                    )}
                    {modal === "pricing" && (
                        <div className="pricing-content">
                            <span className="pricing-zero">0%</span>
                            <h2>{t.paidTitle}</h2>
                            <p>{t.paidCopy}</p>
                            <div className="notice">
                                <Icon name="shield" />
                                {t.trustSub}
                            </div>
                            <button
                                className="primary-button full"
                                onClick={close}
                            >
                                {t.choose}
                                <Icon name="arrow" />
                            </button>
                        </div>
                    )}
                    {modal === "report" && (
                        <>
                            <h2>{t.report}</h2>
                            <form
                                onSubmit={async (e) => {
                                    e.preventDefault();
                                    const f = new FormData(e.currentTarget);
                                    setBusy(true);
                                    try {
                                        await post("/reports", {
                                            targetType: "profile",
                                            targetId: selected,
                                            reason: f.get("reason"),
                                        });
                                        close();
                                        notify(t.reportSent);
                                    } catch (e) {
                                        setFormError(
                                            errorText((e as Error).message, t),
                                        );
                                    } finally {
                                        setBusy(false);
                                    }
                                }}
                            >
                                <label>
                                    {t.reportReason}
                                    <textarea
                                        name="reason"
                                        required
                                        minLength={10}
                                        maxLength={2000}
                                    />
                                </label>
                                {formError && (
                                    <p className="error-banner">{formError}</p>
                                )}
                                <button
                                    className="primary-button"
                                    disabled={busy}
                                >
                                    {t.send}
                                </button>
                            </form>
                        </>
                    )}
                </Modal>
            )}
        </div>
    );
}
function Avatar({ profile }: { profile: Profile }) {
    return profile.avatarUrl ? (
        <img
            className="avatar"
            src={profile.avatarUrl}
            alt=""
            width="72"
            height="72"
        />
    ) : (
        <span className="avatar avatar-initials" aria-hidden="true">
            {profile.name
                .split(" ")
                .map((n) => n[0])
                .slice(0, 2)
                .join("")}
        </span>
    );
}
