"use client";
import Image from "next/image";
// Marketplace links intentionally leave the document so beforeunload protects unsaved drafts.
function DocumentLink(props: React.ComponentProps<"a">) { return <a {...props}/>; }
class PhotoDraftQueue implements PhotoDraftStore {
    generation = 0;
    entries: PhotoDraftStore['entries'] = new Map();
    reset() { this.generation++; this.entries.clear(); }
}
import { useEffectEvent, useSyncExternalStore, useLayoutEffect, useCallback, useEffect, useMemo, useState, useRef } from "react";
import dynamic from "next/dynamic";
import type {
    Profile,
    Review,
    User,
    AuthProvider,
    Category,
} from "../lib/server/contracts";
import { api, post, isUncertain } from "../lib/client/api";
import {
    canApplyEntryLocation,
    createEntryLocator,
    requestApproximateLocation,
} from "../lib/client/geolocation";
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
    distanceKm,
} from "../lib/client/geography";
import Icon from "./Icon";
import NeighborhoodInsights from "./NeighborhoodInsights";
import ExampleProfileDetails from "./ExampleProfileDetails";
import { createExampleCatalog, shouldShowExampleCatalog } from "../lib/client/example-catalog";
import { exampleWords } from "../lib/client/example-text";
import { discoveryWords, taskSuggestions } from "../lib/client/discovery-text";
import { useAppRoute } from "../lib/client/use-app-route";
import {growthWords} from "../lib/client/growth-text";
import Portfolio from "./Portfolio";
import ProcessingConsent from "./ProcessingConsent";
import {webAnalytics,webContext} from '../lib/client/analytics';
import {analyticsCategory,analyticsWords} from '../lib/client/analytics-preferences';
import {bucket} from '../lib/analytics/contract';
import AnalyticsSettings from './AnalyticsSettings';
import TaskPreparation from "./TaskPreparation";
import {experienceWords} from "../lib/client/experience-text";
import PublicProfileSettings from "./PublicProfileSettings";
import type {PhotoDraftStore} from "./TaskPhotos";
import { notificationPath } from "../lib/client/mobile-navigation";
import { parseRoute, routeUrl, type Dialog } from "../lib/client/navigation";
import { uxWords, serviceMatches } from "../lib/client/ux-text";
import { visibleProfile } from "../lib/client/guest-profile";
import type { TaskDrafts } from "../lib/client/task-drafts";
import { createRequestGate } from "../lib/client/request-gate";
import { profileLocation } from "../lib/client/profile-location";
import Modal from "./Modal";
import MobileInstall from "./MobileInstall";
import TaskBoard from "./TaskBoard";
import CitySearch from "./CitySearch";
import VisitsBoard from "./VisitsBoard";
import ChatInbox from "./ChatInbox";
import NotificationSettings, { logoutCurrentDevice, NotificationFeed } from "./NotificationSettings";
import type { ChatDraft } from "../lib/client/chat-text";
import type { Visit } from "../lib/server/visits";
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
const EMPTY_WORKS: WorkPoint[] = [];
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
type ModalKind = Dialog;
interface Me {
    isAdmin?: boolean;
    user: User | null;
    bidsToday: number;
    dailyBidLimit: number;
}
export default function Marketplace() {
    const [lang, setLang] = useState<Lang>("ru");
    const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
    const mobileWords = {
        ru: { filters: "Фильтры", create: "Создать", profile: "Профиль", hideDemo: "Скрыть", demo: "Знакомство с сервисом" },
        en: { filters: "Filters", create: "Post", profile: "Profile", hideDemo: "Hide", demo: "Explore the service" },
        de: { filters: "Filter", create: "Erstellen", profile: "Profil", hideDemo: "Ausblenden", demo: "Den Dienst entdecken" },
    }[lang];
    const t = dictionaries[lang];
    const growth=growthWords[lang];
    const [favoriteIds,setFavoriteIds]=useState<string[]>([]),[onlyFavorites,setOnlyFavorites]=useState(false),[favoriteBusy,setFavoriteBusy]=useState<string|null>(null);
    const [profilesCursor,setProfilesCursor]=useState<string|null>(null),[profilesMoreBusy,setProfilesMoreBusy]=useState(false),[profilesMoreError,setProfilesMoreError]=useState(false);
    const profilesMoreLock=useRef(false),favoriteLock=useRef(false),favoriteVersion=useRef(0);
    const profilesQuery=useRef(""),profilesGeneration=useRef(0);
    const u = uxWords[lang];
    const d = discoveryWords[lang];
    const examples = exampleWords[lang];
    const experience = experienceWords[lang];
    const { route, navigate, dismiss } = useAppRoute();
    const routeRef = useRef(route);
    useLayoutEffect(() => { routeRef.current = route; }, [route]);
    const entryLocator = useRef(createEntryLocator());
    const locationGate = useRef(createRequestGate());
    const mounted = useRef(false);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);
    const tab = route.tab,
        modal = route.dialog;
    const setTab = (tab: typeof route.tab) => {
        navigate({ tab, dialog: null, pro: null, task: null });
    };
    const setModal = (dialog: Dialog) =>
        navigate({ dialog, pro: null, task: null });

    const [profiles, setProfiles] = useState<Profile[]>([]);
    const [examplesLoaded, setExamplesLoaded] = useState(false);
    const [examplesEnabled, setExamplesEnabled] = useState(true);
    const [exampleSeed, setExampleSeed] = useState(42);
    useEffect(() => {
        let seed = Math.floor(Math.random() * 4294967296);
        try {
            const saved = sessionStorage.getItem("blizko:example-seed:v1");
            const parsed = saved === null ? NaN : Number(saved);
            if (Number.isInteger(parsed) && parsed >= 0 && parsed < 4294967296) seed = parsed;
            sessionStorage.setItem("blizko:example-seed:v1", String(seed));
        } catch {}
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Read the session example seed after hydration; deterministic seed is used for SSR.
        setExampleSeed(seed);
    }, []);
    const [identityReady, setIdentityReady] = useState(false);
    const [returnTask, setReturnTask] = useState<string | null>(null);
    const [ownProfile, setOwnProfile] = useState<Profile | null>(null);
    const [ownProfileActor, setOwnProfileActor] = useState<string | null>(null);
    const identityGate = useRef(createRequestGate());
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailProfile, setDetailProfile] = useState<Profile | null>(null);
    const [joinedVisit,setJoinedVisit]=useState<Visit|null>(null);
    const [pendingVisitId,setPendingVisitId]=useState<string|null>(null);
    const [inboxChat,setInboxChat]=useState<{taskId:string;proId:string}|null>(null);
    const [invitedProId, setInvitedProId] = useState<string | null>(null);
    const [taskDraft, setTaskDraft] = useState<Record<string, string>>({});
    const taskDraftDirty=Object.values(taskDraft).some(value=>value.trim().length>0);
    const [publicationDirty,setPublicationDirty]=useState(false);
    const [profileDirty, setProfileDirty] = useState(false);
    const [profileDraft, setProfileDraft] = useState<Record<string, string>>(
        {},
    );
    const [taskDrafts] = useState<TaskDrafts>(() => new Map());
    const [mapPoint,setMapPoint]=useState<{lat:number;lng:number;west?:number;south?:number;east?:number;north?:number}|null>(null);
    const [searchViewport,setSearchViewport]=useState<typeof mapPoint>(null);
    const [unread,setUnread]=useState(0);
    const [taskLocked,setTaskLocked]=useState(false);
    const pendingTask=useRef<{fingerprint:string;clientId:string}|null>(null);
    const words = {ru:{messages:"Сообщения",empty:"Опишите задачу и удобное время",here:"Искать здесь",point:"Укажите точку на карте или координаты",time:"Когда нужна помощь?",account:"Аккаунт"},en:{messages:"Messages",empty:"Describe your task and preferred time",here:"Search here",point:"Choose a map point or enter coordinates",time:"When do you need help?",account:"Account"},de:{messages:"Nachrichten",empty:"Aufgabe und Wunschtermin beschreiben",here:"Hier suchen",point:"Kartenpunkt wählen oder Koordinaten eingeben",time:"Wann benötigen Sie Hilfe?",account:"Konto"}}[lang];
    const [chatDrafts]=useState(() => new Map<string,ChatDraft>());
    const [photoDrafts]=useState(() => new PhotoDraftQueue());
    useEffect(() => {
        const protect = (event: BeforeUnloadEvent) => {
            if (
                !photoDrafts.entries.size &&
                !profileDirty && !publicationDirty &&
                !taskDraftDirty &&
                ![...chatDrafts.values()].some(d => d.body || d.uploads.length || d.pendingSend || d.pendingQuote || d.quote) &&
                ![...taskDrafts.values()].some(
                    (d) => d.message || d.bidMessage || d.comment || d.price,
                )
            )
                return;
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", protect);
        return () => window.removeEventListener("beforeunload", protect);
    }, [profileDirty, publicationDirty, taskDraftDirty, photoDrafts, chatDrafts, taskDrafts]);
    useEffect(()=>{
        if(!('serviceWorker' in navigator))return;
        const open=(event:MessageEvent)=>{
            const source=event.source as ServiceWorker|null;
            if(!source||new URL(source.scriptURL,location.origin).href!==new URL('/sw.js',location.origin).href||event.data?.type!=='BLIZKO_OPEN_TASK')return;
            const path=notificationPath(event.data.path,location.origin);if(!path)return;
            event.ports[0]?.postMessage({handled:true});
            const dirty=photoDrafts.entries.size||publicationDirty||profileDirty||taskDraftDirty||[...chatDrafts.values()].some(d=>d.body||d.uploads.length||d.pendingSend||d.pendingQuote||d.quote)||[...taskDrafts.values()].some(d=>d.message||d.bidMessage||d.comment||d.price);
            if(dirty&&!window.confirm(lang==='ru'?'Перейти к уведомлению? Несохранённые изменения останутся в этой сессии.':lang==='de'?'Zur Benachrichtigung wechseln? Entwürfe bleiben in dieser Sitzung erhalten.':'Open notification? Drafts will remain in this session.'))return;
            navigate({...parseRoute(path.split('?')[1]||''),dialog:null,pro:null});
        };
        navigator.serviceWorker.addEventListener('message',open);return()=>navigator.serviceWorker.removeEventListener('message',open);
    },[profileDirty,publicationDirty,taskDraftDirty,lang,navigate,photoDrafts,chatDrafts,taskDrafts]);
    const profileGate = useRef(createRequestGate());
    const [ready, setReady] = useState(false);
    const [loadError, setLoadError] = useState("");
    const [me, setMe] = useState<Me>({
        user: null,
        bidsToday: 0,
        dailyBidLimit: 10,
    });
    const viewerId = me.user?.id;
    const [analyticsSettings,setAnalyticsSettings]=useState(false);
    const tracking=useSyncExternalStore(webAnalytics.subscribe,webAnalytics.isActive,()=>false);
    const [providersLoaded,setProvidersLoaded]=useState(false);
    useLayoutEffect(()=>{if(identityReady)webAnalytics.setIdentity(viewerId||null);},[identityReady,viewerId]);
    useEffect(()=>{webAnalytics.setContext(webContext(lang));},[lang]);
    const actorRef = useRef(viewerId);
    useLayoutEffect(() => { actorRef.current = me.user?.id; }, [me.user?.id]);
    const [providers, setProviders] = useState<AuthProvider[]>([]);
    const [demoAvailable, setDemoAvailable] = useState(false);
    const [chatgptAvailable, setChatgptAvailable] = useState(false);
    const category = route.category;
    const setCategory = (category: string) =>
        navigate({ category: category as typeof route.category });
    const [query, setQuery] = useState("");
    const search = route.q;
    const setSearch = (q: string) => navigate({ q });
    const onlyAvailable = route.available;
    const setOnlyAvailable = (available: boolean) => navigate({ available });
    const onlyVerified = route.verified;
    const setOnlyVerified = (verified: boolean) => navigate({ verified });
    const sort = route.sort;
    const setSort = (sort: string) =>
        navigate({ sort: sort as typeof route.sort });
    const center = useMemo<[number, number]>(() =>
        route.lat !== null && route.lng !== null
            ? [route.lat, route.lng]
            : districts[route.district]?.center || defaultCenter,
        [route.lat, route.lng, route.district]);
    const setCenter = (point: [number, number]) => {
        locationGate.current.invalidate();
        navigate({ lat: point[0], lng: point[1], areaLabel: "" }, true);
    };
    const districtIndex = route.district;
    const setDistrictIndex = (district: number) => {
        locationGate.current.invalidate();
        navigate({ district }, true);
    };
    const [profileCoords, setProfileCoords] = useState<[number, number] | null>(
        null,
    );
    const [selected, setSelected] = useState<string | null>(null);
    const [reviews, setReviews] = useState<Review[]>([]);
    const [reviewsCursor,setReviewsCursor]=useState<string|null>(null),[worksCursor,setWorksCursor]=useState<string|null>(null),[detailMoreBusy,setDetailMoreBusy]=useState(false);
    const detailMoreLock=useRef(false),selectedDetailRef=useRef(selected);useLayoutEffect(() => { selectedDetailRef.current = selected; }, [selected]);
    const [works, setWorks] = useState<WorkPoint[]>([]);
    const mobileView = route.view;
    const setMobileView = (view: "map" | "list") => navigate({ view });
    const [toast, setToast] = useState("");
    const [busy, setBusy] = useState(false);
    const [formError, setFormError] = useState("");
    const [taskRefresh, setTaskRefresh] = useState(0);
    const close = useCallback(() => {
        if (modal === "pro") {
            setProfileDraft({});
            setProfileDirty(false);setPublicationDirty(false);
        }
        if(modal==='create'&&!viewerId){
            webAnalytics.emit('task_preparation_opened','cancelled',{reason:'user_cancel'});
            setTaskDraft({});
        }
        dismiss();
        setFormError("");
    }, [dismiss, modal, viewerId]);
    const notify = useCallback((s: string) => setToast(s), []);
    useEffect(() => {
        if (!identityReady) return;
        entryLocator.current.request(() => window.sessionStorage, () => {
            const start = routeRef.current;
            const current = locationGate.current.begin();
            const params = new URLSearchParams(location.search);
            const explicitArea = ["lat", "lng", "district"].some((key) =>
                params.has(key),
            );
            requestApproximateLocation(navigator.geolocation, (point) => {
                const latest = routeRef.current;
                // A selected/shared area and changes made while GPS is pending win.
                if (
                    !mounted.current || !current() || explicitArea ||
                    !canApplyEntryLocation(start, latest)
                ) return;
                navigate({ lat: point[0], lng: point[1], district: -1 }, true);
            }, () => {
                if (mounted.current && current()) notify(t.geoDenied);
            });
        });
    }, [identityReady, viewerId, navigate, notify, t.geoDenied]);
    useEffect(() => {
        let stopped=false,active=false;
        const refresh=async()=>{
            if(active||!viewerId||document.visibilityState!=="visible"||!navigator.onLine)return;
            active=true;
            try {const [chats,notifications]=await Promise.all([api<{threads:{unread:number}[]}>("/chats"),api<{unread:number}>("/notifications")]);if(!stopped)setUnread(Math.max(chats.threads.reduce((sum,thread)=>sum+thread.unread,0),notifications.unread));}catch{}finally{active=false;}
        };
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset unread state for a new remote viewer before refreshing notifications.
        setUnread(0);void refresh();const timer=setInterval(()=>void refresh(),30000);
        document.addEventListener("visibilitychange",refresh);window.addEventListener("online",refresh);window.addEventListener("blizko:notifications-read",refresh);
        return()=>{stopped=true;clearInterval(timer);document.removeEventListener("visibilitychange",refresh);window.removeEventListener("online",refresh);window.removeEventListener("blizko:notifications-read",refresh);};
    },[viewerId,tab]);
    const refreshMe = useCallback(async () => {
        const current = identityGate.current.begin();
        try {
            const identity = await api<Me>("/me");
            if (current()) setMe(identity);
        } catch {
        } finally {
            if (current()) setIdentityReady(true);
        }
    }, []);
    const loadProfiles = useCallback(async () => {
        const requestedActor = viewerId;
        const requestCurrent = profileGate.current.begin();
        const current = () => requestCurrent() && actorRef.current === requestedActor;profilesGeneration.current++;
        setExamplesLoaded(false);
        setLoadError("");
        try {
            const params = new URLSearchParams({
                lat: String(center[0]),
                lng: String(center[1]),
                radiusKm: String(route.radiusKm),
                sort,limit:"40",
            });
            if(searchViewport&&searchViewport.lat===center[0]&&searchViewport.lng===center[1])for(const key of ["west","south","east","north"] as const)if(searchViewport[key]!==undefined)params.set(key,String(searchViewport[key]));
            if (search.trim()) params.set("q", search.trim());
            if (category !== "all") params.set("category", category);
            if (onlyAvailable) params.set("available", "true");
            if (onlyVerified) params.set("verified", "true");
            if(onlyFavorites)params.set("favorites","true");
            profilesQuery.current=params.toString();
            setProfilesCursor(null);setProfilesMoreError(false);
            const r = await api<{ profiles: Profile[];nextCursor:string|null }>(`/profiles?${params}`);
            if (current()) {
                if(routeRef.current.tab==='pros')webAnalytics.emit('results_received','succeeded',{...analyticsCategory(category),result_bucket:bucket(r.profiles.length)});
                setProfiles(r.profiles);setProfilesCursor(r.nextCursor);
                setExamplesLoaded(true);
            }
        } catch (e) {
            if (current()) setLoadError((e as Error).message);
        } finally {
            if (current()) setReady(true);
        }
    }, [
        center,
        route.radiusKm,
        category,
        onlyAvailable,
        onlyVerified,
        sort,
        viewerId,
        search,
        onlyFavorites,searchViewport,
    ]);
    useEffect(()=>{
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset favorites when authenticated identity changes; stale responses are gated.
        let active=true;const version=++favoriteVersion.current;setFavoriteIds([]);setOnlyFavorites(false);
        if(viewerId)void api<{ids:string[]}>('/favorites').then(result=>{if(active&&favoriteVersion.current===version)setFavoriteIds(result.ids);}).catch(()=>{});
        return()=>{active=false;};
    },[viewerId]);
    async function toggleFavorite(id:string){
        if(!me.user){requireAuth('login');return;}
        if(favoriteLock.current)return;favoriteLock.current=true;favoriteVersion.current++;const actor=me.user.id,was=favoriteIds.includes(id);setFavoriteBusy(id);
        try{await api(`/favorites/${id}`,{method:was?'DELETE':'POST',body:'{}',headers:{'X-Action-Owner':actor}});if(actorRef.current!==actor)return;setFavoriteIds(ids=>was?ids.filter(value=>value!==id):[...ids,id]);if(onlyFavorites)void loadProfiles();}
        catch{if(actorRef.current===actor)notify(growth.retry);}finally{favoriteLock.current=false;setFavoriteBusy(null);}
    }
    async function moreProfiles(){
        if(!profilesCursor||profilesMoreLock.current)return;
        profilesMoreLock.current=true;setProfilesMoreBusy(true);setProfilesMoreError(false);
        const query=profilesQuery.current,actor=me.user?.id,generation=profilesGeneration.current;const params=new URLSearchParams(query);params.set('cursor',profilesCursor);
        try{const result=await api<{profiles:Profile[];nextCursor:string|null}>(`/profiles?${params}`);if(profilesGeneration.current!==generation||profilesQuery.current!==query||actorRef.current!==actor)return;setProfiles(previous=>[...new Map([...previous,...result.profiles].map(profile=>[profile.id,profile])).values()]);setProfilesCursor(result.nextCursor);}
        catch{if(profilesGeneration.current===generation&&profilesQuery.current===query&&actorRef.current===actor)setProfilesMoreError(true);}finally{profilesMoreLock.current=false;setProfilesMoreBusy(false);}
    }
    async function repeatOrder(task:import('../lib/server/contracts').Task){
        if(taskDraftDirty&&!window.confirm(lang==='ru'?'Заменить несохранённый черновик новым заказом?':lang==='de'?'Ungespeicherten Entwurf ersetzen?':'Replace the unsaved draft?'))return;
        const actor=me.user?.id;
        try{const result=await api<{draft:{title:string;description:string;category:Category;area:string;lat:number;lng:number;invitedProId:string}}>(`/tasks/${task.id}/reorder`);if(actorRef.current!==actor)return;pendingTask.current=null;setTaskLocked(false);setJoinedVisit(null);setPendingVisitId(null);setTaskDraft({title:result.draft.title,description:result.draft.description,category:result.draft.category,area:result.draft.area,pointLat:String(result.draft.lat),pointLng:String(result.draft.lng)});setInvitedProId(result.draft.invitedProId);notify(growth.priceNote);navigate({tab:'pros',dialog:'create',task:null,pro:null});}
        catch{if(actorRef.current===actor)notify(growth.retry);}
    }
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Start external catalog loading and publish its pending status.
        void loadProfiles();
    }, [loadProfiles]);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Clear prior account drafts and privileged profile state on identity change.
        pendingTask.current=null;setTaskLocked(false);
        setJoinedVisit(null);setPendingVisitId(null);setInboxChat(null);setInvitedProId(null);chatDrafts.clear();photoDrafts.reset();
        setOwnProfile(null);
        taskDrafts.clear();
        setTaskDraft({});
        setProfileDraft({});
        setProfileDirty(false);setPublicationDirty(false);
        let stale = false;
        if (viewerId)
            void api<{ profile: Profile | null; }>("/profile")
                .then((r) => {
                    if (!stale) {
                        setOwnProfile(r.profile);
                        setOwnProfileActor(viewerId || null);
                    }
                })
                .catch(() => {});
        return () => {
            stale = true;
        };
    }, [viewerId, photoDrafts, chatDrafts, taskDrafts]);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Synchronize UI selection with browser route changes.
        if (route.pro) setSelected(route.pro);
        setQuery(route.q);
    }, [route.pro, route.q]);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Initialize browser language and remote authentication only after hydration.
        setLang(detectLanguage());
        void refreshMe();
        void api<{
            providers: AuthProvider[];
            demoAvailable: boolean;
            chatgptAvailable: boolean;
        }>("/auth/providers")
            .then((r) => {
                setProvidersLoaded(true);
                setProviders(r.providers);
                setDemoAvailable(r.demoAvailable);
                setChatgptAvailable(r.chatgptAvailable);
            })
            .catch(() => {});
    }, [refreshMe]);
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
            // eslint-disable-next-line react-hooks/set-state-in-effect -- Consume the external OAuth error once after hydration.
            setToast(errorText(code, t));
            const url = new URL(location.href);
            url.searchParams.delete("authError");
            history.replaceState({}, "", url.pathname + url.search);
        }
    }, [t]);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Clear validation when navigation opens another dialog.
        setFormError("");
    }, [modal]);
    const exampleMode = !onlyFavorites && shouldShowExampleCatalog({ loaded: examplesLoaded, failed: Boolean(loadError), realCount: profiles.length, enabled: examplesEnabled });
    const exampleCatalog = useMemo(() => createExampleCatalog(center, lang, exampleSeed), [center, lang, exampleSeed]);
    const catalogProfiles = useMemo(() => exampleMode ? exampleCatalog.map((entry) => entry.profile) : profiles, [exampleMode, exampleCatalog, profiles]);
    const selectedExample = exampleMode ? exampleCatalog.find((entry) => entry.profile.id === selected) : undefined;
    const shown = useMemo(() => {
        const source = catalogProfiles.map((p) =>
            visibleProfile(p, Boolean(me.user), lang),
        );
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
                    (!onlyVerified || (!p.demonstration && p.completedCount > 0)) &&
                    (p.distanceKm || 0) <= route.radiusKm &&
                    (!q ||
                        serviceMatches(p.category, q) ||
                        (Boolean(me.user) &&
                            `${p.name} ${p.bio} ${p.area}`
                                .toLocaleLowerCase(lang)
                                .includes(q))),
            )
            .sort((a, b) =>
                sort === "rating"
                    ? b.rating - a.rating || b.reviewCount - a.reviewCount
                    : (a.distanceKm || 0) - (b.distanceKm || 0),
            );
    }, [
        catalogProfiles,
        lang,
        search,
        category,
        onlyAvailable,
        onlyVerified,
        center,
        route.radiusKm,
        me.user,
        sort,
    ]);
    const mapWorks = useMemo(() => selectedExample ? selectedExample.works
        : exampleMode ? exampleCatalog.flatMap(entry => entry.works)
        : me.user && shown.some(profile => profile.id === selected) ? works : EMPTY_WORKS,
        [selectedExample, exampleMode, exampleCatalog, me.user, shown, selected, works]);
    const allProfiles = catalogProfiles.map((p) =>
        visibleProfile(p, Boolean(me.user), lang),
    );
    const selectedProfile =
        detailProfile?.id === selected
            ? visibleProfile(detailProfile, Boolean(me.user), lang)
            : allProfiles.find((p) => p.id === selected) || null;
    const viewedProfile=modal==='profile'&&!selectedProfile?.demonstration?selectedProfile?.id:null;
    useEffect(()=>{if(tracking&&viewedProfile)webAnalytics.emit('profile_viewed','succeeded');},[viewedProfile,tracking]);
    useEffect(()=>{
        if(!tracking||!identityReady||modal||route.task)return;
        if(tab==='pros')webAnalytics.emit('discovery_opened','succeeded');
        else if(tab==='tasks')webAnalytics.emit('tasks_viewed','succeeded');
    },[tab,modal,route.task,tracking,identityReady]);
    useEffect(()=>{
        if(!tracking||!identityReady)return;
        if(modal==='create'&&!viewerId)webAnalytics.emit('task_preparation_opened','succeeded');
        if(modal==='pro'&&viewerId)webAnalytics.emit('profile_setup_opened','succeeded');
        if(modal==='login')webAnalytics.emit('sign_in_prompt','succeeded');
    },[modal,viewerId,identityReady,tracking]);
    const signInUnavailable=providersLoaded&&!providers.some(p=>p.available)&&!chatgptAvailable&&!demoAvailable;
    useEffect(()=>{if(tracking&&modal==='login'&&signInUnavailable)webAnalytics.emit('sign_in','unavailable',{reason:'not_available'});},[tracking,modal,signInUnavailable]);
    const filterKey=JSON.stringify([category,onlyAvailable,onlyVerified,onlyFavorites,sort,route.radiusKm]);
    const priorFilters=useRef(filterKey);
    useEffect(()=>{
        if(tab==='pros'&&!modal&&priorFilters.current!==filterKey)webAnalytics.emit('filter_changed','succeeded',analyticsCategory(category));
        priorFilters.current=filterKey;
    },[filterKey,category,tab,modal]);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset selected profile paging before the new remote request.
        setReviews([]);setReviewsCursor(null);setWorksCursor(null);
        setWorks([]);
        setDetailProfile(null);
        setDetailLoading(Boolean(selected));
        if (!selected || selected.startsWith("example-")) {
            setDetailLoading(false);
            return;
        }
        if (!viewerId) {
            let stale = false;
            api<{ profiles: Profile[]; }>(
                `/profiles?profileId=${encodeURIComponent(selected)}`,
            )
                .then((r) => {
                    if (!stale) {
                        setDetailProfile(r.profiles[0] || null);
                        setDetailLoading(false);
                    }
                })
                .catch(() => {
                    if (!stale) setDetailLoading(false);
                });
            return () => {
                stale = true;
            };
        }
        let stale = false;
        api<{ profile: Profile; reviews: Review[]; works: WorkPoint[]; reviewsPage:{nextCursor:string|null};worksPage:{nextCursor:string|null} }>(
            `/profiles/${encodeURIComponent(selected)}?reviewsLimit=20&worksLimit=20`,
        )
            .then((r) => {
                if (!stale) {
                    setDetailProfile(r.profile);
                    setDetailLoading(false);
                    setReviews(r.reviews);setReviewsCursor(r.reviewsPage.nextCursor);setWorksCursor(r.worksPage.nextCursor);
                    setWorks(r.works || []);
                }
            })
            .catch((e) => {
                if (!stale) {
                    setDetailLoading(false);
                    notify(errorText((e as Error).message, t));
                }
            });
        return () => {
            stale = true;
        };
    }, [selected, t, notify, viewerId]);
    async function moreProfileDetail(kind:'reviews'|'works'){
        const cursor=kind==='reviews'?reviewsCursor:worksCursor,id=selected,actor=me.user?.id;
        if(!cursor||!id||!actor||detailMoreLock.current)return;detailMoreLock.current=true;setDetailMoreBusy(true);
        try{const result=await api<{reviews:Review[];works:WorkPoint[];reviewsPage:{nextCursor:string|null};worksPage:{nextCursor:string|null}}>(`/profiles/${encodeURIComponent(id)}?reviewsLimit=20&worksLimit=20&${kind}Cursor=${encodeURIComponent(cursor)}`);if(selectedDetailRef.current!==id||actorRef.current!==actor)return;
            if(kind==='reviews'){setReviews(previous=>[...new Map([...previous,...result.reviews].map(item=>[item.id,item])).values()]);setReviewsCursor(result.reviewsPage.nextCursor);}
            else{setWorks(previous=>[...new Map([...previous,...result.works].map(item=>[item.id,item])).values()]);setWorksCursor(result.worksPage.nextCursor);}
        }catch{if(selectedDetailRef.current===id&&actorRef.current===actor)notify(growth.retry);}finally{detailMoreLock.current=false;setDetailMoreBusy(false);}
    }
    function switchLanguage(next: Lang) {
        setLang(next);
        try {
            localStorage.setItem("blizko:language", next);
        } catch {}
    }
    const areaName =
        (route.areaLabel || (districtIndex < 0 ? experience.selectedArea : districts[districtIndex][lang])).slice(0,120);
    function joinVisit(visit: Visit) {
        setJoinedVisit(visit);
        setPendingVisitId(visit.id);
        setTaskDraft(previous => ({...previous, area: visit.area || areaName, category: visit.category}));
        locationGate.current.invalidate();
        navigate({lat: visit.lat, lng: visit.lng, district: -1});
        if (!me.user) {
            try { sessionStorage.setItem("blizko:visit", visit.id); } catch {}
        }
        requireAuth("create", visit.category, visit.proId);
    }
    function requireAuth(
        next: ModalKind,
        taskCategory?: Category,
        invitation?: string | null,
        signIn = false,
    ) {
        const target = invitation === undefined ? invitedProId : invitation;
        if (next === "create" && invitation !== undefined) {
            setInvitedProId(invitation);
            if(invitation===null){setJoinedVisit(null);setPendingVisitId(null);}
        }
        if (next === "create" && taskCategory) setCategory(taskCategory);
        if(next==='create'&&!me.user&&!signIn){
            setTaskDraft(previous=>Object.values(previous).some(value=>value.trim())||!(query||search).trim()?previous:{title:query||search});
            setModal('create');return;
        }
        if (next === "pro") {
            if (!Object.keys(profileDraft).length) setProfileCoords(null);
            setReturnTask(null);
            setProfileDirty(Boolean(Object.keys(profileDraft).length));
        }
        if (me.user) setModal(next);
        else {
            try {
                sessionStorage.setItem(
                    "blizko:return-route",
                    routeUrl(location.search, route),
                );
            } catch {}
            if (next === "create" || next === "pro" || next === "profile") {
                try {
                    sessionStorage.setItem("blizko:intent", next);
                    if (next === "pro" && route.task)
                        sessionStorage.setItem(
                            "blizko:return-task",
                            route.task,
                        );
                    if (selected)
                        sessionStorage.setItem("blizko:selected-pro", selected);
                    if (target)
                        sessionStorage.setItem("blizko:invited-pro", target);
                    else sessionStorage.removeItem("blizko:invited-pro");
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
    const restoreIntent = useEffectEvent(() => {
        if (!viewerId || !ready) return;
        try {
            const intent = sessionStorage.getItem("blizko:intent");
            sessionStorage.removeItem("blizko:intent");
            const taskCategory = sessionStorage.getItem("blizko:task-category");
            sessionStorage.removeItem("blizko:task-category");
            if (taskCategory && categories.some((c) => c === taskCategory))
                setCategory(taskCategory);
            const pendingTask = sessionStorage.getItem("blizko:return-task");
            sessionStorage.removeItem("blizko:return-task");
            if (pendingTask) setReturnTask(pendingTask);
            const previous = sessionStorage.getItem("blizko:return-route");
            sessionStorage.removeItem("blizko:return-route");
            const pro = sessionStorage.getItem("blizko:selected-pro");
            sessionStorage.removeItem("blizko:selected-pro");
            const invited = sessionStorage.getItem("blizko:invited-pro");
            sessionStorage.removeItem("blizko:invited-pro");
            if (invited) setInvitedProId(invited);
            const visitId = sessionStorage.getItem("blizko:visit");
            sessionStorage.removeItem("blizko:visit");
            if (visitId) {
                setPendingVisitId(visitId);
                void api<{ visits: Visit[] }>(`/visits?visitId=${encodeURIComponent(visitId)}`).then(result => {
                    if (actorRef.current !== viewerId) return;
                    const visit = result.visits[0];
                    setJoinedVisit(visit || null);
                    if (visit) {
                        setTaskDraft(previous => ({...previous, area: visit.area || areaName, category: visit.category}));
                        navigate({lat: visit.lat, lng: visit.lng, district: -1});
                    }
                }).catch(() => {});
            }
            if (previous)
                navigate({
                    ...parseRoute(previous.split("?")[1] || ""),
                    dialog: null,
                    pro: null,
                });
            if (intent === "profile" && pro) {
                setSelected(pro);
                navigate({ dialog: "profile", pro });
            } else if (intent === "create" || intent === "pro")
                navigate({ dialog: intent, pro: null, task: null });
        } catch {}
    });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Consume pending browser intent after session readiness; Effect Event supplies current route helpers.
    useEffect(() => { restoreIntent(); }, [viewerId, ready]);
    const guardIntent = useEffectEvent(() => {
        if (
            identityReady &&
            !viewerId &&
            (modal === "pro" || modal === "report")
        )
            requireAuth(modal);
    });
    useEffect(() => { guardIntent(); }, [identityReady, viewerId, modal]);
    function selectProfile(id: string) {
        setSelected(id);
        navigate({ dialog: "profile", pro: id, task: null });
    }
    async function submit(
        e: React.FormEvent<HTMLFormElement>,
        path: string,
        method = "POST",
    ) {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const values = Object.fromEntries(form.entries());
        const actorId = me.user?.id;
        setBusy(true);
        setFormError("");
        try {
            if(values.processingGate!=="ready")throw new Error("LEGAL_SETUP_REQUIRED");
            const selectedArea =
                districts.find(
                    (d) =>
                        d.ru === values.area ||
                        d.en === values.area ||
                        d.de === values.area,
                )?.center || center;
            let body =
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
                          lat:Number(values.pointLat),
                          lng:Number(values.pointLng),
                          available: values.available === "on",
                          serviceRadiusKm: Number(values.serviceRadiusKm || userProfile?.serviceRadiusKm || 30),
                      }
                    : {
                          title: values.title,
                          description: values.description,
                          preferredTime: values.preferredTime,
                          category: values.category,
                          budget: values.budget ? Number(values.budget) : null,
                          area: values.area,
                          lat: Number(values.pointLat ?? selectedArea[0]),
                          lng: Number(values.pointLng ?? selectedArea[1]),
                          invitedProId,
                          visitId: pendingVisitId,
                      };
            Object.assign(body,{processingConsent:values.processingConsent==="true",processingVersion:values.processingVersion});
            if(path === "/tasks" && taskLocked && pendingTask.current) body=JSON.parse(pendingTask.current.fingerprint);
            if(path === "/tasks") { const fingerprint=JSON.stringify(body); if(pendingTask.current?.fingerprint!==fingerprint) pendingTask.current={fingerprint,clientId:crypto.randomUUID()}; Object.assign(body,{clientId:pendingTask.current.clientId}); }
            const result = await api<{ task?: { id: string; }; }>(path, {
                method,
                body: JSON.stringify(body),
            });
            navigate({ dialog: null, pro: null }, true);
            setProfileDirty(false);
            if(path!=="/profile"){setJoinedVisit(null);setPendingVisitId(null);try{sessionStorage.removeItem("blizko:visit");}catch{}}
            notify(path === "/profile" ? t.profileSaved : t.taskCreated);
            void refreshMe();
            void loadProfiles();
            if (path === "/profile") {
                setProfileDraft({});
                void api<{ profile: Profile | null; }>("/profile")
                    .then((own) => {
                        if (actorRef.current === actorId) {
                            setOwnProfile(own.profile);
                            setOwnProfileActor(actorId || null);
                        }
                    })
                    .catch(() => {});
                setTaskRefresh((n) => n + 1);
                if (returnTask) {
                    navigate(
                        { task: returnTask, dialog: null, pro: null },
                        true,
                    );
                    setReturnTask(null);
                } else if (!userProfile)
                    navigate(
                        { tab: "tasks", dialog: null, task: null, pro: null },
                        true,
                    );
            }
            if (path === "/tasks") {
                pendingTask.current=null;setTaskLocked(false);
                setTaskDraft({});
                setInvitedProId(null);
                navigate(
                    { tab: "mine", dialog: null, pro: null, task: null },
                    true,
                );
                if (result.task) navigate({ task: result.task.id });
                setTaskRefresh((n) => n + 1);
            }
        } catch (e) {
            if(path === "/tasks") {const uncertain=isUncertain(e);setTaskLocked(uncertain);if(!uncertain)pendingTask.current=null;}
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
            navigate({ dialog: null, pro: null }, true);
        } catch (e) {
            setFormError(errorText((e as Error).message, t));
        } finally {
            setBusy(false);
        }
    }
    function locate(closeAfter = true) {
        // An early manual click also counts as this tab's entry attempt.
        entryLocator.current.request(() => window.sessionStorage, () => {});
        const current = locationGate.current.begin();
        const start = routeRef.current;
        requestApproximateLocation(
            navigator.geolocation,
            (point) => {
                if (!mounted.current || !current() || routeRef.current !== start) return;
                if (closeAfter) {
                    navigate(
                        {
                            lat: point[0],
                            lng: point[1],
                            district: -1,
                            dialog: null,
                            pro: null,
                        },
                        true,
                    );
                } else {
                    setProfileCoords(point);
                    notify(t.locationUpdated);
                }
            },
            () => {
                if (mounted.current && current()) notify(t.geoDenied);
            },
        );
    }
    async function shareLink(kind: "pro" | "task", id: string) {
        const url = new URL(location.href);
        url.search =
            kind === "pro"
                ? new URLSearchParams({ pro: id }).toString()
                : new URLSearchParams({ tab: "tasks", task: id }).toString();
        try {
            if (navigator.share)
                await navigator.share({ title: t.brand, url: url.href });
            else {
                await navigator.clipboard.writeText(url.href);
                notify(u.copied);
            }
        } catch (error) {
            if ((error as Error).name !== "AbortError") notify(u.copyFailed);
        }
    }
    const money = (v: number) =>
        new Intl.NumberFormat(lang, {
            style: "currency",
            currency: "RUB",
            maximumFractionDigits: 0,
        }).format(v);
    const cityName =
        districtIndex < 0
            ? route.areaLabel || experience.selectedArea
            : lang === "ru"
              ? "Москва"
              : lang === "de"
                ? "Moskau"
                : "Moscow";
    const userProfile =
        (ownProfileActor === me.user?.id ? ownProfile : null) ||
        profiles.find((p) => p.userId === me.user?.id);
    const openNearbyJobs = () => {
        if (userProfile) navigate({ tab: "tasks", category: userProfile.category, dialog: null, pro: null, task: null });
    };
    return (
        <div className={`app mobile-service page-${tab} view-${mobileView} ${mobileFiltersOpen ? "filters-open" : ""}`}>
            <a className="skip-link" href="#main-content">
                {u.skip}
            </a>
            <header className="site-header">
                <DocumentLink className="wordmark" href="/" aria-label="Blizko">
                    <span className="brand-symbol">
                        <Icon name="pin" size={25} />
                    </span>
                    {t.brand}

                </DocumentLink>
                {tab === "pros" && <button className="mobile-area-button" onClick={() => setModal("area")} aria-label={`${t.changeArea}: ${cityName}, ${areaName}`}>
                    <Icon name="pin" size={16} /><span>{areaName || cityName}</span><Icon name="chevron" size={13} />
                </button>}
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
                    <button className={tab === "chats" ? "active" : ""} onClick={()=>setTab("chats")}>{words.messages}{unread>0 ? ` (${unread})` : ""}</button>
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
                        onClick={() => me.user?.role==='pro'?requireAuth("pro"):setTab('tasks')}
                    >
                        {me.user?.role === "pro" ? t.account : t.become}
                    </button>
                    <button
                        className="compact-pro-link icon-button"
                        aria-label={me.user?.role==='pro'?t.account:t.become}
                        onClick={() => me.user?.role==='pro'?requireAuth("pro"):setTab('tasks')}
                    >
                        <Icon name="handyman" size={20} />
                    </button>
                    <button
                        className="login-button"
                        onClick={() => setTab("mine")}
                    >
                        <Icon name="user" size={17} />
                        <span>
                            {me.user ? me.user.name.split(" ")[0] : t.login}
                        </span>
                    </button>
                </div>
            </header>
            <main id="main-content">
                {tab === "pros" && (
                    <>
                        <section className="hero">
                            <div className="hero-copy">
                                <h1>{t.nearby}</h1>
                                <p className="hero-subtitle">{u.searchHelp}</p>
                            </div>
                        </section>
                        <div className="search-and-create">
                            <form
                                className="search-bar"
                                onSubmit={(e) => {
                                    e.preventDefault();
                                    webAnalytics.emit('search_submitted','started',analyticsCategory(category));
                                    setSearch(query);
                                    setTab("pros");
                                    const focused = document.activeElement;
                                    if (window.matchMedia("(pointer: coarse)").matches && focused instanceof HTMLElement && e.currentTarget.contains(focused)) focused.blur();
                                }}
                            >
                                <div className="search-field">
                                    <Icon name="search" size={22} />
                                    <input
                                        aria-label={t.search}
                                        name="service"
                                        maxLength={100}
                                        autoComplete="off"
                                        placeholder={t.search}
                                        value={query}
                                        onChange={(e) =>
                                            setQuery(e.target.value)
                                        }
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
                                <button type="button" className={`mobile-filter-button ${onlyAvailable || onlyVerified ? "has-filters" : ""}`} aria-label={mobileWords.filters} aria-expanded={mobileFiltersOpen} aria-controls="discovery-filters" onClick={() => setMobileFiltersOpen((open) => !open)}>
                                    <Icon name="filter" size={21} />
                                    {(onlyAvailable || onlyVerified) && <span className="filter-indicator" />}
                                </button>
                                <button
                                    type="button"
                                    className="location-field"
                                    onClick={() => setModal("area")}
                                >
                                    <Icon name="pin" size={19} />
                                    <span>
                                        {cityName}
                                        <small>{areaName===cityName?experience.changeArea:areaName}</small>
                                    </span>
                                    <Icon name="chevron" size={14} />
                                </button>
                                <button
                                    className="search-submit"
                                    aria-label={t.find}
                                >
                                    <span>{t.find}</span><Icon name="arrow" size={20} />
                                </button>
                            </form>
                            <button
                                className="create-task-button"
                                onClick={() => {
                                    requireAuth("create", undefined, null);
                                }}
                            >
                                <Icon name="plus" size={20} />
                                <strong>{t.create}</strong>
                            </button>
                        </div>
                        <div className="task-suggestions" aria-label={d.popular}>
                            <span>{d.popular}</span>
                            {taskSuggestions[lang].map((task) => (
                                <button key={task.category} onClick={() => {webAnalytics.emit('search_submitted','started',{category:task.category});navigate({ q: task.title, category: task.category });}}>
                                    {task.title}
                                </button>
                            ))}
                        </div>
                        <div className="discovery-benefits"><span><Icon name="check" size={15}/>{experience.free}</span><span><Icon name="shield" size={15}/>{experience.price}</span><button type="button" onClick={()=>setModal('how')}>{experience.proof}<Icon name="arrow" size={14}/></button></div>
                        <div className="category-row">
                            <div className="category-pills">
                                <button
                                    className={
                                        category === "all" ? "active" : ""
                                    }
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
                                        className={
                                            category === c ? "active" : ""
                                        }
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
                        <div className="results-toolbar" id="discovery-filters">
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
                                    <span className="filter-long">
                                        {t.verified}
                                    </span>
                                    <span className="filter-short">
                                        {u.confirmedShort}
                                    </span>
                                </label>
                            </div>

                            </div>
                        </div>
                    </>
                )}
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
                        <span>
                            {u.localReset}:{" "}
                            {new Date(
                                new Date().setUTCHours(24, 0, 0, 0),
                            ).toLocaleTimeString(lang, {
                                hour: "2-digit",
                                minute: "2-digit",
                            })}
                        </span>
                        <button onClick={() => setModal("pricing")}>
                            {t.paidTitle}
                            <Icon name="arrow" size={14} />
                        </button>
                    </div>
                )}
                {tab === "pros" ? (
                    <>
                        {!me.user && !exampleMode && (
                            <div className="guest-access-note">
                                <Icon name="shield" size={19} />
                                <p>
                                    <strong>{u.guestTitle}</strong>
                                    <span>{u.guestNote}</span>
                                </p>
                                <button
                                    className="text-button"
                                    onClick={() => requireAuth("login")}
                                >
                                    {t.login}
                                    <Icon name="arrow" size={16} />
                                </button>
                            </div>
                        )}
                        {(search || category !== "all" || onlyAvailable || onlyVerified) && (
                            <div className="active-filter-bar" aria-label={d.activeFilters}>
                                {search && <button aria-label={`${t.reset}: ${search}`} onClick={() => navigate({ q: "" })}>{search}<Icon name="close" size={14} /></button>}
                                {category !== "all" && <button aria-label={`${t.reset}: ${t[category]}`} onClick={() => navigate({ category: "all" })}>{t[category]}<Icon name="close" size={14} /></button>}
                                {onlyAvailable && <button aria-label={`${t.reset}: ${t.available}`} onClick={() => navigate({ available: false })}>{t.available}<Icon name="close" size={14} /></button>}
                                {onlyVerified && <button aria-label={`${t.reset}: ${u.confirmedShort}`} onClick={() => navigate({ verified: false })}>{u.confirmedShort}<Icon name="close" size={14} /></button>}
                                <button className="clear-filters" onClick={() => navigate({ q: "", category: "all", available: false, verified: false })}>{t.reset}</button>
                        </div>
                        )}
                        {loadError && (
                            <div className="error-banner" role="alert">
                                {errorText(loadError, t)}{" "}
                                <button onClick={() => void loadProfiles()}>
                                    {t.retry}
                                </button>
                            </div>
                        )}

                        {examplesLoaded && !loadError && !profiles.length && !exampleMode && <aside className="empty-real-results"><strong>{words.empty}</strong><button className="text-button" onClick={()=>requireAuth("create",undefined,null)}>{t.create}<Icon name="arrow" size={16}/></button></aside>}
                        {exampleMode && (
                            <aside className="example-catalog-notice" aria-label={examples.title}>
                                <div><p>{examples.notice}</p></div>
                            </aside>
                        )}
                        {!exampleMode && examplesLoaded && !loadError && !profiles.length && (
                            <button className="text-button show-examples" onClick={() => setExamplesEnabled(true)}>{examples.show}<Icon name="arrow" size={16} /></button>
                        )}
                        <div className={`discovery-grid mobile-${mobileView}`}>
                        <div className="mobile-map-toggle">
                            <button
                                className={
                                    mobileView === "list" ? "active" : ""
                                }
                                aria-pressed={mobileView === "list"}
                                onClick={() => setMobileView("list")}
                            >
                                <Icon name="list" size={16} />
                                {t.list}
                                {ready && <span className="map-results-count">{shown.length}</span>}
                            </button>
                            <button
                                className={mobileView === "map" ? "active" : ""}
                                aria-pressed={mobileView === "map"}
                                onClick={() => setMobileView("map")}
                            >
                                <Icon name="map" size={16} />
                                {t.map}
                            </button>
                        </div>
                            <section className="results-panel">
                                <div className="results-heading">
                                    <h2>
                                        {exampleMode ? examples.professionals : t.nearby}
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
                                        shown.map((p) => (
                                            <article
                                                className={`pro-card ${selected === p.id ? "selected" : ""}`}
                                                data-example={p.demonstration || undefined}
                                                key={p.id}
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
                                                            className={`availability-dot ${p.available ? "available" : ""}`}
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
                                                            
                                                            {!p.demonstration && p.completedCount >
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
                                                        {p.demonstration ? examples.area : <>{p.distanceKm?.toFixed(
                                                            1,
                                                        )}{" "}
                                                        {t.distance}</>}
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
                                                        {p.demonstration ? examples.status : p.available
                                                            ? t.today
                                                            : t.busy}
                                                    </span>
                                                </div>
                                                {!p.demonstration&&<button type="button" className="text-button favorite-button" aria-pressed={favoriteIds.includes(p.id)} disabled={favoriteBusy===p.id} onClick={event=>{event.stopPropagation();void toggleFavorite(p.id);}}>{favoriteIds.includes(p.id)?'♥':'♡'} {favoriteIds.includes(p.id)?growth.unsave:growth.save}</button>}
                                                <div className="pro-card-bottom">
                                                    <span className="confirmed-mini">
                                                        <Icon
                                                            name={p.demonstration ? "info" : "check"}
                                                            size={14}
                                                        />
                                                        {p.demonstration ? examples.works : completedCountLabel(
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

                                            </article>
                                        ))
                                    ) : (
                                        <div className="empty-state">
                                            <div className="empty-icon">
                                                <Icon name="map" size={32} />
                                            </div>
                                            <h3>{t.empty}</h3>
                                            <p>{d.emptyHelp.replace("30",String(route.radiusKm))}</p>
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
                                                <button
                                                    className="text-button"
                                                onClick={() => requireAuth("create", undefined, null)}
                                                >
                                                {t.create}
                                                    <Icon
                                                        name="arrow"
                                                        size={16}
                                                    />
                                                </button>
                                        </div>
                                    )}
                                </div>
                                <div className="pagination-controls" aria-live="polite">
                                    <span>{growth.loaded}: {shown.length}</span>
                                    <button type="button" className="outline-button" aria-pressed={onlyFavorites} onClick={()=>{if(!me.user){requireAuth('login');return;}setOnlyFavorites(value=>!value);}}>{growth.favorites}</button>
                                    {profilesCursor&&!exampleMode&&<button className="outline-button" disabled={profilesMoreBusy} onClick={()=>void moreProfiles()}>{profilesMoreError?growth.retry:growth.more}</button>}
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
                                {ready && !loadError && !shown.length && (
                                    <div
                                        className="map-empty-state"
                                        role="status"
                                    >
                                        <strong>{t.empty}</strong>
                                        <p>{d.emptyHelp.replace("30",String(route.radiusKm))}</p>
                                        {search ||
                                        category !== "all" ||
                                        onlyAvailable ||
                                        onlyVerified ? (
                                            <button
                                                className="outline-button"
                                                onClick={() =>
                                                    navigate({
                                                        category: "all",
                                                        q: "",
                                                        available: false,
                                                        verified: false,
                                                    })
                                                }
                                            >
                                                {t.reset}
                                            </button>
                                        ) : (
                                                <button
                                                    className="text-button"
                                                onClick={() => requireAuth("create", undefined, null)}
                                                >
                                                {t.create}
                                                <Icon name="arrow" size={16} />
                                                </button>
                                        )}
                                    </div>
                                )}
                                <LocalMap
                                    key={me.user?.id || "guest"}
                                    profiles={shown}
                                    selected={selected}
                                    center={center}
                                    onSelect={selectProfile}
                                    onMove={setMapPoint}
                                    t={t}
                                    exampleMode={exampleMode}
                                    lang={lang}
                                    works={mapWorks}

                                />
                                {mapPoint && <button className="search-here-button" onClick={()=>{setSearchViewport(mapPoint);navigate({lat:mapPoint.lat,lng:mapPoint.lng,district:-1,areaLabel:""},true);setMapPoint(null);}}>{words.here} · {route.radiusKm} km</button>}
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
                    <>
                        {tab === "mine" && me.user?.role === "pro" && userProfile && <NeighborhoodInsights profile={userProfile} lang={lang} t={t} onJobs={openNearbyJobs} />}
                    {tab==='mine' && me.user && <section className="account-summary"><div><strong>{me.user.name}</strong><p>{me.user.role==='pro'?(lang==='ru'?'Мастер':lang==='de'?'Fachkraft':'Professional'):(lang==='ru'?'Заказчик':lang==='de'?'Auftraggeber':'Customer')}</p></div><button type="button" className="outline-button" onClick={()=>requireAuth('pro')}>{me.user.role==='pro'?(lang==='ru'?'Редактировать профиль':lang==='de'?'Profil bearbeiten':'Edit profile'):t.become}</button><button type="button" className="text-button" onClick={async()=>{try{await logoutCurrentDevice();await refreshMe();if(chatgptAvailable)window.location.assign(new URL('/signout-with-chatgpt?return_to=/',window.location.origin).href);}catch(error){notify(errorText((error as Error).message,t));}}}>{t.logout}</button></section>}
                    {tab === "mine" && <MobileInstall lang={lang} />}
                    {tab==='chats' && me.user && <ChatInbox lang={lang} user={me.user} onOpen={(taskId,proId)=>{setInboxChat({taskId,proId});navigate({tab:"mine",task:taskId,dialog:null,pro:null});}} />}
                    {tab==='chats' && me.user && <NotificationFeed user={me.user} lang={lang} onOpenTask={task=>navigate({tab:'mine',task,dialog:null,pro:null})}/>}
                    {tab === "chats" && !me.user && <button className="primary-button" onClick={()=>requireAuth("login")}>{t.login}</button>}
                    {tab === "mine" && me.user && <><NotificationSettings lang={lang} user={me.user}/><button className="outline-button" onClick={()=>requireAuth("pro")}>{me.user.role === "pro" ? mobileWords.profile : t.become}</button></>}
                    {tab !== "chats" && <TaskBoard photoDrafts={photoDrafts} serviceRadiusKm={userProfile?.serviceRadiusKm||30} chatDrafts={chatDrafts} initialChatProId={inboxChat?.taskId===route.task?inboxChat.proId:null}
                        t={t}
                        lang={lang}
                        user={me.user}
                        mine={tab === "mine"}
                            category={category}
                            onCategoryChange={setCategory}
                            canSearchNearby={me.user?.role === "pro" && Boolean(userProfile)}
                        onAuth={() => requireAuth("login")}
                        notify={notify}
                        onQuota={() => {
                            void refreshMe();
                            void loadProfiles();
                        }}
                        refreshKey={taskRefresh}
                        onRepeat={repeatOrder}
                        drafts={taskDrafts}
                        selectedTaskId={route.task}
                        onSelectTask={(task) =>
                            task
                                ? navigate({ task, dialog: null, pro: null })
                                : dismiss()
                        }
                        onCreate={() => {
                            requireAuth("create", undefined, null);
                        }}
                        onProfileSetup={() => {
                            requireAuth("pro");
                            setReturnTask(route.task);
                        }}
                        onShare={(id) => void shareLink("task", id)}
                    />}
                    {tab==='tasks' && <VisitsBoard lang={lang} user={me.user} profile={userProfile} center={{lat:center[0],lng:center[1]}} category={category} initialVisitId={typeof window==='undefined'?undefined:new URLSearchParams(window.location.search).get('visit')||undefined} onAuth={()=>requireAuth('login')} onProfileSetup={()=>requireAuth('pro')} onJoin={joinVisit} />}
                    </>
                )}
            </main>
            <footer>
                <DocumentLink href="/" className="footer-brand">
                    {t.brand}
                    <span>.</span>
                </DocumentLink>
                <p>{t.footer}</p>
                <button onClick={()=>setAnalyticsSettings(true)}>{analyticsWords[lang].settings}</button>
                <DocumentLink href="/legal/privacy">{lang==='ru'?'Политика данных':lang==='de'?'Datenschutz':'Privacy'}</DocumentLink>
                <DocumentLink href="/account/privacy">{lang==='ru'?'Мои данные':lang==='de'?'Meine Daten':'My data'}</DocumentLink>
                <DocumentLink href="/subscription">{lang==='ru'?'Письма для мастеров':lang==='de'?'E-Mails für Profis':'Emails for professionals'}</DocumentLink>
                <DocumentLink href="/masters">{lang==='ru'?'Каталог мастеров':lang==='de'?'Fachkräfte':'Professional directory'}</DocumentLink>
                <DocumentLink href="/services/plumbing">{t.plumbing}</DocumentLink>
                <DocumentLink href="/services/electrical">{t.electrical}</DocumentLink>
                <DocumentLink href="/services/handyman">{t.handyman}</DocumentLink>
                <button onClick={() => setModal("pricing")}>
                    {t.paidTitle}
                    <Icon name="arrow" size={14} />
                </button>
                <span>© 2026 BLIZKO</span>
                {me.isAdmin && <DocumentLink href="/admin">{t.admin}</DocumentLink>}
                {me.user && (
                    <button
                        onClick={async () => {
                            try {
                                await logoutCurrentDevice();
                                await refreshMe();
                                if (chatgptAvailable)
                                    window.location.assign(new URL("/signout-with-chatgpt?return_to=/", window.location.origin).href);
                            } catch (error) {
                                notify(errorText((error as Error).message, t));
                            }
                        }}
                    >
                        {t.logout}
                    </button>
                )}
            </footer>
            {analyticsSettings&&<AnalyticsSettings key={lang+':'+(viewerId||'guest')} lang={lang} closeLabel={t.close} close={()=>setAnalyticsSettings(false)}/>}
            <nav className="mobile-bottom-nav" aria-label={t.mobileNavigation}>
                <button
                    className={tab === "pros" ? "active" : ""}
                    aria-current={tab === "pros" ? "page" : undefined}
                    onClick={() => setTab("pros")}
                >
                    <Icon name="map" size={20} />
                    <span>{lang==='ru'?'Мастера':lang==='de'?'Profis':'Pros'}</span>
                </button>
                <button
                    className={tab === "tasks" ? "active" : ""}
                    aria-current={tab === "tasks" ? "page" : undefined}
                    onClick={() => setTab("tasks")}
                >
                    <Icon name="bag" size={20} />
                    <span>{t.tasks}</span>
                </button>
                <button className="mobile-create-nav" aria-label={t.create} onClick={() => requireAuth("create", undefined, null)}>
                    <Icon name="plus" size={22} /><span>{mobileWords.create}</span>
                </button>
                <button
                    className={tab === "mine" ? "active" : ""}
                    aria-current={tab === "mine" ? "page" : undefined}
                    onClick={() => setTab("mine")}
                >
                    <Icon name="user" size={20} />
                    <span>{lang==='ru'?'Мои':lang==='de'?'Meine':'Mine'}</span>
                </button>
                <button className={tab === "chats" ? "active" : ""} aria-current={tab === "chats" ? "page" : undefined} onClick={()=>setTab("chats")}><Icon name="message" size={20}/><span>{lang==='ru'?'Чаты':'Chats'}{unread>0 ? ` (${Math.min(unread,99)}${unread>99?'+':''})` : ""}</span></button>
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
                    backLabel={u.back}
                    hasUnsavedChanges={(modal === "pro" && (profileDirty||publicationDirty)) || (modal === "create" && taskDraftDirty)}
                    discardText={{
                        title: u.discard,
                        note: u.discardNote,
                        keep: u.keepEditing,
                        discard: u.discardYes,
                    }}
                    wide={modal === "profile" || modal === "how"}
                >
                    {modal === "pro" && !me.user && (
                        <p className="empty-state">{t.loading}</p>
                    )}
                    {modal==='create'&&!me.user&&<TaskPreparation key={`guest:${lang}`} lang={lang} draft={taskDraft} onCopied={()=>webAnalytics.emit('task_preparation_copied','succeeded')} onChange={setTaskDraft} signInAvailable={providers.some(provider=>provider.available)||chatgptAvailable} onSignIn={()=>requireAuth('create',category==='all'?undefined:category,invitedProId,true)}/>}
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
                                )
                                    .map((id) =>
                                        providers.find(
                                            (p) => p.id === id && p.available,
                                        ),
                                    )
                                    .filter((p): p is AuthProvider =>
                                        Boolean(p),
                                    )
                                    .map((p) => (
                                        <a
                                            key={p.id}
                                            className={`oauth-button provider-${p.id}`}
                                            href={p.url} onClick={()=>{webAnalytics.emit('sign_in','started');void webAnalytics.flush();}}
                                            target="_top"
                                        >
                                            <span className="provider-symbol">
                                                {p.id === "yandex"
                                                    ? "Я"
                                                    : p.id === "google"
                                                      ? "G"
                                                      : p.id === "vk"
                                                        ? "VK"
                                                        : "𝕏"}
                                            </span>
                                            {p.name}
                                            <Icon name="arrow" size={18} />
                                        </a>
                                    ))}
                            </div>
                            {!providers.some((p) => p.available) &&
                                !chatgptAvailable && (
                                    <div className="notice">
                                        {u.loginUnavailable}
                                    </div>
                                )}
                            {chatgptAvailable && (
                                <a
                                    className="outline-button full"
                                    onClick={()=>{webAnalytics.emit('sign_in','started');void webAnalytics.flush();}}
                                    href={`/signin-with-chatgpt?return_to=${encodeURIComponent(routeUrl(location.search, { ...route, dialog: null, pro: null }))}`}
                                    target="_top"
                                >
                                    {t.chatgpt}
                                    <Icon name="arrow" size={16} />
                                </a>
                            )}
                            <button
                                className="text-button full"
                                onClick={() =>
                                    navigate(
                                        {
                                            tab: "pros",
                                            dialog: null,
                                            pro: null,
                                            task: null,
                                        },
                                        true,
                                    )
                                }
                            >
                                {u.returnMap}
                            </button>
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
                    {modal === "create" && me.user && (
                        <>
                            <h2>{t.create}</h2>
                            <p className="muted">{d.describeHelp}</p>
                            {taskDraftDirty && (
                                <p className="draft-note">
                                    <Icon name="check" size={15} />
                                    {u.draft}
                                </p>
                            )}
                            {joinedVisit && <p className="small muted">{lang==='ru'?'Попутный выезд':lang==='de'?'Gemeinsamer Termin':'Shared visit'} · {new Date(joinedVisit.startsAt).toLocaleString(lang)} · {lang==='ru'?'Итоговую смету подтвердите в чате':lang==='de'?'Endpreis im Chat bestätigen':'Confirm final quote in chat'}</p>}
                            {invitedProId && (
                                <div className="notice invitation-note">
                                    <Icon name="user" />
                                    <div>
                                        <strong>
                                            {u.invited}
                                            {selectedProfile &&
                                            selectedProfile.id === invitedProId
                                                ? ` · ${selectedProfile.name}`
                                                : ""}
                                        </strong>
                                        <p>{u.inviteNote}</p>
                                        <button
                                            className="text-button"
                                            onClick={() =>
                                                {setInvitedProId(null);setJoinedVisit(null);setPendingVisitId(null);}
                                            }
                                        >
                                            {u.publicInstead}
                                        </button>
                                    </div>
                                </div>
                            )}
                            <form
                                onChange={(e) =>
                                    setTaskDraft(
                                        Object.fromEntries(
                                            new FormData(
                                                e.currentTarget,
                                            ).entries(),
                                        ) as Record<string, string>,
                                    )
                                }
                                onSubmit={(e) => void submit(e, "/tasks")}
                            >
                                <fieldset disabled={taskLocked} className="draft-fields">
                                <label>
                                    {t.taskTitle}
                                    <input
                                        required
                                        name="title"
                                        minLength={5}
                                        maxLength={120}
                                        placeholder={u.titleExample}
                                        defaultValue={taskDraft.title || search.slice(0, 120)}
                                        autoComplete="off"
                                    />
                                </label>
                                <label>
                                    {t.category}
                                    <select
                                        name="category"
                                        defaultValue={
                                            invitedProId
                                                ? category
                                                : taskDraft.category ||
                                                  (category === "all"
                                                      ? "plumbing"
                                                      : category)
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
                                        placeholder={u.descriptionExample}
                                        defaultValue={taskDraft.description}
                                    />
                                </label>
                                <label>{words.time}<input name="preferredTime" maxLength={120} defaultValue={taskDraft.preferredTime} /></label>
                                <p className="muted">{words.point}</p><PointFields lang={lang} point={[Number(taskDraft.pointLat ?? center[0]),Number(taskDraft.pointLng ?? center[1])]} onCity={location=>setTaskDraft(previous=>({...previous,area:location.label.slice(0,120),pointLat:String(location.lat),pointLng:String(location.lng)}))} />
                                <div className="form-row">
                                    <label>
                                        {t.area}
                                        <AreaSelect
                                            value={taskDraft.area || areaName}
                                            lang={lang}
                                            onSelect={(value) => {
                                                const district = districts.find(
                                                    (d) => d[lang] === value,
                                                );
                                                if (district) {
                                                    setCenter(district.center);
                                                    setDistrictIndex(
                                                        districts.indexOf(
                                                            district,
                                                        ),
                                                    );
                                                }
                                            }}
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
                                            inputMode="decimal"
                                            defaultValue={taskDraft.budget}
                                        />
                                        <span className="field-help">{d.budgetHelp}</span>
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
                                </fieldset>
                                <ProcessingConsent key={`${me.user.id}:task:${lang}`} lang={lang}/>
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
                    {modal === "pro" && me.user && (
                        <>
                            {userProfile && <NeighborhoodInsights profile={userProfile} lang={lang} t={t} onJobs={openNearbyJobs} />}
                            <h2>{t.profileTitle}</h2>
                            <p className="muted">{t.profileSub}</p>
                            <form
                                onChange={(e) => {
                                    setProfileDirty(true);
                                    setProfileDraft(
                                        Object.fromEntries(
                                            new FormData(
                                                e.currentTarget,
                                            ).entries(),
                                        ) as Record<string, string>,
                                    );
                                }}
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
                                        autoComplete="name"
                                        defaultValue={
                                            profileDraft.name ??
                                            userProfile?.name ??
                                            me.user?.name
                                        }
                                    />
                                </label>
                                <label>
                                    {t.category}
                                    <select
                                        name="category"
                                        defaultValue={
                                            profileDraft.category ||
                                            userProfile?.category ||
                                            "plumbing"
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
                                        defaultValue={
                                            profileDraft.bio ?? userProfile?.bio
                                        }
                                    />
                                </label>
                                <p className="muted">{words.point}</p><PointFields key={profileCoords?.join(",")} lang={lang} point={profileCoords || (userProfile ? [userProfile.lat,userProfile.lng] : center)} onCity={location=>{setProfileCoords([location.lat,location.lng]);setProfileDraft(previous=>({...previous,area:location.label.slice(0,120),pointLat:String(location.lat),pointLng:String(location.lng)}));setProfileDirty(true);}} />
                                <div className="form-row">
                                    <label>
                                        {t.area}
                                        <AreaSelect
                                            value={
                                                profileDraft.area ??
                                                userProfile?.area ??
                                                areaName
                                            }
                                            lang={lang}
                                            onSelect={(value) => {
                                                const district = districts.find(
                                                    (d) => d[lang] === value,
                                                );
                                                if (district)
                                                    setProfileCoords(
                                                        district.center,
                                                    );
                                            }}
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
                                                profileDraft.priceFrom ??
                                                userProfile?.priceFrom ??
                                                1000
                                            }
                                            required
                                        />
                                    </label>
                                </div>
                                <label>{lang==='ru'?'Радиус работы, км':lang==='de'?'Arbeitsradius, km':'Service radius, km'}<input name="serviceRadiusKm" type="number" min={1} max={100} step={1} defaultValue={userProfile?.serviceRadiusKm||30} inputMode="numeric"/></label>
                                <p className="small muted">{lang==='ru'?'Статус «Принимает заказы» действует 7 дней после сохранения анкеты. Подтвердите его снова, когда будете готовы к новым задачам.':lang==='de'?'Der Status „Verfügbar“ gilt 7 Tage nach dem Speichern. Bestätigen Sie ihn erneut, wenn Sie neue Aufträge annehmen.':'Accepting tasks stays active for 7 days after saving. Confirm it again when you are ready for new work.'}</p>
                                <label className="check-label">
                                    <input
                                        type="checkbox"
                                        name="available"
                                        defaultChecked={
                                            Object.keys(profileDraft).length
                                                ? profileDraft.available ===
                                                  "on"
                                                : (userProfile?.available ??
                                                  true)
                                        }
                                    />
                                    {t.available}
                                </label>
                                <div className="notice">
                                    <Icon name="pin" />
                                    {t.mapNote}:{" "}
                                    {profileCoords
                                        ? t.nearMe
                                        : (profileDraft.area ??
                                          userProfile?.area ??
                                          areaName)}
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
                                <ProcessingConsent key={`${me.user.id}:profile:${lang}`} lang={lang}/>
                                <button
                                    className="primary-button full"
                                    disabled={busy}
                                >
                                    {busy ? t.loading : t.save}
                                    <Icon name="check" />
                                </button>
                            </form>
                            {userProfile&&<PublicProfileSettings onDirty={setPublicationDirty} key={me.user.id} userId={me.user.id} lang={lang}/>}
                        </>
                    )}
                    {modal === "area" && (
                        <>
                            <h2>{t.changeArea}</h2>
                            <p className="muted">{cityName}</p>
                            <CitySearch lang={lang} onSelect={location=>{locationGate.current.invalidate();navigate({lat:location.lat,lng:location.lng,areaLabel:location.label,district:-1,dialog:null},true);}}/>
                            <form className="form-grid" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);navigate({lat:Number(f.get("lat")),lng:Number(f.get("lng")),radiusKm:Number(f.get("radiusKm")),district:-1,dialog:null},true);}}><p>{words.point}</p><div className="form-row"><label>{lang==="ru"?"Широта":lang==="de"?"Breitengrad":"Latitude"}<input name="lat" type="number" step="0.01" min="-90" max="90" required defaultValue={center[0]}/></label><label>{lang==="ru"?"Долгота":lang==="de"?"Längengrad":"Longitude"}<input name="lng" type="number" step="0.01" min="-180" max="180" required defaultValue={center[1]}/></label></div><label>{t.nearby} · km<input name="radiusKm" type="number" min="1" max="100" required defaultValue={route.radiusKm}/></label><button className="primary-button">{words.here}</button></form>
                            <div className="area-options">
                                {districts.map((d, i) => (
                                    <button
                                        key={d.en}
                                        className={
                                            districtIndex === i ? "active" : ""
                                        }
                                        onClick={() => {
                                            navigate(
                                                {
                                                    lat: d.center[0],
                                                    lng: d.center[1],
                                                    district: i,
                                                    dialog: null,
                                                    pro: null,
                                                },
                                                true,
                                            );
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
                    {modal === "profile" && selectedProfile?.demonstration && selectedExample && (
                        <ExampleProfileDetails entry={selectedExample} profile={selectedProfile} lang={lang} t={t} onCreate={() => requireAuth("create", selectedProfile.category, null)} />
                    )}
                    {modal === "profile" && selectedProfile?.anonymous && !selectedProfile.demonstration && (
                        <div className="guest-profile">
                            <span className="badge">
                                {t[selectedProfile.category]}
                            </span>
                            <h2>{selectedProfile.name}</h2>
                            <p className="muted">{u.guestArea}</p>
                            <button className="outline-button" type="button" disabled={favoriteBusy===selectedProfile.id} aria-pressed={favoriteIds.includes(selectedProfile.id)} onClick={()=>void toggleFavorite(selectedProfile.id)}>{favoriteIds.includes(selectedProfile.id)?growth.unsave:growth.save}</button>
                            <div className="profile-stats">
                                <div>
                                    <strong>
                                        {selectedProfile.reviewCount
                                            ? selectedProfile.rating.toFixed(1)
                                            : "—"}
                                    </strong>
                                    <span>
                                        {reviewCountLabel(
                                            selectedProfile.reviewCount,
                                            lang,
                                        )}
                                    </span>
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
                                        {selectedProfile.completedCount}
                                    </strong>
                                    <span>{t.completed}</span>
                                </div>
                            </div>
                            <div className="notice">
                                <Icon name="shield" />
                                {u.detailsHidden}
                            </div>
                            <p className="small muted">{d.priceHelp}</p>
                            <button
                                className="primary-button full"
                                onClick={() => requireAuth("profile")}
                            >
                                {u.unlock}
                                <Icon name="arrow" />
                            </button>
                        </div>
                    )}
                    {modal === "profile" && !selectedProfile && (
                        <div className="empty-state">
                            <Icon name="user" size={35} />
                            <p>{detailLoading ? t.loading : t.notFound}</p>
                            <button className="outline-button" onClick={close}>
                                {u.returnMap}
                            </button>
                        </div>
                    )}
                    {modal === "profile" &&
                        selectedProfile &&
                        !selectedProfile.anonymous && (
                            <div className="profile-detail">
                                    <button
                                        className="text-button share-profile"
                                        onClick={() =>
                                            void shareLink(
                                                "pro",
                                                selectedProfile.id,
                                            )
                                        }
                                    >
                                        <Icon name="send" size={16} />
                                        {u.share}
                                    </button>
                                <div className="profile-top">
                                    <Avatar profile={selectedProfile} />
                                    <div>
                                        <span className="badge">
                                            {selectedProfile.available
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
                                            <span className="rating-star">
                                                ★
                                            </span>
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
                                <p className="price-explanation"><Icon name="info" size={17} />{d.priceHelp}</p>
                                <p className="bio-copy">
                                    {selectedProfile.bio}
                                </p>
                                <h3>{t.works}</h3>
                                <ul className="public-work-list">
                                    {works.length ? (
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
                                <Portfolio key={selectedProfile.id} proId={selectedProfile.id} lang={lang}/>
                                {worksCursor&&<button type="button" className="outline-button" disabled={detailMoreBusy} onClick={()=>void moreProfileDetail('works')}>{growth.more}</button>}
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
                                                    <strong>
                                                        {r.authorName}
                                                    </strong>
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
                                {reviewsCursor&&<button type="button" className="outline-button" disabled={detailMoreBusy} onClick={()=>void moreProfileDetail('reviews')}>{growth.more}</button>}
                                <div className="notice">
                                    <Icon name="shield" />
                                    {t.proofNote}
                                </div>
                                <button
                                    className="primary-button full"
                                    onClick={() => {
                                        requireAuth(
                                            "create",
                                            selectedProfile.category,
                                            selectedProfile.id,
                                        );
                                    }}
                                >
                                    {u.invite}
                                    <Icon name="arrow" />
                                </button>
                                    <button
                                        className="text-button report-button"
                                        onClick={() => requireAuth("report")}
                                    >
                                        <Icon name="flag" size={14} />
                                        {t.report}
                                    </button>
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
                                onClick={() => {
                                    requireAuth("create", undefined, null);
                                }}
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
function Avatar({ profile }: { profile: Profile; }) {
    if (profile.anonymous)
        return (
            <span className="avatar anonymous-avatar" aria-hidden="true">
                <Icon name={profile.category} size={26} />
            </span>
        );
    return profile.avatarUrl ? (
        <Image unoptimized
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

function AreaSelect({
    value,
    onSelect,
}: {
    value: string;
    lang: Lang;
    onSelect: (value: string) => void;
}) {
    return <input name="area" value={value} required maxLength={120} onChange={event=>onSelect(event.target.value)} />;
}

function PointFields({lang,point,onCity}:{lang:Lang;point:[number,number];onCity?:(location:{label:string;lat:number;lng:number})=>void}) {
    const [selected,setSelected]=useState(point);
    return <div><CitySearch lang={lang} onSelect={location=>{setSelected([location.lat,location.lng]);onCity?.(location);}}/><details className="location-details"><summary>{lang==='ru'?'Уточнить координаты вручную':lang==='de'?'Koordinaten manuell anpassen':'Adjust coordinates manually'}</summary><div key={selected.join(',')} className="form-row"><label>{lang==='ru'?'Широта':lang==='de'?'Breitengrad':'Latitude'}<input name="pointLat" type="number" step="0.01" min="-90" max="90" required defaultValue={selected[0]}/></label><label>{lang==='ru'?'Долгота':lang==='de'?'Längengrad':'Longitude'}<input name="pointLng" type="number" step="0.01" min="-180" max="180" required defaultValue={selected[1]}/></label></div></details></div>;
}
