import type { ReactNode } from "react";
import type { PublicProfessional } from "../../lib/server/public-catalog";
import { publicCategories, publicCollectionPath } from "../../lib/server/public-catalog";
import "../../components/public-catalog.css";

export const categoryNames: Record<string, string> = publicCategories;
export const cityPath = publicCollectionPath;
export function pageNumber(value: string | string[] | undefined) {
    if (value === undefined) return 1;
    if (typeof value !== "string" || !/^[1-9]\d{0,5}$/.test(value)) return null;
    return Number(value) <= 100000 ? Number(value) : null;
}
export function pagePath(path: string, page: number) { return page === 1 ? path : `${path}?page=${page}`; }
export function CatalogShell({ children }: { children: ReactNode }) {
    return <main className="public-catalog"><nav className="catalog-navigation" aria-label="Основная навигация"><a className="catalog-brand" href="/">Близко<span>.</span></a><a href="/masters">Каталог мастеров</a><a className="catalog-map-link" href="/">Карта и поиск →</a></nav><form action="/" method="get" className="catalog-search" role="search"><label htmlFor="catalog-service-search">Найти мастера<input id="catalog-service-search" name="q" type="search" maxLength={100} placeholder="Что нужно сделать? Например, заменить кран"/></label><button type="submit" className="primary-button">Найти на карте</button></form>{children}<div className="catalog-footer"><a href="/?dialog=create">Описать задачу →</a><span>Точную стоимость и время согласуйте с исполнителем.</span></div></main>;
}
export function ProfileList({ profiles }: { profiles: PublicProfessional[] }) {
    return <ul className="catalog-list">{profiles.map(profile => <li key={profile.id}><article className="catalog-card">
        <a className="catalog-avatar" href={`/masters/${encodeURIComponent(profile.id)}`} aria-label={`Профиль: ${profile.name}`}>{profile.photoUrl ? <img src={profile.photoUrl} alt="" width={72} height={72} loading="lazy"/> : <span aria-hidden="true">{profile.name.slice(0,1)}</span>}</a>
        <div><p className="catalog-kicker">{categoryNames[profile.category] || profile.category} · {profile.city}</p><h2><a href={`/masters/${encodeURIComponent(profile.id)}`}>{profile.name}</a></h2><p className="catalog-bio">{profile.bio}</p><div className="catalog-facts">{profile.reviewCount > 0 && <span>Оценка {profile.rating.toFixed(1)} / 5 · отзывов: {profile.reviewCount}</span>}{profile.completedCount > 0 && <span>Завершённых заказов: {profile.completedCount}</span>}</div></div>
        <div className="catalog-card-action"><strong>{profile.priceFrom > 0 ? `От ${profile.priceFrom.toLocaleString("ru-RU")} ₽` : "Цена по договорённости"}</strong><a href={`/masters/${encodeURIComponent(profile.id)}`}>Подробнее →</a></div>
    </article></li>)}</ul>;
}
export function Pagination({ path, page, pageSize, total }: { path:string;page:number;pageSize:number;total:number }) {
    const pages=Math.ceil(total/pageSize);
    if(pages<2)return null;
    return <nav className="catalog-pagination" aria-label="Страницы каталога">{page>1 && <a rel="prev" href={pagePath(path,page-1)}>← Предыдущая</a>}<span aria-current="page">Страница {page} из {pages}</span>{page<pages && <a rel="next" href={pagePath(path,page+1)}>Следующая →</a>}</nav>;
}
export function JsonLd({ value }: { value: unknown }) {return <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(value).replace(/</g,"\\u003c")}}/>;}
