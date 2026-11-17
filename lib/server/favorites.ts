import {ApiError,json,textField} from './core.ts';
import type {User} from './contracts.ts';
export async function handleFavorites(request:Request,env:Cloudflare.Env,user:User|null,path:string){
    if(path!=='favorites'&&!path.startsWith('favorites/'))return null;
    if(!user)throw new ApiError('AUTH_REQUIRED',401);
    const expected=request.headers.get('X-Action-Owner');if(expected!==null&&expected!==user.id)throw new ApiError('ACCOUNT_CHANGED',409);
    const db=env.DB!;
    if(path==='favorites'&&request.method==='GET')return json({ids:(await db.prepare('SELECT f.pro_id AS id FROM favorites f JOIN profiles p ON p.id=f.pro_id JOIN users u ON u.id=p.id WHERE f.user_id=? AND p.hidden=0 AND u.account_state=\'active\' ORDER BY f.created_at DESC,f.pro_id LIMIT 1000').bind(user.id).all<{id:string}>()).results.map(row=>row.id)});
    const id=textField(path.slice('favorites/'.length),100);
    if(!/^[\w-]+$/.test(id))throw new ApiError('INVALID_INPUT');
    if(request.method==='DELETE'){await db.prepare('DELETE FROM favorites WHERE user_id=? AND pro_id=?').bind(user.id,id).run();return json({ok:true});}
    if(request.method!=='POST')throw new ApiError('NOT_FOUND',404);
    if(id===user.id)throw new ApiError('INVALID_INPUT');
    const inserted=await db.prepare(`INSERT INTO favorites(user_id,pro_id,created_at) SELECT ?,p.id,? FROM profiles p JOIN users target ON target.id=p.id JOIN users owner ON owner.id=? WHERE p.id=? AND p.hidden=0 AND target.account_state='active' AND owner.account_state='active' AND (EXISTS(SELECT 1 FROM favorites WHERE user_id=? AND pro_id=?) OR (SELECT COUNT(*) FROM favorites WHERE user_id=?)<1000) ON CONFLICT(user_id,pro_id) DO NOTHING`).bind(user.id,new Date().toISOString(),user.id,id,user.id,id,user.id).run();
    if(!inserted.meta.changes&&!await db.prepare('SELECT pro_id FROM favorites WHERE user_id=? AND pro_id=?').bind(user.id,id).first())throw new ApiError('FAVORITE_UNAVAILABLE',409);
    return json({ok:true});
}
