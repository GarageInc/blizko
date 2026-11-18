"use client";
import {useEffect,useRef,useState} from 'react';
import {api,ApiError} from '../lib/client/api';
import type {Lang} from '../lib/client/i18n';

const words={
    ru:{title:'События воронки',period:'Период',day:'Последние 24 часа',week:'Последние 7 дней',download:'Скачать JSON',limit:'До 5 000 событий за выгрузку.',failed:'Не удалось скачать события. Повторите попытку.',count:'Скачано событий',truncated:'Выгрузка достигла лимита.'},
    en:{title:'Funnel events',period:'Period',day:'Last 24 hours',week:'Last 7 days',download:'Download JSON',limit:'Up to 5,000 events per export.',failed:'Could not download events. Try again.',count:'Events downloaded',truncated:'The export reached its limit.'},
    de:{title:'Trichterereignisse',period:'Zeitraum',day:'Letzte 24 Stunden',week:'Letzte 7 Tage',download:'JSON herunterladen',limit:'Bis zu 5.000 Ereignisse pro Export.',failed:'Ereignisse konnten nicht heruntergeladen werden. Erneut versuchen.',count:'Heruntergeladene Ereignisse',truncated:'Exportlimit erreicht.'},
};

interface EventPage {events:unknown[];nextCursor:string|null;hasMore:boolean;schema_version:number;retention_days:number}
export async function fetchEventExport(days:number,signal:AbortSignal){
    const now=Date.now(),to=new Date(now).toISOString(),from=new Date(now-days*86400000).toISOString();
    const events:unknown[]=[],seen=new Set<string>();
    let cursor='',truncated=false,schema_version=0,retention_days=0;
    do {
        const limit=Math.min(500,5000-events.length);
        const params=new URLSearchParams({from,to,limit:String(limit)});
        if(cursor)params.set('cursor',cursor);
        const page=await api<EventPage>('/analytics/admin/events?'+params,{signal});
        if(page.events.length>limit)throw new Error('INVALID_PAGE');
        events.push(...page.events);
        schema_version=page.schema_version;retention_days=page.retention_days;
        if(!page.hasMore)break;
        if(events.length>=5000){truncated=true;break;}
        if(!page.events.length||!page.nextCursor||seen.has(page.nextCursor))throw new Error('INVALID_CURSOR');
        cursor=page.nextCursor;seen.add(cursor);
    }while(events.length<5000);
    return {schema_version,retention_days,from,to,truncated,events:events.slice(0,5000)};
}

export default function AdminAnalytics({lang,onAccessLost}:{lang:Lang;onAccessLost:()=>void}){
    const [days,setDays]=useState(1),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
    const request=useRef<AbortController|null>(null);
    const w=words[lang];
    useEffect(()=>()=>{request.current?.abort();},[]);
    async function download(){
        if(request.current)return;
        const controller=new AbortController();request.current=controller;
        setBusy(true);setMessage('');
        try{
            const data=await fetchEventExport(days,controller.signal);
            if(controller.signal.aborted)return;
            const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
            const link=document.createElement('a');link.href=url;
            link.download='blizko-funnel-'+data.to.slice(0,10)+'.json';
            document.body.appendChild(link);link.click();link.remove();
            setTimeout(()=>URL.revokeObjectURL(url),1000);
            setMessage(w.count+' · '+data.events.length+(data.truncated?' · '+w.truncated:''));
        }catch(error){
            if(controller.signal.aborted)return;
            if(error instanceof ApiError && [401,403].includes(error.status))onAccessLost();
            else setMessage(w.failed);
        }finally{request.current=null;if(!controller.signal.aborted)setBusy(false);}
    }
    return <section><h2>{w.title}</h2><p>{w.limit}</p><label>{w.period} <select value={days} disabled={busy} onChange={event=>setDays(Number(event.target.value))}><option value={1}>{w.day}</option><option value={7}>{w.week}</option></select></label>
        <button className="outline-button" disabled={busy} onClick={()=>void download()}>{w.download}</button><p role="status">{message}</p></section>;
}
