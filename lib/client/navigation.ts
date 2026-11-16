import type { Category } from "../server/contracts";
export type Dialog =
    | "login"
    | "create"
    | "pro"
    | "how"
    | "area"
    | "profile"
    | "pricing"
    | "report"
    | null;
export interface AppRoute {
    tab: "pros" | "tasks" | "mine" | "chats";
    dialog: Dialog;
    pro: string | null;
    task: string | null;
    category: Category | "all";
    q: string;
    lat: number | null;
    lng: number | null;
    district: number;
    radiusKm: number;
    areaLabel: string;
    available: boolean;
    verified: boolean;
    sort: "distance" | "rating";
    view: "map" | "list";
}
const dialogs = [
    "login",
    "create",
    "pro",
    "how",
    "area",
    "profile",
    "pricing",
    "report",
];
export const defaultRoute: AppRoute = {
    tab: "pros",
    dialog: null,
    pro: null,
    task: null,
    category: "all",
    q: "",
    lat: null,
    lng: null,
    district: 0,
    radiusKm: 30,
    areaLabel: "",
    available: false,
    verified: false,
    sort: "distance",
    view: "map",
};
export function parseRoute(search: string): AppRoute {
    const p = new URLSearchParams(search);
    const id = (key: string) => {
        const v = p.get(key);
        return v && /^[\w-]{1,128}$/.test(v) ? v : null;
    };
    const pro = id("pro"),
        task = id("task");
    const dialog: Dialog = pro
        ? "profile"
        : dialogs.includes(p.get("dialog") || "") &&
            p.get("dialog") !== "profile"
          ? (p.get("dialog") as Dialog)
          : null;
    const rawLat = p.get("lat"),
        rawLng = p.get("lng"),
        lat = rawLat !== null ? Number(rawLat) : NaN,
        lng = rawLng !== null ? Number(rawLng) : NaN;
    const hasPoint =
        Number.isFinite(lat) &&
        Math.abs(lat) <= 90 &&
        Number.isFinite(lng) &&
        Math.abs(lng) <= 180;
    const district = Number(p.get("district") ?? 0);
    return {
        ...defaultRoute,
        lat: hasPoint ? Math.round(lat * 100) / 100 : null,
        lng: hasPoint ? Math.round(lng * 100) / 100 : null,
        district: [-1, 0, 1, 2, 3].includes(district) ? district : 0,
        radiusKm: Math.min(100, Math.max(1, Number(p.get("radiusKm")) || 30)),
        tab:
            p.get("tab") === "chats" && !task ? "chats" :
            p.get("tab") === "mine"
                ? "mine"
                : p.get("tab") === "tasks" || task
                  ? "tasks"
                  : "pros",
        dialog,
        pro,
        task: dialog ? null : task,
        category: ["plumbing", "electrical", "handyman"].includes(
            p.get("category") || "",
        )
            ? (p.get("category") as Category)
            : "all",
        areaLabel: (p.get("area") || "").replace(/[\x00-\x1f\x7f]/g, "").slice(0, 160),
        q: (p.get("q") || "").slice(0, 100),
        available: p.get("available") === "1",
        verified: p.get("verified") === "1",
        sort: p.get("sort") === "rating" ? "rating" : "distance",
        view: p.get("view") === "list" ? "list" : "map",
    };
}
export function routeUrl(current: string, route: AppRoute): string {
    const p = new URLSearchParams(current);
    for (const k of [
        "tab",
        "dialog",
        "pro",
        "task",
        "category",
        "q",
        "available",
        "verified",
        "sort",
        "view",
        "lat",
        "lng",
        "district",
        "radiusKm",
        "area",
    ])
        p.delete(k);
    if (route.tab !== "pros") p.set("tab", route.tab);
    if (route.dialog && route.dialog !== "profile")
        p.set("dialog", route.dialog);
    if (route.dialog === "profile" && route.pro) p.set("pro", route.pro);
    if (route.task && !route.dialog) p.set("task", route.task);
    if (route.lat !== null && route.lng !== null) {
        p.set("lat", String(Math.round(route.lat * 100) / 100));
        p.set("lng", String(Math.round(route.lng * 100) / 100));
    }
    if (route.district !== 0) p.set("district", String(route.district));
    if (route.areaLabel) p.set("area",route.areaLabel);
    if (route.radiusKm !== 30) p.set("radiusKm", String(route.radiusKm));
    if (route.category !== "all") p.set("category", route.category);
    if (route.q) p.set("q", route.q);
    if (route.available) p.set("available", "1");
    if (route.verified) p.set("verified", "1");
    if (route.sort !== "distance") p.set("sort", route.sort);
    if (route.view !== "map") p.set("view", route.view);
    return `/${p.size ? `?${p}` : ""}`;
}
