import {hash} from './core.ts';
import {origin,appOrigin,publicCategories,publicCollectionPath,publicProfileIds,publicSitemapCursors,listPublicCities} from './public-catalog.ts';
export const xmlEscape=(value:unknown)=>String(value).replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]!)).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');
const document=(body:string)=>new Response(`<?xml version="1.0" encoding="UTF-8"?>${body}`,{headers:{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex'}});
const urls=(paths:string[],base:string=origin)=>document(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map(path=>`<url><loc>${xmlEscape(base+path)}</loc></url>`).join('')}</urlset>`);
export async function yandexFeed(env:Cloudflare.Env,category:string){
    const origin=appOrigin(env);
    // A single bounded query avoids a per-professional read waterfall. Never truncate silently.
    const rows=(await env.DB!.prepare(`SELECT p.id,v.name,v.bio,v.city,v.city_key AS cityKey,v.years_experience AS yearsExperience,p.price_from AS price,
        CASE WHEN v.photo_key IS NOT NULL THEN ?||'/media/masters/'||p.id||'/photo' ELSE v.photo_url END AS picture,
        COALESCE((SELECT AVG(r.rating) FROM reviews r JOIN tasks t ON t.id=r.task_id WHERE r.pro_id=p.id AND r.hidden=0 AND t.hidden=0 AND t.status='completed'),0) AS rating,
        (SELECT COUNT(*) FROM reviews r JOIN tasks t ON t.id=r.task_id WHERE r.pro_id=p.id AND r.hidden=0 AND t.hidden=0 AND t.status='completed') AS reviewCount
        FROM public_profiles v JOIN profiles p ON p.id=v.pro_id JOIN users u ON u.id=p.id
        WHERE EXISTS(SELECT 1 FROM consent_receipts c WHERE c.id=v.publication_consent_id AND c.user_id=p.id AND c.purpose='publication' AND c.revoked_at IS NULL AND c.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) AND v.published=1 AND p.hidden=0 AND u.role='pro' AND p.category=? AND p.price_from>0 AND p.available=1 AND p.availability_updated_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-7 days') AND v.years_experience IS NOT NULL AND (v.photo_key IS NOT NULL OR v.photo_url IS NOT NULL) ORDER BY p.id LIMIT 1001`).bind(origin,category).all<{id:string;name:string;bio:string;city:string;cityKey:string;yearsExperience:number;price:number;picture:string;rating:number;reviewCount:number}>()).results;
    if(rows.length>1000)return new Response('Feed capacity exceeded',{status:503,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex'}});
    // Sets share the exact canonical collection URLs linked from the HTML catalog.
    const cities=[...new Set(rows.map(row=>row.cityKey))];const ids=new Map(await Promise.all(cities.map(async city=>[city,await hash(city)] as const)));const setId=(city:string)=>`s${ids.get(city)}`;
    const label=publicCategories[category as keyof typeof publicCategories];
    const sets=cities.map(city=>`<set id="${setId(city)}"><name>${xmlEscape(`${label} · ${rows.find(row=>row.cityKey===city)!.city}`)}</name><url>${xmlEscape(origin+publicCollectionPath(category,city))}</url></set>`).join('');
    const offers=rows.map(row=>{
        const url=`${origin}/masters/${row.id}`;
        const param=(name:string,value:unknown)=>`<param name="${xmlEscape(name)}">${xmlEscape(value)}</param>`;
        return `<offer id="${xmlEscape(row.id)}"><name>${xmlEscape(`${row.name} · №${row.id}`)}</name><url>${xmlEscape(url)}</url><price from="true">${row.price}</price><currencyId>RUR</currencyId><categoryId>11</categoryId><set-ids>${setId(row.cityKey)}</set-ids><picture>${xmlEscape(row.picture)}</picture><description>${xmlEscape(`${label}. ${row.bio}`)}</description>${param('Рейтинг',Math.round(row.rating*10)/10)}${param('Число отзывов',row.reviewCount)}${param('Годы опыта',row.yearsExperience)}${param('Регион',row.city)}${param('Конверсия',0)}${param('Ссылка на профиль исполнителя',url)}${param('Ссылка на создание заказа',`${origin}/?category=${encodeURIComponent(category)}&dialog=create`)}${param('Исполнитель проверен','false')}${param('Выполняется по адресу заказчика','true')}</offer>`;
    }).join('');
    return document(`<yml_catalog date="${new Date().toISOString().slice(0,16).replace('T',' ')}"><shop><name>Близко</name><company>Близко</company><url>${origin}</url><currencies><currency id="RUR" rate="1"/></currencies><categories><category id="1">Исполнитель</category><category id="11" parentId="1">Ремонт и строительство</category></categories><sets>${sets}</sets><offers>${offers}</offers></shop></yml_catalog>`);
}
export async function handlePublicDiscovery(request:Request,env:Cloudflare.Env):Promise<Response|null>{
    if(!['GET','HEAD'].includes(request.method))return null;
    const origin=appOrigin(env);
    const path=new URL(request.url).pathname;
    const feed=path.match(/^\/feeds\/yandex\/(plumbing|electrical|handyman)\.yml$/);
    if(feed)return yandexFeed(env,feed[1]);
    if(path==='/sitemap.xml'){
        const paths=['/sitemaps/pages.xml',...(await publicSitemapCursors(env)).map(row=>`/sitemaps/masters/${row.cursor||'start'}.xml`)];
        if(paths.length>50000)return new Response('Sitemap index capacity exceeded',{status:503});
        return document(`<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map(path=>`<sitemap><loc>${xmlEscape(origin+path)}</loc></sitemap>`).join('')}</sitemapindex>`);
    }
    if(path==='/sitemaps/pages.xml'){
        const cities=await listPublicCities(env);const paths=['/','/services/plumbing','/services/electrical','/services/handyman'];
        if(cities.length)paths.push('/masters',...cities.map(row=>publicCollectionPath(row.category,row.city)));
        if(paths.length>50000)return new Response('Sitemap capacity exceeded',{status:503});return urls(paths,origin);
    }
    const shard=path.match(/^\/sitemaps\/masters\/([\w-]{1,128})\.xml$/);
    if(shard)return urls((await publicProfileIds(env,shard[1]==='start'?'':shard[1],1000)).map(row=>`/masters/${row.id}`),origin);
    return null;
}
