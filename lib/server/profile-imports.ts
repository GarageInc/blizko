import {ApiError,json,readBody,textField,hash} from './core.ts';
import type {User} from './contracts.ts';
import {requireLegalReady,requireConsent,consentStatement} from './legal.ts';
import {publicationInput} from './public-catalog.ts';
export async function handleProfileImports(request:Request,env:Cloudflare.Env,user:User|null,path:string):Promise<Response|null>{
    const match=path.match(/^profile\/imports(?:\/([\w-]{1,128})(?:\/(apply))?)?$/);if(!match)return null;
    if(!user)throw new ApiError('AUTH_REQUIRED',401);const db=env.DB!,id=match[1],apply=match[2];
    if(apply&&request.method!=='POST')throw new ApiError('NOT_FOUND',404);
    if(request.method==='DELETE'&&id){await db.prepare('DELETE FROM profile_imports WHERE id=? AND user_id=?').bind(id,user.id).run();return json({ok:true});}
    const config=requireLegalReady(env);
    if(request.method==='GET'&&!id)return json({imports:(await db.prepare("SELECT id,source_url AS sourceUrl,source_kind AS sourceKind,payload,created_at AS createdAt,expires_at AS expiresAt FROM profile_imports WHERE user_id=? AND status='draft' AND expires_at>? ORDER BY created_at DESC LIMIT 20").bind(user.id,new Date().toISOString()).all()).results.map((row:Record<string,unknown>)=>({...row,payload:JSON.parse(row.payload as string)}))});
    if(request.method!=='POST')throw new ApiError('NOT_FOUND',404);
    const input=await readBody(request);
    if(id&&apply){
        if(input.reviewed!==true)throw new ApiError('REVIEW_REQUIRED');
        const own=await db.prepare('SELECT id FROM profiles WHERE id=?').bind(user.id).first();if(!own)throw new ApiError('PROFILE_REQUIRED',409);
        // Read the payload inside the write transaction, not into a JS snapshot
        // that could survive deletion or consent withdrawal while awaiting I/O.
        const result=await db.batch([
            db.prepare(`INSERT INTO public_profiles(pro_id,published,name,bio,city,city_key,years_experience,updated_at)
                SELECT i.user_id,0,json_extract(i.payload,'$.name'),json_extract(i.payload,'$.bio'),json_extract(i.payload,'$.city'),json_extract(i.payload,'$.cityKey'),json_extract(i.payload,'$.yearsExperience'),?
                FROM profile_imports i JOIN consent_receipts c ON c.id=i.consent_id AND c.user_id=i.user_id AND c.purpose='import'
                WHERE i.id=? AND i.user_id=? AND i.status='draft' AND i.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') AND c.revoked_at IS NULL AND c.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') AND EXISTS(SELECT 1 FROM profiles p WHERE p.id=i.user_id)
                ON CONFLICT(pro_id) DO UPDATE SET name=excluded.name,bio=excluded.bio,city=excluded.city,city_key=excluded.city_key,years_experience=excluded.years_experience,updated_at=excluded.updated_at WHERE public_profiles.published=0`).bind(new Date().toISOString(),id,user.id),
            db.prepare("UPDATE profile_imports SET status='applied',payload='{}',source_url=NULL WHERE id=? AND user_id=? AND status='draft' AND changes()>0").bind(id,user.id),
        ]);
        if(!result[0].meta.changes){
            const published=await db.prepare('SELECT published FROM public_profiles WHERE pro_id=?').bind(user.id).first<{published:number}>();
            if(published?.published)throw new ApiError('WITHDRAW_PUBLICATION_FIRST',409);
            throw new ApiError('NOT_FOUND',404);
        }
        return json({ok:true,published:false});
    }
    if(id)throw new ApiError('NOT_FOUND',404);
    requireConsent(input,config,'processing');requireConsent(input,config,'import');
    if(input.rightsConfirmed!==true||input.sourceKind!=='own-file')throw new ApiError('IMPORT_PERMISSION_REQUIRED');
    const raw=input.draft;if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new ApiError('INVALID_INPUT');
    const allowed=['name','bio','city','yearsExperience'];if(Object.keys(raw).some(key=>!allowed.includes(key)))throw new ApiError('IMPORT_FIELDS_NOT_ALLOWED');
    const parsed=publicationInput({...raw as Record<string,unknown>,published:false,photoUrl:null});const payload={name:parsed.name,bio:parsed.bio,city:parsed.city,cityKey:parsed.cityKey,yearsExperience:parsed.yearsExperience};
    let sourceUrl:string|null=null;if(input.sourceUrl){const rawUrl=textField(input.sourceUrl,500);let url:URL;try{url=new URL(rawUrl);}catch{throw new ApiError('INVALID_SOURCE_URL');}if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw new ApiError('INVALID_SOURCE_URL');sourceUrl=url.href;}
    const now=new Date().toISOString(),expiresAt=new Date(Date.now()+30*86400_000).toISOString(),newId=crypto.randomUUID();
    const processing=consentStatement(db,user.id,config,'processing',{fields:allowed}),receipt=consentStatement(db,user.id,config,'import',{sourceKind:'own-file',sourceUrl,payloadHash:await hash(JSON.stringify(payload)),rightsConfirmed:true});
    const insert=db.prepare(`INSERT INTO profile_imports(id,user_id,source_url,source_kind,permission_ref,payload,created_at,expires_at,consent_id) SELECT ?,?,?,'own-file',?,?,?,?,? WHERE (SELECT COUNT(*) FROM profile_imports WHERE user_id=? AND status='draft' AND expires_at>?)<20`).bind(newId,user.id,sourceUrl,receipt.id,JSON.stringify(payload),now,expiresAt,receipt.id,user.id,now);
    const result=await db.batch([processing.statement,receipt.statement,insert]);if(!result.at(-1)!.meta.changes)throw new ApiError('IMPORT_LIMIT_REACHED',429);
    return json({id:newId,draft:payload,published:false,expiresAt},201);
}
