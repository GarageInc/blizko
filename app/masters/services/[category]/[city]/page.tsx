import Link from "next/link";
import type { Metadata } from "next";
import { env } from "cloudflare:workers";
import { notFound } from "next/navigation";
import { listPublicProfiles } from "../../../../../lib/server/public-catalog";
import { CatalogShell, ProfileList, Pagination, categoryNames, cityPath, pageNumber, pagePath } from "../../../_components";
export const dynamic = "force-dynamic";
type Props={params:Promise<{category:string;city:string}>;searchParams:Promise<{page?:string|string[]}>};
async function load(props:Props){const {category,city:rawCity}=await props.params;let city:string;try{city=decodeURIComponent(rawCity);}catch{notFound();}const page=pageNumber((await props.searchParams).page);if(!Object.hasOwn(categoryNames,category)||!city.trim()||!page)notFound();const data=await listPublicProfiles(env,{category,city,page});if(!data.profiles.length)notFound();return{data,category,city:data.profiles[0].city};}
export async function generateMetadata(props:Props):Promise<Metadata>{const {data,category,city}=await load(props);const title=`${categoryNames[category]} — ${city}${data.page>1?` · страница ${data.page}`:""} | Близко`;const description=`Реальные открытые анкеты: ${categoryNames[category].toLocaleLowerCase("ru")} · ${city}. Изучите описание работ, опыт и отзывы перед обсуждением задачи.`;return{title,description,alternates:{canonical:pagePath(cityPath(category,city),data.page)},openGraph:{type:"website",title,description,url:pagePath(cityPath(category,city),data.page)},twitter:{card:"summary",title,description}};}
export default async function CityCategory(props:Props){const {data,category,city}=await load(props);return <CatalogShell><div className="catalog-heading"><Link prefetch={false} href="/masters">← Все мастера</Link><h1>{categoryNames[category]} · {city}</h1><p>Открытых анкет: {data.total}. Сравните описание работ и опыт. Итоговую стоимость и доступное время согласуйте с выбранным исполнителем.</p><Link prefetch={false} href={`/services/${category}`}>Как подготовить задачу →</Link></div><ProfileList profiles={data.profiles}/><Pagination path={cityPath(category,city)} {...data}/></CatalogShell>;}
