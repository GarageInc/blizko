import {ApiError,json,readBody} from './core.ts';
import type {User} from './contracts.ts';
import {legalReadiness,requireLegalReady,consentText} from './legal.ts';
import {isAdminSession} from './auth.ts';
export async function handleLegalApi(request:Request,env:Cloudflare.Env,user:User|null,path:string):Promise<Response|null>{
    if(!path.startsWith('legal/'))return null;
    const db=env.DB!;
    if(path==='legal/config'&&request.method==='GET'){const config=legalReadiness(env);return json({ready:config.ready,operatorName:config.operatorName,contactEmail:config.contactEmail,policyVersion:config.policyVersion,texts:config.ready?{processing:consentText(config,'processing'),publication:consentText(config,'publication'),import:consentText(config,'import')}:null});}
    if(!user)throw new ApiError('AUTH_REQUIRED',401);
    if(path==='legal/consents'&&request.method==='GET')return json({consents:(await db.prepare('SELECT id,purpose,version,consent_text AS consentText,scope,created_at AS createdAt,expires_at AS expiresAt,revoked_at AS revokedAt FROM consent_receipts WHERE user_id=? ORDER BY created_at DESC LIMIT 200').bind(user.id).all()).results});
    const revoke=path.match(/^legal\/consents\/([\w-]{1,128})$/);
    if(revoke&&request.method==='DELETE'){
        const now=new Date().toISOString();await db.batch([
            // Apply withdrawal while the receipt is live, then mark it revoked in this transaction.
            db.prepare(`UPDATE public_profiles SET published=0,updated_at=? WHERE pro_id=?
                AND EXISTS(SELECT 1 FROM consent_receipts c WHERE c.id=? AND c.user_id=public_profiles.pro_id
                    AND c.revoked_at IS NULL AND (c.purpose='processing' OR c.id=public_profiles.publication_consent_id))`).bind(now,user.id,revoke[1]),
            db.prepare(`DELETE FROM profile_imports WHERE user_id=?
                AND EXISTS(SELECT 1 FROM consent_receipts c WHERE c.id=? AND c.user_id=profile_imports.user_id
                    AND c.revoked_at IS NULL AND (c.purpose='processing' OR c.id=profile_imports.consent_id))`).bind(user.id,revoke[1]),
            db.prepare('UPDATE consent_receipts SET revoked_at=? WHERE id=? AND user_id=? AND revoked_at IS NULL').bind(now,revoke[1],user.id),
        ]);return json({ok:true});
    }
    if(path==='legal/export'&&request.method==='GET'){
        const queries=[['account','SELECT id,name,role,avatar_url AS avatarUrl,created_at AS createdAt FROM users WHERE id=?'],['profile','SELECT category,bio,price_from AS priceFrom,lat,lng,area,available,service_radius_km AS serviceRadiusKm FROM profiles WHERE id=?'],['publication','SELECT published,name,bio,city,years_experience AS yearsExperience,updated_at AS updatedAt FROM public_profiles WHERE pro_id=?'],['imports','SELECT id,source_url AS sourceUrl,source_kind AS sourceKind,payload,status,created_at AS createdAt,expires_at AS expiresAt FROM profile_imports WHERE user_id=? ORDER BY created_at DESC LIMIT 1000'],['consents','SELECT id,purpose,version,consent_text AS consentText,scope,created_at AS createdAt,revoked_at AS revokedAt FROM consent_receipts WHERE user_id=? ORDER BY created_at DESC LIMIT 1000'],['messages','SELECT id,task_id AS taskId,body,created_at AS createdAt FROM messages WHERE sender_id=? ORDER BY created_at DESC LIMIT 1000']] as const;
        const results=await Promise.all(queries.map(async([name,sql])=>[name,(await db.prepare(sql).bind(user.id).all()).results]));
        return json({generatedAt:new Date().toISOString(),data:Object.fromEntries(results),limitPerSection:1000,scope:'Account, profile, imports, consent history and your own sent messages. Further access requests can be sent to the operator.'},200,{'Content-Disposition':'attachment; filename="blizko-data.json"'});
    }
    if(path==='legal/requests'&&request.method==='GET')return json({requests:(await db.prepare('SELECT id,kind,status,created_at AS createdAt,resolved_at AS resolvedAt FROM privacy_requests WHERE user_id=? ORDER BY created_at DESC LIMIT 100').bind(user.id).all()).results});
    if(path==='legal/requests'&&request.method==='POST'){
        requireLegalReady(env);const input=await readBody(request);if(!['access','correction','deletion','objection'].includes(String(input.kind)))throw new ApiError('INVALID_INPUT');
        const existing=await db.prepare("SELECT id FROM privacy_requests WHERE user_id=? AND kind=? AND status='pending'").bind(user.id,input.kind as string).first<{id:string}>();if(existing)return json({id:existing.id});
        const id=crypto.randomUUID(),now=new Date().toISOString();await db.batch([db.prepare('INSERT INTO privacy_requests(id,user_id,kind,created_at) VALUES(?,?,?,?)').bind(id,user.id,input.kind as string,now),...(input.kind==='deletion'||input.kind==='objection'?[db.prepare('UPDATE public_profiles SET published=0,updated_at=? WHERE pro_id=?').bind(now,user.id)]:[])]);return json({id,status:'pending'},201);
    }
    if(path==='legal/admin/requests'&&request.method==='GET'){
        if(!await isAdminSession(request,env,user))throw new ApiError('FORBIDDEN',403);
        return json({requests:(await db.prepare("SELECT id,user_id AS userId,kind,status,created_at AS createdAt FROM privacy_requests WHERE status='pending' ORDER BY created_at LIMIT 200").all()).results});
    }
    throw new ApiError('NOT_FOUND',404);
}
