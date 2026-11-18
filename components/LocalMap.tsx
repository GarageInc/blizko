"use client";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, LayerGroup } from "leaflet";
import type { Profile } from "../lib/server/contracts";
import type { Lang, Text } from "../lib/client/i18n";
import "leaflet/dist/leaflet.css";
import { clusterProfiles } from "../lib/client/map-groups";
import { exampleWords } from "../lib/client/example-text";
export interface WorkPoint {
    id: string;
    lat: number;
    lng: number;
    taskTitle?: string;
    completedAt?: string;
    demonstration?: boolean;
}
interface Props {
    profiles: Profile[];
    selected: string | null;
    center: [number, number];
    onSelect: (id: string) => void;
    onMove?: (point: {lat:number;lng:number;radiusKm?:number;west?:number;south?:number;east?:number;north?:number}) => void;
    t: Text;
    lang: Lang;
    works?: WorkPoint[];
    exampleMode?: boolean;
}
export default function LocalMap({
    profiles,
    selected,
    center,
    onSelect,
    onMove,
    t,
    lang,
    works = [],
    exampleMode = false,
}: Props) {
    const examples = exampleWords[lang];
    const initialCenter = useRef(center);
    const container = useRef<HTMLDivElement>(null);
    const map = useRef<LeafletMap | null>(null);
    const markers = useRef<LayerGroup | null>(null);
    const [ready, setReady] = useState(false);
    const [failed, setFailed] = useState(false);
    const hasProfiles = profiles.length > 0;
    const moveRef = useRef(onMove);
    useLayoutEffect(() => { moveRef.current = onMove; }, [onMove]);
    const selectRef = useRef(onSelect);
    useLayoutEffect(() => { selectRef.current = onSelect; }, [onSelect]);
    useEffect(() => {
        let stopped = false;
        import("leaflet")
            .then((L) => {
                if (stopped || !container.current) return;
                const instance = L.map(container.current, {
                    zoomControl: false,
                    scrollWheelZoom: true,
                    attributionControl: true,
                }).setView(initialCenter.current, 14);
                map.current = instance;
                instance.on("dragend", () => { const point=instance.getCenter(),bounds=instance.getBounds(),wrap=(n:number)=>((n+180)%360+360)%360-180,round=(n:number)=>Math.round(n*100)/100; moveRef.current?.({lat:round(point.lat),lng:round(point.lng),west:bounds.getEast()-bounds.getWest()>=360?-180:round(wrap(bounds.getWest())),east:bounds.getEast()-bounds.getWest()>=360?180:round(wrap(bounds.getEast())),south:round(Math.max(-90,bounds.getSouth())),north:round(Math.min(90,bounds.getNorth()))}); });
                L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
                    maxZoom: 18,
                    attribution:
                        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
                })
                    .on("tileerror", () => setFailed(true))
                    .on("tileload", () => setFailed(false))
                    .addTo(instance);
                L.control.zoom({ position: "bottomright" }).addTo(instance);
                markers.current = L.layerGroup().addTo(instance);
                const observer = new ResizeObserver(() =>
                    instance.invalidateSize(),
                );
                observer.observe(container.current);
                (instance as LeafletMap & { cleanup?: () => void }).cleanup =
                    () => observer.disconnect();
                setReady(true);
            })
            .catch(() => setFailed(true));
        return () => {
            stopped = true;
            const current = map.current as
                | (LeafletMap & { cleanup?: () => void })
                | null;
            current?.cleanup?.();
            current?.remove();
            map.current = null;
        };
    }, []);
    useEffect(() => {
        const instance = map.current;
        if (ready && instance) {
            const compact = window.matchMedia("(max-width: 700px), (max-width: 950px) and (max-height: 500px) and (pointer: coarse)").matches;
            // Keep the search area above the mobile card rail. Stored coordinates
            // and the search radius remain unchanged; this only frames the map.
            const railHeight=container.current?.closest(".discovery-grid")?.querySelector(".results-panel")?.getBoundingClientRect().height||0;
            const offset=Math.min(instance.getSize().y*0.46,railHeight/2+50);
            const target = compact && hasProfiles
                ? instance.unproject(instance.project(center, 14).add([0, offset]), 14)
                : center;
            if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
                instance.setView(target, 14, { animate: false });
            else instance.flyTo(target, 14, { duration: 0.7 });
        }
    }, [center, ready, hasProfiles]);
    useEffect(() => {
        if (!ready || !markers.current) return;
        let stopped = false;
        import("leaflet").then((L) => {
            if (stopped || !markers.current) return;
            markers.current.clearLayers();
            L.circleMarker(center, {
                radius: 6,
                color: "#fff",
                weight: 3,
                fillColor: "#637fbc",
                fillOpacity: 1,
            })
                .addTo(markers.current)
                .bindTooltip(t.searchPoint);
            for (const group of clusterProfiles(profiles)) {
                const p = group[0],
                    grouped = group.length > 1;
                const active = group.some((profile) => profile.id === selected);
                const el = document.createElement("div");
                el.className = `rating-pin ${p.demonstration ? "example-pin" : ""} ${active ? "is-selected" : ""} ${grouped ? "group-pin" : ""}`;
                const star = document.createElement("span");
                star.className = "pin-star";
                star.textContent = grouped ? "●" : "★";
                el.appendChild(star);
                el.appendChild(
                    document.createTextNode(
                        grouped
                            ? String(group.length)
                            : p.reviewCount
                              ? p.rating.toFixed(1)
                              : "+",
                    ),
                );
                const marker = L.marker([p.lat, p.lng], {
                    icon: L.divIcon({
                        className: "map-pin-container",
                        html: el,
                        iconSize: [72, 44],
                        iconAnchor: [36, 49],
                        popupAnchor: [0, -44],
                    }),
                    title: `${p.demonstration ? examples.badge + " · " : ""}${grouped ? `${t.mapLegend}: ${group.length}` : p.name}`,
                    keyboard: true,
                    zIndexOffset: active ? 1000 : 100,
                }).addTo(markers.current);
                if (grouped) {
                    const popup = document.createElement("div");
                    popup.className = "map-group-popup";
                    const heading = document.createElement("strong");
                    heading.textContent = `${exampleMode ? examples.professionals : t.mapLegend}: ${group.length}`;
                    popup.appendChild(heading);
                    for (const profile of group) {
                        const button = document.createElement("button");
                        button.type = "button";
                        button.textContent = `${profile.demonstration ? examples.badge + " · " : ""}${profile.name} · ${profile.reviewCount ? `★ ${profile.rating.toFixed(1)}` : t.noRating}`;
                        button.addEventListener("click", () => {
                            map.current?.closePopup();
                            selectRef.current(profile.id);
                        });
                        popup.appendChild(button);
                    }
                    marker.bindPopup(popup);
                } else marker.on("click", () => selectRef.current(p.id));
            }
            const selectedProfile = profiles.find(
                (profile) => profile.id === selected,
            );
            if (
                selectedProfile &&
                map.current &&
                !map.current
                    .getBounds()
                    .contains([selectedProfile.lat, selectedProfile.lng])
            )
                map.current.panTo([selectedProfile.lat, selectedProfile.lng], {
                    animate: !window.matchMedia(
                        "(prefers-reduced-motion: reduce)",
                    ).matches,
                });
            const points = works;
            for (const work of points) {
                const point = L.circleMarker([work.lat, work.lng], {
                    radius: 11,
                    color: "#fff",
                    weight: 2,
                    fillColor: "#797979",
                    fillOpacity: 0.95,
                })
                    .addTo(markers.current)
                    .bindTooltip(work.demonstration ? examples.works : t.worksLegend);
                const content = document.createElement("div");
                content.className = "work-popup";
                const heading = document.createElement("strong");
                heading.textContent = t[(work as WorkPoint).taskTitle as "plumbing"] ||
                      t.worksLegend;
                const proof = document.createElement("p");
                proof.textContent = work.demonstration ? examples.generated : t.proof;
                content.appendChild(heading);
                content.appendChild(proof);
                if ((work as WorkPoint).completedAt) {
                    const date = document.createElement("span");
                    date.textContent = new Date(
                        (work as WorkPoint).completedAt!,
                    ).toLocaleDateString(document.documentElement.lang, {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                    });
                    content.appendChild(date);
                }
                point.bindPopup(content);
                L.circleMarker([work.lat, work.lng], {
                    radius: 22,
                    opacity: 0,
                    fillOpacity: 0,
                })
                    .addTo(markers.current)
                    .bindPopup(content);
            }
        });
        return () => {
            stopped = true;
        };
    }, [profiles, selected, ready, works, center, t, examples, exampleMode]);
    return (
        <div className="map-shell">
            <div
                ref={container}
                className="leaflet-surface"
                aria-label={t.map}
            />
            {failed && (
                <div className="map-error" role="status">
                    {t.mapUnavailable}
                </div>
            )}
            <div className="map-key">
                <span>
                    <i className="dot dark" />
                    {exampleMode ? examples.professionals : t.mapLegend}
                </span>
                <span>
                    <i className="dot sage" />
                    {exampleMode ? examples.works : t.worksLegend}
                </span>

            </div>
            <div className="map-note">
                <span>⌁</span>
                {exampleMode ? examples.mapNote : t.mapNote}
            </div>
        </div>
    );
}
