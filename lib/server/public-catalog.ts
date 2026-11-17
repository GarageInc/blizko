import {ApiError,numberField,textField} from './core.ts';
export function appOrigin(env?:Cloudflare.Env){const configured=env?.APP_ORIGIN;if(configured){try{const url=new URL(configured);if(url.protocol==='https:'&&!url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash)return url.origin;}catch{}}return origin;}
export const origin='https://blizko-garageinc.givinghotel8.chatgpt.site';
export const publicCategories={plumbing:'Сантехника',electrical:'Электрика',handyman:'Мелкий ремонт'} as const;
export interface PublicProfessional {id:string;name:string;category:string;bio:string;priceFrom:number;city:string;yearsExperience:number|null;photoUrl:string|null;rating:number;reviewCount:number;completedCount:number;available:boolean;updatedAt:string;reviews:{rating:number;comment:string;createdAt:string}[]}
export function cityKey(city:string){return city.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');}
export function publicCollectionPath(category:string,city:string){return `/masters/services/${category}/${encodeURIComponent(cityKey(city))}`;}
const eligible="EXISTS(SELECT 1 FROM consent_receipts c WHERE c.id=v.publication_consent_id AND c.user_id=p.id AND c.purpose='publication' AND c.revoked_at IS NULL AND c.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) AND v.published=1 AND p.hidden=0 AND u.role='pro' AND p.category IN ('plumbing','electrical','handyman')";
const from='FROM public_profiles v JOIN profiles p ON p.id=v.pro_id JOIN users u ON u.id=p.id';
const columns=`p.id,v.name,p.category,v.bio,p.price_from AS priceFrom,v.city,v.years_experience AS yearsExperience,CASE WHEN v.photo_key IS NOT NULL THEN '/media/masters/'||p.id||'/photo' ELSE v.photo_url END AS photoUrl,v.updated_at AS updatedAt,
    CASE WHEN p.available=1 AND p.availability_updated_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-7 days') THEN 1 ELSE 0 END AS available,
    COALESCE((SELECT AVG(r.rating) FROM reviews r JOIN tasks t ON t.id=r.task_id WHERE r.pro_id=p.id AND r.hidden=0 AND t.hidden=0 AND t.status='completed'),0) AS rating,
    (SELECT COUNT(*) FROM reviews r JOIN tasks t ON t.id=r.task_id WHERE r.pro_id=p.id AND r.hidden=0 AND t.hidden=0 AND t.status='completed') AS reviewCount,
    (SELECT COUNT(*) FROM tasks t WHERE t.pro_id=p.id AND t.status='completed' AND t.hidden=0) AS completedCount`;
function professional(row:Omit<PublicProfessional,'reviews'|'available'>&{available:number},base:string):PublicProfessional{return {...row,photoUrl:row.photoUrl?.startsWith('/')?base+row.photoUrl:row.photoUrl,available:Boolean(row.available),rating:Math.round(row.rating*10)/10,reviews:[]};}
export async function listPublicProfiles(env:Cloudflare.Env,filter:{category?:string;city?:string;page?:number}={}){
    const page=Math.max(1,Math.min(100000,Math.trunc(filter.page||1))),pageSize=24;
    const where=[eligible],bindings:string[]=[];
    if(filter.category){where.push('p.category=?');bindings.push(filter.category);}
    if(filter.city){where.push('v.city_key=?');bindings.push(cityKey(filter.city));}
    const clause=where.join(' AND '),db=env.DB!;
    const [count,rows]=await Promise.all([db.prepare(`SELECT COUNT(*) AS total ${from} WHERE ${clause}`).bind(...bindings).first<{total:number}>(),db.prepare(`SELECT ${columns} ${from} WHERE ${clause} ORDER BY v.updated_at DESC,p.id LIMIT ? OFFSET ?`).bind(...bindings,pageSize,(page-1)*pageSize).all<Parameters<typeof professional>[0]>()]);
    return {profiles:rows.results.map(row=>professional(row,appOrigin(env))),total:count?.total||0,page,pageSize};
}
export async function getPublicProfile(env:Cloudflare.Env,id:string){
    if(!/^[\w-]{1,128}$/.test(id))return null;
    const row=await env.DB!.prepare(`SELECT ${columns} ${from} WHERE ${eligible} AND p.id=?`).bind(id).first<Parameters<typeof professional>[0]>();
    return row?professional(row,appOrigin(env)):null;
}
export async function listPublicCities(env:Cloudflare.Env){
    return (await env.DB!.prepare(`SELECT MIN(v.city) AS city,p.category,COUNT(*) AS count ${from} WHERE ${eligible} GROUP BY v.city_key,p.category ORDER BY v.city_key,p.category`).all<{city:string;category:string;count:number}>()).results;
}
export async function publicProfileIds(env:Cloudflare.Env,after='',limit=1000){
    return (await env.DB!.prepare(`SELECT p.id ${from} WHERE ${eligible} AND p.id>? ORDER BY p.id LIMIT ?`).bind(after,limit).all<{id:string}>()).results;
}
export function publicationInput(input:Record<string,unknown>){
    if(typeof input.published!=='boolean')throw new ApiError('INVALID_INPUT');
    const name=textField(input.name,80,2),bio=textField(input.bio,2000,10),city=textField(input.city,80,2);
    if(!/^[\p{L}\p{M} .’'()-]+$/u.test(city))throw new ApiError('INVALID_PUBLIC_CITY');
    const yearsExperience=input.yearsExperience===null||input.yearsExperience===''||input.yearsExperience===undefined?null:numberField(input.yearsExperience,0,80);
    if(yearsExperience!==null&&!Number.isInteger(yearsExperience))throw new ApiError('INVALID_INPUT');
    const raw=input.photoUrl===null||input.photoUrl===undefined?'':textField(input.photoUrl,1000,0);let photoUrl:string|null=null;
    if(raw){let url:URL;try{url=new URL(raw);}catch{throw new ApiError('INVALID_PUBLIC_PHOTO');}if(url.protocol!=='https:'||url.username||url.password||url.hash)throw new ApiError('INVALID_PUBLIC_PHOTO');photoUrl=url.href;}
    return {published:input.published,name,bio,city,cityKey:cityKey(city),yearsExperience,photoUrl};
}

export async function publicSitemapCursors(env:Cloudflare.Env){
    return (await env.DB!.prepare(`SELECT cursor FROM (SELECT LAG(p.id,1,'') OVER(ORDER BY p.id) AS cursor,ROW_NUMBER() OVER(ORDER BY p.id) AS position ${from} WHERE ${eligible}) WHERE (position-1)%1000=0 ORDER BY position`).all<{cursor:string}>()).results;
}
