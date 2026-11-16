"use client";
import { useState } from 'react';import { api } from '../lib/client/api';import type { Lang } from '../lib/client/i18n';
export default function CitySearch({lang,onSelect}:{lang:Lang;onSelect:(location:{label:string;lat:number;lng:number})=>void}){
    const w={ru:{label:'Город',hint:'Название города, без точного адреса',find:'Найти город',loading:'Ищем…',empty:'Ничего не найдено. Уточните название или выберите область на карте.',error:'Поиск города недоступен. Можно выбрать область на карте.'},en:{label:'City',hint:'City name, without your exact address',find:'Find city',loading:'Searching…',empty:'No results. Refine the name or select an area on the map.',error:'City search is unavailable. Select an area on the map.'},de:{label:'Stadt',hint:'Stadtname, ohne genaue Adresse',find:'Stadt suchen',loading:'Suche…',empty:'Keine Ergebnisse. Namen anpassen oder Gebiet auf der Karte wählen.',error:'Stadtsuche nicht verfügbar. Gebiet auf der Karte wählen.'}}[lang];
    const [query,setQuery]=useState(''),[locations,setLocations]=useState<{label:string;lat:number;lng:number}[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
    async function search(){
        if(query.trim().length<3){setError(w.empty);return;}
        setBusy(true);setError('');
        try{const result=await api<{locations:typeof locations}>(`/locations?q=${encodeURIComponent(query.trim())}&lang=${lang}`);setLocations(result.locations);if(!result.locations.length)setError(w.empty);}
        catch{setError(w.error);}finally{setBusy(false);}
    }
    return <section className="city-search"><div role="search"><label>{w.label}<input value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void search();}}} maxLength={80} placeholder={w.hint} autoComplete="off"/></label><button type="button" className="primary-button" onClick={()=>void search()} disabled={busy}>{busy?w.loading:w.find}</button></div><ul>{locations.map(location=><li key={`${location.lat}:${location.lng}:${location.label}`}><button type="button" onClick={()=>onSelect(location)}>{location.label}</button></li>)}</ul>{error&&<p className="muted" role="status">{error}</p>}<small><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a> · Photon</small></section>;
}
