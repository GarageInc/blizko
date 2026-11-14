"use client";
import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, LayerGroup } from "leaflet";
import type { Profile } from "../lib/server/contracts";
import type { Text } from "../lib/client/i18n";
import "leaflet/dist/leaflet.css";
import { groupProfilesByLocation } from "../lib/client/map-groups";
export interface WorkPoint {
    id: string;
    lat: number;
    lng: number;
    taskTitle?: string;
    completedAt?: string;
}
interface Props {
    profiles: Profile[];
    selected: string | null;
    center: [number, number];
    onSelect: (id: string) => void;
    t: Text;
    works?: WorkPoint[];
    demo: boolean;
}
export default function LocalMap({
    profiles,
    selected,
    center,
    onSelect,
    t,
    works = [],
    demo,
}: Props) {
    const container = useRef<HTMLDivElement>(null);
    const map = useRef<LeafletMap | null>(null);
    const markers = useRef<LayerGroup | null>(null);
    const [ready, setReady] = useState(false);
    const [failed, setFailed] = useState(false);
    const selectRef = useRef(onSelect);
    selectRef.current = onSelect;
    useEffect(() => {
        let stopped = false;
        import("leaflet")
            .then((L) => {
                if (stopped || !container.current) return;
                const instance = L.map(container.current, {
                    zoomControl: false,
                    scrollWheelZoom: true,
                    attributionControl: true,
                }).setView(center, 14);
                map.current = instance;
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
        if (ready) {
            if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
                map.current?.setView(center, 14, { animate: false });
            else map.current?.flyTo(center, 14, { duration: 0.7 });
        }
    }, [center[0], center[1], ready]);
    useEffect(() => {
        if (!ready || !markers.current) return;
        let stopped = false;
        import("leaflet").then((L) => {
            if (stopped || !markers.current) return;
            markers.current.clearLayers();
            L.circle(center, {
                radius: 900,
                color: "#72855b",
                weight: 1,
                dashArray: "5 8",
                fillColor: "#cbdc9a",
                fillOpacity: 0.07,
                interactive: false,
            }).addTo(markers.current);
            L.circleMarker(center, {
                radius: 6,
                color: "#fff",
                weight: 3,
                fillColor: "#637fbc",
                fillOpacity: 1,
            })
                .addTo(markers.current)
                .bindTooltip(t.searchPoint);
            for (const group of groupProfilesByLocation(profiles)) {
                const p = group[0],
                    grouped = group.length > 1;
                const active = group.some((profile) => profile.id === selected);
                const el = document.createElement("div");
                el.className = `rating-pin ${active ? "is-selected" : ""} ${grouped ? "group-pin" : ""}`;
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
                        iconSize: [67, 39],
                        iconAnchor: [33, 47],
                    }),
                    title: grouped ? `${t.mapLegend}: ${group.length}` : p.name,
                    keyboard: true,
                    zIndexOffset: active ? 1000 : 100,
                }).addTo(markers.current);
                if (grouped) {
                    const popup = document.createElement("div");
                    popup.className = "map-group-popup";
                    const heading = document.createElement("strong");
                    heading.textContent = `${t.mapLegend}: ${group.length}`;
                    popup.appendChild(heading);
                    for (const profile of group) {
                        const button = document.createElement("button");
                        button.type = "button";
                        button.textContent = `${profile.name} · ${profile.reviewCount ? `★ ${profile.rating.toFixed(1)}` : t.noRating}`;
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
            const points = demo
                ? profiles.slice(0, 5).map((p, i) => ({
                      id: `example-work-${i}`,
                      lat: p.lat - 0.003,
                      lng: p.lng + 0.004,
                  }))
                : works;
            for (const work of points) {
                const point = L.circleMarker([work.lat, work.lng], {
                    radius: 11,
                    color: "#fff",
                    weight: 2,
                    fillColor: "#75937c",
                    fillOpacity: 0.95,
                })
                    .addTo(markers.current)
                    .bindTooltip(t.worksLegend);
                const content = document.createElement("div");
                content.className = "work-popup";
                const heading = document.createElement("strong");
                heading.textContent = demo
                    ? t.exampleWork
                    : t[(work as WorkPoint).taskTitle as "plumbing"] ||
                      t.worksLegend;
                const proof = document.createElement("p");
                proof.textContent = demo ? t.demo : t.proof;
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
    }, [profiles, selected, ready, works, center[0], center[1], t, demo]);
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
            <div className="map-heading">
                <span className="map-kicker">BLIZKO MAP</span>
                <h3>{t.mapTitle}</h3>
                <p>{t.mapSubtitle}</p>
            </div>
            <div className="map-key">
                <span>
                    <i className="dot dark" />
                    {t.mapLegend}
                </span>
                <span>
                    <i className="dot sage" />
                    {t.worksLegend}
                </span>
                {demo && <b>{t.demo}</b>}
            </div>
            <div className="map-note">
                <span>⌁</span>
                {t.mapNote}
            </div>
        </div>
    );
}
