"use client";
import { useEffect, useId, useState } from "react";
import type { Neighborhood, Profile } from "../lib/server/contracts";
import type { Lang, Text } from "../lib/client/i18n";
import { discoveryWords } from "../lib/client/discovery-text";
import { api } from "../lib/client/api";
import Icon from "./Icon";

export default function NeighborhoodInsights({ profile, lang, t, onJobs }: {
    profile: Profile;
    lang: Lang;
    t: Text;
    onJobs: () => void;
}) {
    const d = discoveryWords[lang];
    const headingId = useId();
    const [attempt, setAttempt] = useState(0);
    const key = `${profile.id}:${profile.lat}:${profile.lng}:${profile.category}:${profile.serviceRadiusKm}:${attempt}`;
    const [result, setResult] = useState<{ key: string; value: Neighborhood | null; error: boolean; } | null>(null);
    useEffect(() => {
        let stale = false;
        api<{ neighborhood: Neighborhood | null; }>("/profile/neighborhood")
            .then(({ neighborhood }) => {
                if (!stale) setResult({ key, value: neighborhood, error: false });
            })
            .catch(() => {
                if (!stale) setResult({ key, value: null, error: true });
            });
        return () => { stale = true; };
    }, [key, attempt]);
    const current = result?.key === key ? result : null;
    const numbers = new Intl.NumberFormat(lang);
    return (
        <section className="neighborhood-card" aria-labelledby={headingId}>
            <div className="neighborhood-heading">
                <span className="neighborhood-icon"><Icon name="pin" size={23} /></span>
                <div>
                    <h3 id={headingId}>{d.neighborhood}</h3>
                    <p>{t[profile.category]} · {profile.area}</p>
                </div>
                <button className="icon-button" aria-label={t.reload} onClick={() => setAttempt(attempt + 1)}><Icon name="refresh" size={18} /></button>
            </div>
            <div aria-live="polite" aria-busy={!current}>
                {!current ? <p className="muted">{t.loading}</p> : current.error || !current.value ? (
                    <p className="muted">{d.districtError} <button className="text-button" onClick={() => setAttempt(attempt + 1)}>{t.retry}</button></p>
                ) : (
                    <>
                        <dl className="neighborhood-counts">
                            <div><dt>{d.peers}</dt><dd>{numbers.format(current.value.nearbyPros)}</dd></div>
                            <div><dt>{d.demand}</dt><dd>{numbers.format(current.value.openTasks)}</dd></div>
                        </dl>
                        <p className="neighborhood-note">{d.neighborhoodHelp.replace("30",String(current.value.radiusKm))}</p>
                        {current.value.openTasks === 0 && <p className="neighborhood-empty">{d.noDemand}</p>}
                    </>
                )}
            </div>
            <button className="outline-button" onClick={onJobs}>{d.jobs}<Icon name="arrow" size={17} /></button>
        </section>
    );
}
