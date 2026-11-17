import {putAccountObject} from './account-upload.ts';
import {ApiError,json,readBody} from './core.ts';
import type {User} from './contracts.ts';
import {requireLegalReady,requireConsent,consentStatement} from './legal.ts';
import {publicationInput,appOrigin} from './public-catalog.ts';
import {readPhoto} from './task-photos.ts';
export async function handlePublication(request:Request,env:Cloudflare.Env,user:User|null,path:string):Promise<Response|null>{
    if(path!=='profile/publication'&&path!=='profile/publication/photo')return null;
    if(!user)throw new ApiError('AUTH_REQUIRED',401);
    const db=env.DB!,origin=appOrigin(env);
    const own=await db.prepare('SELECT u.name,p.bio FROM profiles p JOIN users u ON u.id=p.id WHERE p.id=?').bind(user.id).first<{name:string;bio:string}>();
    if(!own)throw new ApiError('PROFILE_REQUIRED',409);
    if(path.endsWith('/photo')){
        if(request.method!=='POST')throw new ApiError('NOT_FOUND',404);
        requireLegalReady(env);
        if(!env.BUCKET)throw new ApiError('STORAGE_UNAVAILABLE',503);
        const file=await readPhoto(request);const key=`public-profile/${user.id}/${crypto.randomUUID()}`;
        const old=await db.prepare('SELECT photo_key AS photoKey FROM public_profiles WHERE pro_id=?').bind(user.id).first<{photoKey:string|null}>();
        const now=new Date().toISOString();
        const reserve=await db.prepare(`INSERT INTO public_profiles(pro_id,published,name,bio,city,city_key,updated_at,photo_uploaded_at) VALUES(?,0,'','','','',?,?) ON CONFLICT(pro_id) DO UPDATE SET photo_uploaded_at=excluded.photo_uploaded_at WHERE public_profiles.photo_uploaded_at IS NULL OR public_profiles.photo_uploaded_at<?`).bind(user.id,now,now,new Date(Date.now()-60000).toISOString()).run();
        if(!reserve.meta.changes)throw new ApiError('PHOTO_RATE_LIMIT',429);
        await putAccountObject(env,user.id,key,file.bytes,{httpMetadata:{contentType:file.mime}});
        try{await db.prepare(`INSERT INTO public_profiles(pro_id,published,name,bio,city,city_key,updated_at,photo_key) VALUES(?,0,'','','','',?,?) ON CONFLICT(pro_id) DO UPDATE SET photo_key=excluded.photo_key,photo_url=NULL,updated_at=excluded.updated_at`).bind(user.id,new Date().toISOString(),key).run();}
        catch(error){await env.BUCKET.delete(key);throw error;}
        if(old?.photoKey)await env.BUCKET.delete(old.photoKey).catch(()=>console.error(JSON.stringify({operation:'public_photo.cleanup',code:'DELETE_FAILED'})));
        return json({photoUrl:`${origin}/media/masters/${encodeURIComponent(user.id)}/photo`});
    }
    if(request.method==='GET'){
        const saved=await db.prepare('SELECT published,name,bio,city,years_experience AS yearsExperience,photo_url AS photoUrl,photo_key AS photoKey FROM public_profiles WHERE pro_id=?').bind(user.id).first<{published:number;name:string;bio:string;city:string;yearsExperience:number|null;photoUrl:string|null;photoKey:string|null}>();
        return json({publication:{published:Boolean(saved?.published),name:saved?.name||own.name,bio:saved?.bio||own.bio,city:saved?.city||'',yearsExperience:saved?.yearsExperience??null,photoUrl:saved?.photoKey?`${origin}/media/masters/${encodeURIComponent(user.id)}/photo`:saved?.photoUrl||null}});
    }
    if(request.method!=='PATCH')throw new ApiError('NOT_FOUND',404);
    const input=await readBody(request);
    if(input.published===false&&Object.keys(input).length===1){await db.prepare('UPDATE public_profiles SET published=0,updated_at=? WHERE pro_id=?').bind(new Date().toISOString(),user.id).run();return json({ok:true});}
    const config=requireLegalReady(env);requireConsent(input,config,'processing');
    if(input.published===true)requireConsent(input,config,'publication');
    const value=publicationInput(input);
    const processing=consentStatement(db,user.id,config,'processing',{fields:['name','bio','city','yearsExperience','photo']});
    const publication=value.published?consentStatement(db,user.id,config,'publication',{fields:['name','bio','city','photo','yearsExperience','id','category','priceFrom','rating','reviewCount','completedCount','available']}):null;
    const writes=[processing.statement,...(publication?[publication.statement]:[])];
    writes.push(db.prepare(`INSERT INTO public_profiles(pro_id,published,name,bio,city,city_key,years_experience,photo_url,updated_at,publication_consent_id) VALUES(?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(pro_id) DO UPDATE SET published=excluded.published,name=excluded.name,bio=excluded.bio,city=excluded.city,city_key=excluded.city_key,years_experience=excluded.years_experience,photo_url=excluded.photo_url,updated_at=excluded.updated_at,publication_consent_id=excluded.publication_consent_id`).bind(user.id,value.published?1:0,value.name,value.bio,value.city,value.cityKey,value.yearsExperience,value.photoUrl,new Date().toISOString(),publication?.id||null));await db.batch(writes);
    return json({ok:true,url:`/masters/${encodeURIComponent(user.id)}`});
}
export async function publicPhoto(request:Request,env:Cloudflare.Env,id:string){
    const row=await env.DB!.prepare(`SELECT v.photo_key AS photoKey FROM public_profiles v JOIN profiles p ON p.id=v.pro_id JOIN users u ON u.id=p.id WHERE v.pro_id=? AND EXISTS(SELECT 1 FROM consent_receipts c WHERE c.id=v.publication_consent_id AND c.user_id=p.id AND c.purpose='publication' AND c.revoked_at IS NULL AND c.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) AND v.published=1 AND p.hidden=0 AND u.role='pro'`).bind(id).first<{photoKey:string|null}>();
    if(!row?.photoKey||!env.BUCKET)return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
    const object=await env.BUCKET.get(row.photoKey);if(!object)return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
    return new Response(request.method==='HEAD'?null:object.body,{headers:{'Content-Type':object.httpMetadata?.contentType||'image/jpeg','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
}
