"use client";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "../lib/client/api";
import type { Lang } from "../lib/client/i18n";

type Location = { label: string; lat: number; lng: number };
interface Props { lang: Lang; onSelect: (location: Location) => void; currentLabel?: string }
export default function CitySearch(props: Props) { return <CitySearchSession key={props.lang} {...props}/>; }
function CitySearchSession({ lang, onSelect, currentLabel }: {
    lang: Lang;
    onSelect: (location: Location) => void;
    currentLabel?: string;
}) {
    const w = {
        ru: { label: "Город", hint: "Название города, без точного адреса", find: "Найти город", loading: "Ищем…", empty: "Ничего не найдено. Уточните название или сохраните прежнюю область.", error: "Поиск города недоступен. Повторите поиск или сохраните прежнюю область.", confirm: "Выберите город из результатов или очистите поиск, чтобы сохранить прежнюю область.", current: "Выбранная область", previous: "Область, указанная в форме или на карте", keep: "Очистить поиск, сохранить область" },
        en: { label: "City", hint: "City name, without your exact address", find: "Find city", loading: "Searching…", empty: "No results. Refine the name or keep the previous area.", error: "City search is unavailable. Retry or keep the previous area.", confirm: "Select a city from the results or clear the search to keep the previous area.", current: "Selected area", previous: "The area set in the form or on the map", keep: "Clear search, keep area" },
        de: { label: "Stadt", hint: "Stadtname, ohne genaue Adresse", find: "Stadt suchen", loading: "Suche…", empty: "Keine Ergebnisse. Namen anpassen oder bisheriges Gebiet behalten.", error: "Stadtsuche nicht verfügbar. Erneut suchen oder bisheriges Gebiet behalten.", confirm: "Eine Stadt aus den Ergebnissen wählen oder die Suche leeren, um das bisherige Gebiet zu behalten.", current: "Gewähltes Gebiet", previous: "Das im Formular oder auf der Karte festgelegte Gebiet", keep: "Suche leeren, Gebiet behalten" },
    }[lang];
    const [query, setQuery] = useState("");
    const [selected, setSelected] = useState<Location | null>(null);
    const [formArea, setFormArea] = useState("");
    const [locations, setLocations] = useState<Location[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const input = useRef<HTMLInputElement>(null);
    const request = useRef<AbortController | null>(null);
    const generation = useRef(0);
    const statusId = useId();
    const unconfirmed = Boolean(query.trim() && query.trim() !== selected?.label);

    // Existing callers keep the chosen area in their enclosing form. An optional
    // explicit label also supports standalone search without changing that API.
    useEffect(() => {
        const form = input.current?.form;
        if (!form) return;
        const readArea = () => {
            const area = form.elements.namedItem("area");
            if (area instanceof HTMLInputElement || area instanceof HTMLSelectElement) setFormArea(area.value);
        };
        readArea();
        form.addEventListener("change", readArea);
        return () => form.removeEventListener("change", readArea);
    }, [selected]);
    useEffect(() => { input.current?.setCustomValidity(unconfirmed ? w.confirm : ""); }, [unconfirmed, w.confirm]);
    useEffect(() => () => {
        request.current?.abort();
        generation.current++;
    }, []);

    function stopSearch() {
        request.current?.abort();
        generation.current++;
        setBusy(false);
        setLocations([]);
        setError("");
    }
    async function search() {
        stopSearch();
        if (query.trim().length < 3) { setError(w.empty); return; }
        const controller = new AbortController();
        request.current = controller;
        const version = generation.current;
        setBusy(true);
        try {
            const result = await api<{ locations: Location[] }>(`/locations?q=${encodeURIComponent(query.trim())}&lang=${lang}`, { signal: controller.signal });
            if (controller.signal.aborted || version !== generation.current) return;
            setLocations(result.locations);
            if (!result.locations.length) setError(w.empty);
        } catch {
            if (!controller.signal.aborted && version === generation.current) setError(w.error);
        } finally {
            if (!controller.signal.aborted && version === generation.current) setBusy(false);
        }
    }
    function choose(location: Location) {
        stopSearch();
        input.current?.setCustomValidity("");
        setSelected(location);
        setQuery(location.label);
        input.current?.blur();
        onSelect(location);
    }
    return <section className="city-search">
        <div role="search"><label>{w.label}<input ref={input} value={query} onChange={event => {
            stopSearch();
            const value = event.target.value;
            event.target.setCustomValidity(value.trim() && value.trim() !== selected?.label ? w.confirm : "");
            setQuery(value);
        }} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void search(); } }} maxLength={80} placeholder={w.hint} autoComplete="off" aria-invalid={unconfirmed || undefined} aria-describedby={statusId} /></label><button type="button" className="primary-button" onClick={() => void search()} disabled={busy}>{busy ? w.loading : w.find}</button></div>
        <p className="muted" id={statusId} aria-live="polite">{w.current}: {currentLabel || selected?.label || formArea || w.previous}.{unconfirmed && <> {w.confirm}</>}</p>
        {query && <button type="button" className="text-button" onClick={() => { stopSearch(); setQuery(""); input.current?.setCustomValidity(""); input.current?.focus(); }}>{w.keep}</button>}
        <ul>{locations.map(location => <li key={`${location.lat}:${location.lng}:${location.label}`}><button type="button" onClick={() => choose(location)}>{location.label}</button></li>)}</ul>
        {error && <p className="muted" role="status">{error}</p>}
        <small><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a> · Photon</small>
    </section>;
}
