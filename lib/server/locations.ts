import { ApiError, json, textField, approximateLocation } from './core.ts';
const cache=new Map<string,{expires:number;locations:{label:string;lat:number;lng:number}[]}>();
export async function handleLocations(request:Request){
    if(request.method!=='GET')throw new ApiError('METHOD_NOT_ALLOWED',405);
    const url=new URL(request.url);const query=textField(url.searchParams.get('q'),80,3);const rawLang=url.searchParams.get('lang');const lang=rawLang==='de'||rawLang==='en'?rawLang:'default';const key=`${lang}:${query.toLocaleLowerCase()}`;const hit=cache.get(key);if(hit&&hit.expires>Date.now())return json({locations:hit.locations});
    const target=new URL('https://photon.komoot.io/api/');target.searchParams.set('q',query);target.searchParams.set('limit','5');target.searchParams.set('layer','city');if(lang!=='default')target.searchParams.set('lang',lang);
    try{
        const response=await fetch(target,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(5000),redirect:'manual'});if(!response.ok)throw new ApiError(`LOCATION_UPSTREAM_${response.status}`,503);
        const data=await response.json() as {features?:{properties?:{name?:string;state?:string;country?:string};geometry?:{coordinates?:number[]}}[]};
        const locations=(data.features||[]).slice(0,5).flatMap(f=>{const p=f.properties,point=f.geometry?.coordinates;if(!p?.name||!point||point.length<2||!Number.isFinite(point[0])||!Number.isFinite(point[1]))return[];try{return[{label:[p.name,p.state,p.country].filter(Boolean).join(', ').slice(0,160),...approximateLocation(point[1],point[0])}];}catch{return[];}});
        if(cache.size>=200)cache.delete(cache.keys().next().value!);cache.set(key,{expires:Date.now()+3600_000,locations});return json({locations});
    }catch(error){if(error instanceof ApiError)throw error;const m=error instanceof Error?error.message:'';const reason=/certificate|TLS|SSL/i.test(m)?'TLS':/redirect/i.test(m)?'REDIRECT':/signal/i.test(m)?'SIGNAL':error instanceof SyntaxError?'JSON':error instanceof TypeError?'TYPE':'NETWORK';throw new ApiError('LOCATION_'+reason,503);}
}
