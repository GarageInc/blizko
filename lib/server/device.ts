import { cookie, hash, randomToken, readCookie } from './core.ts';
export const deviceCookie='blizko_device';
export async function browserDevice(request:Request){
    const current=readCookie(request,deviceCookie);const valid=current&&/^[A-Za-z0-9_-]{43}$/.test(current)?current:null;
    const token=valid||randomToken();
    return {hash:await hash(token),setCookie:valid?undefined:cookie(request,deviceCookie,token,30*86400)};
}
