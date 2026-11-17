import Image from "next/image";
import Link from "next/link";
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
    return <main className="public-catalog"><nav className="catalog-navigation" aria-label="Основная навигация"><Link prefetch={false} className="catalog-brand" href="/">Близко<span>.</span></Link><Link prefetch={false} href="/masters">Каталог мастеров</Link><Link prefetch={false} className="catalog-map-link" href="/">Карта и поиск →</Link></nav><form action="/" method="get" className="catalog-search" role="search"><label htmlFor="catalog-service-search">Найти мастера<input id="catalog-service-search" name="q" type="search" maxLength={100} placeholder="Что нужно сделать? Например, заменить кран"/></label><button type="submit" className="primary-button">Найти на карте</button></form>{children}<div className="catalog-footer"><Link prefetch={false} href="/?dialog=create">Описать задачу →</Link><span>Точную стоимость и время согласуйте с исполнителем.</span></div></main>;
}
export function ProfileList({ profiles }: { profiles: PublicProfessional[] }) {
    return <ul className="catalog-list">{profiles.map(profile => <li key={profile.id}><article className="catalog-card">
        <Link prefetch={false} className="catalog-avatar" href={`/masters/${encodeURIComponent(profile.id)}`} aria-label={`Профиль: ${profile.name}`}>{profile.photoUrl ? <Image unoptimized src={profile.photoUrl} alt="" width={72} height={72} loading="lazy"/> : <span aria-hidden="true">{profile.name.slice(0,1)}</span>}</Link>
        <div><p className="catalog-kicker">{categoryNames[profile.category] || profile.category} · {profile.city}</p><h2><Link prefetch={false} href={`/masters/${encodeURIComponent(profile.id)}`}>{profile.name}</Link></h2><p className="catalog-bio">{profile.bio}</p><div className="catalog-facts">{profile.reviewCount > 0 && <span>Оценка {profile.rating.toFixed(1)} / 5 · отзывов: {profile.reviewCount}</span>}{profile.completedCount > 0 && <span>Завершённых заказов: {profile.completedCount}</span>}</div></div>
        <div className="catalog-card-action"><strong>{profile.priceFrom > 0 ? `От ${profile.priceFrom.toLocaleString("ru-RU")} ₽` : "Цена по договорённости"}</strong><Link prefetch={false} href={`/masters/${encodeURIComponent(profile.id)}`}>Подробнее →</Link></div>
    </article></li>)}</ul>;
}
export function Pagination({ path, page, pageSize, total }: { path:string;page:number;pageSize:number;total:number }) {
    const pages=Math.ceil(total/pageSize);
    if(pages<2)return null;
    return <nav className="catalog-pagination" aria-label="Страницы каталога">{page>1 && <Link prefetch={false} rel="prev" href={pagePath(path,page-1)}>← Предыдущая</Link>}<span aria-current="page">Страница {page} из {pages}</span>{page<pages && <Link prefetch={false} rel="next" href={pagePath(path,page+1)}>Следующая →</Link>}</nav>;
}
export function JsonLd({ value }: { value: unknown }) {return <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(value).replace(/</g,"\\u003c")}}/>;}
