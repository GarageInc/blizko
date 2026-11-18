import type { AnalyticsConfig,EventProperties } from '../analytics/contract.ts';
import type { createTracker } from '../analytics/tracker.ts';

export const analyticsWords = {
    ru: {settings:'Настройки аналитики',enable:'Разрешить аналитику в этой сессии',disable:'Отключить и удалить события сессии',unavailable:'Аналитика недоступна.',retry:'Повторить',failed:'Не удалось применить настройку.',cleanup:'Сбор отключён. Повторите удаление событий сессии.',active:'Аналитика включена для этой сессии.'},
    en: {settings:'Analytics settings',enable:'Allow analytics for this session',disable:'Disable and delete session events',unavailable:'Analytics is unavailable.',retry:'Retry',failed:'Could not apply this setting.',cleanup:'Collection is off. Retry deleting session events.',active:'Analytics is enabled for this session.'},
    de: {settings:'Analyseeinstellungen',enable:'Analyse für diese Sitzung erlauben',disable:'Deaktivieren und Sitzungsereignisse löschen',unavailable:'Analyse ist nicht verfügbar.',retry:'Erneut versuchen',failed:'Einstellung konnte nicht übernommen werden.',cleanup:'Erfassung deaktiviert. Löschen der Sitzungsereignisse erneut versuchen.',active:'Analyse für diese Sitzung aktiviert.'},
};

export function analyticsCategory(value: string): Pick<EventProperties,'category'> {
    return value==='plumbing'||value==='electrical'||value==='handyman'?{category:value}:{};
}

export function createPreferences(tracker: ReturnType<typeof createTracker>, request: (path:string,init?:RequestInit)=>Promise<Response>, blocked=()=>false) {
    let cleanupFailed=false,hasSession=false;
    tracker.subscribe(()=>{if(tracker.isActive())hasSession=true;});
    return {
        async config(lang:'ru'|'en'|'de'): Promise<AnalyticsConfig|null> {
            if (blocked()) return null;
            const response=await request('/analytics/config?lang='+lang);
            if (!response.ok) throw new Error('CONFIG_UNAVAILABLE');
            const config:AnalyticsConfig=await response.json();
            return config.enabled && config.consent_text ? config : null;
        },
        cleanupFailed:()=>cleanupFailed,
        hasSession:()=>hasSession,
        async stop() {
            try { await tracker.optOut(); cleanupFailed=false;hasSession=false; }
            catch { cleanupFailed=true; throw new Error('CLEANUP_FAILED'); }
        },
        blocked,
    };
}
