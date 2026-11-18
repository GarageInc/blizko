import {createTracker} from '../analytics/tracker.ts';
import {createPreferences} from './analytics-preferences.ts';

export function privacySignal() {
    if(typeof navigator==='undefined') return false;
    const privacy=navigator as Navigator & {globalPrivacyControl?:boolean;msDoNotTrack?:string};
    return privacy.globalPrivacyControl===true || [navigator.doNotTrack,privacy.msDoNotTrack,(globalThis as {doNotTrack?:string}).doNotTrack].some(value=>value==='1'||value==='yes');
}
const request=(path:string,init?:RequestInit)=>{
    if(privacySignal() && init?.method!=='DELETE' && path!=='/analytics/journeys/end') return Promise.resolve(new Response(null,{status:403}));
    return fetch('/api'+path,{...init,credentials:'omit',referrerPolicy:'no-referrer'});
};
export const webAnalytics=createTracker({request});
export const webPreferences=createPreferences(webAnalytics,request,privacySignal);
export const webContext=(language:'ru'|'de'|'en')=>({language,device_class:matchMedia('(max-width: 700px), (pointer: coarse)').matches?'mobile' as const:'desktop' as const});
