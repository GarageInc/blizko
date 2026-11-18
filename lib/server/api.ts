import {handleMobileAuth,revokeMobileBearer} from "./mobile-auth.ts";
import {handleAnalytics,recordAnalyticsSafely} from "./analytics.ts";
import {handlePortfolio} from "./portfolio.ts";
import {pagination,viewport,type PageOrder} from "./pagination.ts";
import {handleAccountDeletion} from "./account-deletion.ts";
import {handleFavorites} from "./favorites.ts";
import {handleEmailSubscriptions} from "./email-subscriptions.ts";
import {handleLegalApi} from "./legal-api.ts";
import {handleProfileImports} from "./profile-imports.ts";
import {legalReadiness,processingReceipt,processingGate} from "./legal.ts";
import {handlePublication} from "./publication.ts";
import { browserDevice, deviceCookie } from "./device.ts";
import { handleDrafts } from "./drafts.ts";
import { handleLocations } from "./locations.ts";
import { notificationStatement, taskEventStatements, handleNotifications } from "./notifications.ts";
import { handleTaskPhotos } from "./task-photos.ts";
import { handleChats } from "./chats.ts";
import { handleVisits } from "./visits.ts";
import { matchingServiceCategories } from "../services.ts";
import type { AdminAccount, Bid, Message, Neighborhood, Profile, Review, Task, User } from "./contracts.ts";
import { ApiError, approximateLocation, assertSameOrigin, categoryField, cookie, database, hash, isLocalDevelopment, json, numberField, readBody, readCookie, textField } from "./core.ts";
import { createSession, currentUser, isAdminSession, providers, upsertIdentity } from "./auth.ts";

const taskColumns = "t.revision,t.id,t.customer_id AS customerId,t.pro_id AS proId,t.invited_pro_id AS invitedProId,t.visit_id AS visitId,t.accepted_quote_id AS acceptedQuoteId,t.reservation_expires_at AS reservationExpiresAt,t.replacement_task_id AS replacementTaskId,t.replaces_task_id AS replacesTaskId,t.preferred_time AS preferredTime,t.title,t.description,t.category,t.lat,t.lng,t.area,t.budget,t.status,t.created_at AS createdAt";
const availabilityPredicate="p.available=1 AND p.availability_updated_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-7 days')";
const profilePublicColumns = `p.id,p.category,p.price_from AS priceFrom,p.lat,p.lng,CASE WHEN ${availabilityPredicate} THEN 1 ELSE 0 END AS available,p.availability_updated_at AS availabilityUpdatedAt,p.service_radius_km AS serviceRadiusKm,
    COALESCE((SELECT AVG(r.rating) FROM reviews r JOIN tasks reviewed ON reviewed.id=r.task_id WHERE r.pro_id=p.id AND r.hidden=0 AND reviewed.hidden=0 AND reviewed.status='completed'),0) AS rating,
    (SELECT COUNT(*) FROM reviews r JOIN tasks reviewed ON reviewed.id=r.task_id WHERE r.pro_id=p.id AND r.hidden=0 AND reviewed.hidden=0 AND reviewed.status='completed') AS reviewCount,
    (SELECT COUNT(*) FROM tasks WHERE pro_id=p.id AND status='completed' AND hidden=0) AS completedCount,
    COALESCE((SELECT promoted FROM entitlements WHERE user_id=p.id AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')),0) AS promoted`;
const profileColumns = `${profilePublicColumns},p.id AS userId,u.name,p.bio,p.area,u.avatar_url AS avatarUrl`;
const anonymousProfileColumns = `${profilePublicColumns},'' AS userId,'' AS name,'' AS bio,'' AS area,NULL AS avatarUrl`;
const adminAccountColumns = `u.id,u.name,u.role,u.avatar_url AS avatarUrl,u.created_at AS createdAt,
    COALESCE((SELECT group_concat(provider,',') FROM oauth_accounts WHERE user_id=u.id),'') AS providerList,
    (SELECT email FROM oauth_accounts WHERE user_id=u.id AND provider='google' AND email_verified=1 LIMIT 1) AS googleEmail,
    EXISTS(SELECT 1 FROM profiles WHERE id=u.id) AS hasProfile,
    COALESCE((SELECT hidden FROM profiles WHERE id=u.id),0) AS profileHidden`;
function adminAccount(row: Omit<AdminAccount, "providers"> & { providerList: string }): AdminAccount {
    const { providerList, ...account } = row;
    return { ...account, providers: providerList ? providerList.split(",") : [], hasProfile: Boolean(row.hasProfile), profileHidden: Boolean(row.profileHidden) };
}
// Both locations are already approximate. Clamp protects acos from floating-point drift.
const neighborhoodDistance = (alias: "p" | "t") => `6371*acos(min(1,max(-1,sin(radians(own.lat))*sin(radians(${alias}.lat))+cos(radians(own.lat))*cos(radians(${alias}.lat))*cos(radians(${alias}.lng-own.lng)))))`;
function requireUser(user: User | null): User { if (!user) throw new ApiError("AUTH_REQUIRED", 401); return user; }
function profileResult(profile: Profile, anonymous = false): Profile {
    return { ...profile, available: Boolean(profile.available), promoted: Boolean(profile.promoted), rating: Math.round(profile.rating * 10) / 10, anonymous,
        ...(profile.distanceKm === undefined ? {} : { distanceKm: Math.round(profile.distanceKm * 10) / 10 }),
        ...(profile.hidden === undefined ? {} : { hidden: Boolean(profile.hidden) }) };
}
function participant(task: Task, user: User | null) { return Boolean(user && (task.customerId === user.id || task.proId === user.id)); }
async function loadTask(db: D1Database, id: string, viewer: User | null): Promise<Task> {
    await db.prepare("UPDATE tasks SET status='cancelled' WHERE id=? AND status='open' AND reservation_expires_at IS NOT NULL AND reservation_expires_at<=?").bind(id,new Date().toISOString()).run();
    const task = await db.prepare(`SELECT ${taskColumns} FROM tasks t WHERE t.id=? AND t.hidden=0`).bind(id).first<Task>();
    if (!task || (task.invitedProId && (!viewer || (task.customerId !== viewer.id && task.invitedProId !== viewer.id)))) throw new ApiError("NOT_FOUND", 404);
    return task;
}
function price(value: unknown): number | null { return value === undefined || value === null ? null : numberField(value, 0, 10_000_000); }
async function bidUsage(db: D1Database, userId: string) {
    const now = new Date().toISOString();
    const row = await db.prepare(`SELECT (SELECT COUNT(*) FROM bids WHERE pro_id=? AND created_day=?) AS bidsToday,
        COALESCE((SELECT daily_bid_limit FROM entitlements WHERE user_id=? AND expires_at>?),10) AS dailyBidLimit`).bind(userId, now.slice(0, 10), userId, now).first<{ bidsToday: number; dailyBidLimit: number }>();
    return row!;
}
async function dispatch(request: Request, env: Cloudflare.Env, development: boolean, requestId: string) {
    const url = new URL(request.url); const path = url.pathname.replace(/^\/api\/?/, "").replace(/\/$/, ""); const method = request.method;
    if (!["GET", "POST", "PATCH", "DELETE"].includes(method)) throw new ApiError("METHOD_NOT_ALLOWED", 405);
    if (method !== "GET") assertSameOrigin(request);
    if(path.startsWith('analytics/')&&!path.startsWith('analytics/admin/'))return (await handleAnalytics(request,env,null,path))!;
    if (path === "auth/providers" && method === "GET") return json({ providers: providers(env, request, development), demoAvailable: isLocalDevelopment(request, development), chatgptAvailable: env.RUNTIME_KIND!=="node"&&((legalReadiness(env).ready&&env.SITES_AUTH_ENABLED === "true") || isLocalDevelopment(request, development)) });
    if(path === "locations") return handleLocations(request);
    if(path==='legal/config')return (await handleLegalApi(request,env,null,path))!;
    const local=isLocalDevelopment(request,development);
    const withdrawalBody=path==='profile/publication'&&method==='PATCH'?await readBody(request.clone() as Request).catch(()=>null):null;
    const withdrawal=withdrawalBody?.published===false&&Object.keys(withdrawalBody).length===1;
    if(method!=='GET'&&method!=='DELETE'&&!local&&!legalReadiness(env).ready&&!withdrawal&&path!=='auth/logout'&&path!=='mobile/auth/logout'&&path!=='mobile/auth/refresh'&&path!=='email/unsubscribe'&&path!=='account/deletion'&&!path.startsWith('legal/admin/deletions'))throw new ApiError('LEGAL_SETUP_REQUIRED',503);
    const db = database(env);
    const mobileResponse=await handleMobileAuth(request,env,development,providers(env,request,development),path);if(mobileResponse)return mobileResponse;
    if (path === "auth/demo" && method === "POST") {
        if (!isLocalDevelopment(request, development)) throw new ApiError("NOT_FOUND", 404);
        const input = await readBody(request); const role = input.role;
        if (role !== "customer" && role !== "pro") throw new ApiError("INVALID_INPUT");
        const user = await upsertIdentity(db, "local-demo", role, role === "customer" ? "Test customer" : "Test professional", null);
        await db.prepare("UPDATE users SET role=? WHERE id=?").bind(role, user.id).run();
        return json({ user: { ...user, role } }, 200, { "Set-Cookie": await createSession(request, db, user.id) });
    }
    if (path === "auth/logout" && method === "POST") {
        await readBody(request);
        const actor=await currentUser(request,env,development),token=readCookie(request,"blizko_session"),device=await browserDevice(request);
        await revokeMobileBearer(request,env);
        const writes:D1PreparedStatement[]=[];
        if(token)writes.push(db.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await hash(token)));
        if(actor){
            writes.push(device.setCookie?db.prepare("DELETE FROM push_subscriptions WHERE user_id=?").bind(actor.id):db.prepare("DELETE FROM push_subscriptions WHERE user_id=? AND (device_hash=? OR device_hash IS NULL)").bind(actor.id,device.hash));
            if(!device.setCookie)writes.push(db.prepare("DELETE FROM user_drafts WHERE user_id=? AND device_hash=?").bind(actor.id,device.hash));
        }
        if(writes.length)await db.batch(writes);
        const response=json({ok:true});response.headers.append('Set-Cookie',cookie(request,'blizko_session','',0));response.headers.append('Set-Cookie',cookie(request,deviceCookie,'',0));return response;
    }
    const user = await currentUser(request, env, development);
    const analyticsResponse=await handleAnalytics(request,env,user,path);if(analyticsResponse)return analyticsResponse;
    const reorder=path.match(/^tasks\/([\w-]{1,128})\/reorder$/);
    if(reorder&&method==='GET'){
        const actor=requireUser(user);
        const task=await loadTask(db,reorder[1],actor);
        if(task.customerId!==actor.id)throw new ApiError('FORBIDDEN',403);
        if(!['completed','cancelled'].includes(task.status)||!task.proId)throw new ApiError('INVALID_STATE',409);
        if(!await db.prepare("SELECT p.id FROM profiles p JOIN users u ON u.id=p.id WHERE p.id=? AND p.hidden=0 AND u.account_state='active'").bind(task.proId).first())throw new ApiError('INVITATION_UNAVAILABLE',409);
        return json({draft:{title:task.title,description:task.description,category:task.category,area:task.area,lat:task.lat,lng:task.lng,invitedProId:task.proId},previousBudget:task.budget});
    }
    const deletionResponse=await handleAccountDeletion(request,env,user,path);if(deletionResponse)return deletionResponse;
    const favoriteResponse=await handleFavorites(request,env,user,path);if(favoriteResponse)return favoriteResponse;
    const emailResponse=await handleEmailSubscriptions(request,env,user,path);if(emailResponse)return emailResponse;
    const legalResponse=await handleLegalApi(request,env,user,path);if(legalResponse)return legalResponse;
    const importResponse=await handleProfileImports(request,env,user,path);if(importResponse)return importResponse;
    const publicationResponse=await handlePublication(request,env,user,path);if(publicationResponse)return publicationResponse;
    const notificationResponse = await handleNotifications(request,env,user,path); if(notificationResponse) return notificationResponse;
    const portfolioResponse=await handlePortfolio(request,env,user,path);if(portfolioResponse)return portfolioResponse;
    const photoResponse = await handleTaskPhotos(request,env,user,path); if(photoResponse) return photoResponse;
    const draftResponse=await handleDrafts(request,env,user,path);if(draftResponse)return draftResponse;
    const chatResponse = await handleChats(request, env, user, path); if (chatResponse) return chatResponse;
    const visitResponse = await handleVisits(request, env, user, path); if (visitResponse) return visitResponse;
    if (path === "me" && method === "GET") {const device=user?await browserDevice(request):null;return json({user,...(user?await bidUsage(db,user.id):{bidsToday:0,dailyBidLimit:10}),isAdmin:await isAdminSession(request,env,user),resetsAt:`${new Date(Date.now()+86400_000).toISOString().slice(0,10)}T00:00:00.000Z`},200,device?.setCookie?{'Set-Cookie':device.setCookie}:{});}
    if (path === "profiles" && method === "GET") {
        const where = ["p.hidden=0", "u.account_state='active'"]; const bindings: (string | number)[] = [];
        if(url.searchParams.get("favorites")==="true"){const actor=requireUser(user);where.push("EXISTS(SELECT 1 FROM favorites f WHERE f.user_id=? AND f.pro_id=p.id)");bindings.push(actor.id);}
        if (url.searchParams.get("profileId")) { where.push("p.id=?"); bindings.push(textField(url.searchParams.get("profileId"), 100)); }
        if (url.searchParams.get("category")) { where.push("p.category=?"); bindings.push(categoryField(url.searchParams.get("category"))); }
        if (url.searchParams.get("q")) {
            const query = textField(url.searchParams.get("q"), 100);
            const matches = matchingServiceCategories(query);
            const categoryCondition = matches.length ? `p.category IN (${matches.map(() => "?").join(",")})` : "0=1";
            if (user) {
                const like = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
                where.push(`(u.name LIKE ? ESCAPE '\\' OR p.bio LIKE ? ESCAPE '\\' OR p.area LIKE ? ESCAPE '\\' OR ${categoryCondition})`);
                bindings.push(like, like, like, ...matches);
            } else {
                // Guest search never reads personal text, so a name/contact query cannot reveal its presence.
                where.push(categoryCondition); bindings.push(...matches);
            }
        }
        if (url.searchParams.get("available") === "true") where.push(availabilityPredicate);
        const outerWhere: string[] = []; const outerBindings: number[] = [];
        if (url.searchParams.get("verified") === "true") outerWhere.push("completedCount>0");
        let distanceProjection = ""; const projectionBindings: number[] = [];
        const hasLat = url.searchParams.has("lat"), hasLng = url.searchParams.has("lng");
        if (hasLat !== hasLng) throw new ApiError("INVALID_INPUT");
        if (hasLat && hasLng) {
            const location = approximateLocation(Number(textField(url.searchParams.get("lat"), 30)), Number(textField(url.searchParams.get("lng"), 30)));
            const radiusKm = url.searchParams.has("radiusKm") ? numberField(Number(textField(url.searchParams.get("radiusKm"), 20)), 1, 100) : 30;
            const angularRadius = radiusKm / 6371; const degrees = 180 / Math.PI;
            const minLat = Math.max(-90, location.lat - angularRadius * degrees), maxLat = Math.min(90, location.lat + angularRadius * degrees);
            where.push("p.lat BETWEEN ? AND ?"); bindings.push(minLat, maxLat);
            if (minLat > -90 && maxLat < 90) {
                const longitudeDelta = Math.asin(Math.min(1, Math.sin(angularRadius) / Math.cos(location.lat / degrees))) * degrees;
                const west = location.lng - longitudeDelta, east = location.lng + longitudeDelta;
                if (west < -180) { where.push("(p.lng>=? OR p.lng<=?)"); bindings.push(west + 360, east); }
                else if (east > 180) { where.push("(p.lng>=? OR p.lng<=?)"); bindings.push(west, east - 360); }
                else { where.push("p.lng BETWEEN ? AND ?"); bindings.push(west, east); }
            }
            distanceProjection = ",6371*acos(min(1,max(-1,sin(radians(?))*sin(radians(p.lat))+cos(radians(?))*cos(radians(p.lat))*cos(radians(p.lng-?))))) AS distanceKm";
            projectionBindings.push(location.lat, location.lat, location.lng);
            outerWhere.push("distanceKm<=?"); outerBindings.push(radiusKm);
        }
        const order:PageOrder=[{column:"rating",key:"rating",direction:"DESC",type:"number"},{column:"reviewCount",key:"reviewCount",direction:"DESC",type:"number"}];
        if(hasLat){const distance:PageOrder[number]={column:"distanceKm",key:"distanceKm",direction:"ASC",type:"number"};if(url.searchParams.get("sort")==="distance")order.unshift(distance);else order.push(distance);}
        order.push({column:"id",key:"id",direction:"ASC",type:"string"});
        const page=await pagination(url,user?.id??null,order,200),bounds=viewport(url,"p");
        if(bounds.predicate){where.push(bounds.predicate);bindings.push(...bounds.bindings);}
        if(page.predicate)outerWhere.push(page.predicate);
        const result = await db.prepare(`SELECT * FROM (SELECT ${user ? profileColumns : anonymousProfileColumns}${distanceProjection} FROM profiles p JOIN users u ON u.id=p.id WHERE ${where.join(" AND ")})${outerWhere.length ? ` WHERE ${outerWhere.join(" AND ")}` : ""} ORDER BY ${page.orderBy} LIMIT ?`).bind(...projectionBindings, ...bindings, ...outerBindings,...page.bindings,page.limit+1).all<Profile>();
        const {items,...metadata}=page.finish(result.results);return json({ profiles: items.map(profile => profileResult(profile, !user)),...metadata });
    }
    const profileMatch = path.match(/^profiles\/([^/]+)$/);
    if (profileMatch && method === "GET") {
        const actor = requireUser(user);
        const id = profileMatch[1];
        const profile = await db.prepare(`SELECT ${profileColumns} FROM profiles p JOIN users u ON u.id=p.id WHERE p.id=? AND p.hidden=0 AND u.account_state='active'`).bind(id).first<Profile>();
        if (!profile) throw new ApiError("NOT_FOUND", 404);
        const reviewPage=await pagination(url,actor.id,[{column:"r.created_at",key:"createdAt",direction:"DESC",type:"string"},{column:"r.id",key:"id",direction:"DESC",type:"string"}],100,"reviews","reviewsCursor","reviewsLimit");
        const workPage=await pagination(url,actor.id,[{column:"t.completed_at",key:"completedAt",direction:"DESC",type:"string"},{column:"t.id",key:"id",direction:"DESC",type:"string"}],100,"works","worksCursor","worksLimit");
        const reviews = await db.prepare(`SELECT r.id,u.name AS authorName,r.rating,r.comment,r.created_at AS createdAt,t.category AS taskTitle FROM reviews r JOIN users u ON u.id=r.author_id JOIN tasks t ON t.id=r.task_id WHERE r.pro_id=? AND r.hidden=0 AND t.hidden=0 AND t.status='completed' AND (t.invited_pro_id IS NULL OR t.customer_id=? OR t.invited_pro_id=?) ${reviewPage.predicate?'AND '+reviewPage.predicate:''} ORDER BY ${reviewPage.orderBy} LIMIT ?`).bind(id,actor.id,actor.id,...reviewPage.bindings,reviewPage.limit+1).all<Review>();
        const works = await db.prepare(`SELECT t.id,c.lat,c.lng,t.category AS taskTitle,t.category,t.completed_at AS completedAt FROM tasks t JOIN checkins c ON c.task_id=t.id WHERE t.pro_id=? AND t.status='completed' AND t.hidden=0 AND t.share_location=1 AND (t.invited_pro_id IS NULL OR t.customer_id=? OR t.invited_pro_id=?) ${workPage.predicate?'AND '+workPage.predicate:''} ORDER BY ${workPage.orderBy} LIMIT ?`).bind(id,actor.id,actor.id,...workPage.bindings,workPage.limit+1).all();
        const {items:reviewItems,...reviewsPage}=reviewPage.finish(reviews.results),{items:workItems,...worksPage}=workPage.finish(works.results);
        return json({profile:profileResult(profile),reviews:reviewItems,works:workItems.map(work=>({...work,hasCheckin:true,customerConfirmed:true})),reviewsPage,worksPage});
    }
    if (path === "profile" && method === "GET") {
        const actor = requireUser(user);
        const profile = await db.prepare(`SELECT ${profileColumns},p.hidden FROM profiles p JOIN users u ON u.id=p.id WHERE p.id=?`).bind(actor.id).first<Profile>();
        return json({ profile: profile ? profileResult(profile) : null });
    }
    if (path === "profile/neighborhood" && method === "GET") {
        const actor = requireUser(user);
        const neighborhood = await db.prepare(`SELECT own.category,own.service_radius_km AS radiusKm,
            (SELECT COUNT(*) FROM profiles p WHERE p.id<>own.id AND p.hidden=0 AND p.category=own.category AND ${neighborhoodDistance("p")}<=own.service_radius_km) AS nearbyPros,
            (SELECT COUNT(*) FROM tasks t WHERE t.hidden=0 AND t.status='open' AND (t.reservation_expires_at IS NULL OR t.reservation_expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) AND t.category=own.category AND t.customer_id<>own.id AND (t.invited_pro_id IS NULL OR t.invited_pro_id=own.id) AND ${neighborhoodDistance("t")}<=own.service_radius_km) AS openTasks
            FROM profiles own WHERE own.id=?`).bind(actor.id).first<Neighborhood>();
        return json({ neighborhood });
    }
    if (path === "profile" && method === "PATCH") {
        const actor = requireUser(user); const input = await readBody(request);
        const name = textField(input.name, 100); const category = categoryField(input.category); const bio = textField(input.bio, 2000, 10);
        const priceFrom = numberField(input.priceFrom, 0, 10_000_000); const { lat, lng } = approximateLocation(input.lat, input.lng); const area = textField(input.area, 120);
        if (typeof input.available !== "boolean") throw new ApiError("INVALID_INPUT");
        const serviceRadiusKm=input.serviceRadiusKm===undefined?null:numberField(input.serviceRadiusKm,1,100);
        if(serviceRadiusKm!==null&&!Number.isInteger(serviceRadiusKm))throw new ApiError("INVALID_INPUT");
        const receipt=await processingReceipt(db,env,actor.id,input);
        const results=await db.batch([receipt.statement,
            db.prepare(`INSERT INTO profiles(id,category,bio,price_from,lat,lng,area,available,availability_updated_at,service_radius_km) SELECT ?,?,?,?,?,?,?,?,?,COALESCE(?,30) WHERE ${processingGate} ON CONFLICT(id) DO UPDATE SET category=excluded.category,bio=excluded.bio,price_from=excluded.price_from,lat=excluded.lat,lng=excluded.lng,area=excluded.area,available=excluded.available,availability_updated_at=excluded.availability_updated_at,service_radius_km=COALESCE(?,profiles.service_radius_km)`).bind(actor.id, category, bio, priceFrom, lat, lng, area, input.available ? 1 : 0,new Date().toISOString(),serviceRadiusKm,actor.id,receipt.version,receipt.now,serviceRadiusKm),
            db.prepare("UPDATE users SET name=?,role='pro' WHERE id=? AND changes()>0").bind(name,actor.id),
        ]);
        if(!results[1].meta.changes)throw new ApiError("CONSENT_REQUIRED");
        return json({ id: actor.id, user: { ...actor, name, role: "pro" } });
    }
    if (path === "tasks" && method === "GET") {
        const where = ["t.hidden=0"]; const values: (string | number)[] = [];
        if (user) { where.push("(t.invited_pro_id IS NULL OR t.customer_id=? OR t.invited_pro_id=?)"); values.push(user.id, user.id); }
        else where.push("t.invited_pro_id IS NULL");
        if (url.searchParams.get("mine") === "true") { const actor = requireUser(user); where.push("(t.customer_id=? OR t.pro_id=? OR t.invited_pro_id=? OR EXISTS(SELECT 1 FROM bids WHERE task_id=t.id AND pro_id=?))"); values.push(actor.id, actor.id, actor.id, actor.id); }
        else where.push("t.status='open' AND (t.reservation_expires_at IS NULL OR t.reservation_expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))");
        if (url.searchParams.get("category")) { where.push("t.category=?"); values.push(categoryField(url.searchParams.get("category"))); }
        const taskStatus=url.searchParams.get('status');
        if(taskStatus!==null){
            if(!['active','past','all'].includes(taskStatus))throw new ApiError('INVALID_INPUT');
            if(url.searchParams.get('mine')==='true'&&taskStatus!=='all')where.push(taskStatus==='active'?"t.status NOT IN ('completed','cancelled')":"t.status IN ('completed','cancelled')");
        }
        if (url.searchParams.get("nearby") === "true") {
            const actor = requireUser(user);
            where.push(`EXISTS(SELECT 1 FROM profiles own WHERE own.id=? AND ${neighborhoodDistance("t")}<=own.service_radius_km)`);
            values.push(actor.id);
            if (url.searchParams.get("mine") !== "true") {
                where.push("t.customer_id<>?"); values.push(actor.id);
            }
        }
        const page=await pagination(url,user?.id??null,[{column:"t.created_at",key:"createdAt",direction:"DESC",type:"string"},{column:"t.id",key:"id",direction:"DESC",type:"string"}],100),bounds=viewport(url,"t");
        if(bounds.predicate){where.push(bounds.predicate);values.push(...bounds.bindings);}
        if(page.predicate){where.push(page.predicate);values.push(...page.bindings);}
        const result = await db.prepare(`SELECT ${taskColumns} FROM tasks t WHERE ${where.join(" AND ")} ORDER BY ${page.orderBy} LIMIT ?`).bind(...values,page.limit+1).all<Task>();
        const {items,...metadata}=page.finish(result.results);return json({tasks:items,...metadata});
    }
    if (path === "tasks" && method === "POST") {
        const actor = requireUser(user); const input = await readBody(request); const id = crypto.randomUUID(); const now = new Date().toISOString();
        const title = textField(input.title, 140, 5); const description = textField(input.description, 4000, 10); const category = categoryField(input.category);
        const { lat, lng } = approximateLocation(input.lat, input.lng); const area = textField(input.area, 120); const budget = price(input.budget);
        const clientId = textField(input.clientId,100,8);
        const preferredTime = input.preferredTime == null ? null : textField(input.preferredTime,120,0);
        const requestHash = await hash(JSON.stringify([title,description,category,lat,lng,area,budget,input.invitedProId??null,input.visitId??null,preferredTime]));
        const retry = await db.prepare("SELECT id,request_hash AS requestHash FROM tasks WHERE customer_id=? AND client_id=?").bind(actor.id,clientId).first<{id:string;requestHash:string}>();
        if(retry){if(retry.requestHash!==requestHash)throw new ApiError("IDEMPOTENCY_CONFLICT",409);return json({task:await loadTask(db,retry.id,user)});}
        const invitedProId = input.invitedProId === undefined || input.invitedProId === null ? null : textField(input.invitedProId, 100);
        if (invitedProId === actor.id) throw new ApiError("INVALID_INVITATION");
        if (invitedProId && !await db.prepare("SELECT id FROM profiles WHERE id=? AND hidden=0").bind(invitedProId).first()) throw new ApiError("INVITATION_UNAVAILABLE", 409);
        const visitId = input.visitId == null ? null : textField(input.visitId,100);
        const receipt=await processingReceipt(db,env,actor.id,input);
        const inserted = db.prepare(`INSERT INTO tasks(id,customer_id,invited_pro_id,visit_id,title,description,category,lat,lng,area,budget,status,created_at,client_id,request_hash,preferred_time,reservation_expires_at)
            SELECT ?,?,?,?,?,?,?,?,?,?,?,'open',?,?,?,?,CASE WHEN ? IS NOT NULL THEN min(?,(SELECT starts_at FROM neighborhood_visits WHERE id=?)) ELSE NULL END WHERE (SELECT COUNT(*) FROM tasks WHERE customer_id=? AND created_at>=?)<20
            AND (? IS NULL OR EXISTS(SELECT 1 FROM profiles WHERE id=? AND hidden=0 AND id<>?))
            AND (? IS NULL OR EXISTS(SELECT 1 FROM neighborhood_visits v JOIN profiles p ON p.id=v.pro_id WHERE v.id=? AND v.status='open' AND v.starts_at>? AND v.pro_id=? AND v.category=? AND p.hidden=0
                AND 6371*acos(min(1,max(-1,sin(radians(v.lat))*sin(radians(?))+cos(radians(v.lat))*cos(radians(?))*cos(radians(v.lng-?)))))<=30
                AND (SELECT COUNT(*) FROM tasks x WHERE x.visit_id=v.id AND x.status<>'cancelled' AND (x.status<>'open' OR (x.hidden=0 AND COALESCE(x.reservation_expires_at,v.starts_at)>?)))<v.capacity
                AND NOT EXISTS(SELECT 1 FROM tasks x WHERE x.visit_id=v.id AND x.customer_id=? AND x.status<>'cancelled' AND (x.status<>'open' OR (x.hidden=0 AND COALESCE(x.reservation_expires_at,v.starts_at)>?))))) AND ${processingGate} ON CONFLICT(customer_id,client_id) DO NOTHING`)
            .bind(id,actor.id,invitedProId,visitId,title,description,category,lat,lng,area,budget,now,clientId,requestHash,preferredTime,visitId,new Date(Date.now()+86400_000).toISOString(),visitId,actor.id,`${now.slice(0,10)}T00:00:00.000Z`,invitedProId,invitedProId,actor.id,visitId,visitId,now,invitedProId,category,lat,lat,lng,now,actor.id,now,actor.id,receipt.version,receipt.now);
        const writes=[receipt.statement,inserted];if(invitedProId)writes.push(notificationStatement(db,invitedProId,id,"invitation",id,{sql:"EXISTS(SELECT 1 FROM tasks WHERE id=?)",bindings:[id]}));
        const [,result]=await db.batch(writes);
        if (!result.meta.changes) {
            const concurrent=await db.prepare("SELECT id,request_hash AS requestHash FROM tasks WHERE customer_id=? AND client_id=?").bind(actor.id,clientId).first<{id:string;requestHash:string}>();
            if(concurrent){if(concurrent.requestHash!==requestHash)throw new ApiError("IDEMPOTENCY_CONFLICT",409);return json({task:await loadTask(db,concurrent.id,user)});}
            if (visitId) throw new ApiError("VISIT_UNAVAILABLE",409);
            if (invitedProId && !await db.prepare("SELECT id FROM profiles WHERE id=? AND hidden=0").bind(invitedProId).first()) throw new ApiError("INVITATION_UNAVAILABLE", 409);
            throw new ApiError("TASK_LIMIT_REACHED", 429);
        }
        return json({ task: await loadTask(db, id, user) }, 201);
    }
    const taskMatch = path.match(/^tasks\/([^/]+)(?:\/([^/]+))?$/);
    if (taskMatch) {
        const id = taskMatch[1]; const action = taskMatch[2]; const task = await loadTask(db, id, user);
        if(!action&&method==='PATCH'){
            const actor=requireUser(user);if(task.customerId!==actor.id)throw new ApiError('FORBIDDEN',403);
            const input=await readBody(request),revision=numberField(input.expectedRevision,0,1e9);if(!Number.isInteger(revision))throw new ApiError('INVALID_INPUT');
            const title=textField(input.title,140,5),description=textField(input.description,4000,10),budget=price(input.budget),preferred=input.preferredTime==null?null:textField(input.preferredTime,120,0);
            const edited=await db.prepare("UPDATE tasks SET title=?,description=?,budget=?,preferred_time=?,revision=revision+1 WHERE id=? AND customer_id=? AND status='open' AND hidden=0 AND revision=? AND NOT EXISTS(SELECT 1 FROM bids WHERE task_id=tasks.id) AND EXISTS(SELECT 1 FROM users WHERE id=? AND account_state='active')").bind(title,description,budget,preferred,id,actor.id,revision,actor.id).run();
            if(!edited.meta.changes)throw new ApiError('EDIT_CONFLICT',409);return json({task:await loadTask(db,id,user)});
        }
        if(action==='bid'&&(method==='PATCH'||method==='DELETE')){
            const actor=requireUser(user),input=await readBody(request);const revision=numberField(input.expectedRevision,0,1e9);if(!Number.isInteger(revision))throw new ApiError('INVALID_INPUT');
            const bid=await db.prepare('SELECT withdrawn_at AS withdrawnAt FROM bids WHERE task_id=? AND pro_id=?').bind(id,actor.id).first<{withdrawnAt:string|null}>();if(!bid)throw new ApiError('NOT_FOUND',404);
            if(method==='DELETE'&&bid.withdrawnAt)return json({ok:true});
            const update=db.prepare(`UPDATE bids SET ${method==='DELETE'?'withdrawn_at=?':'price=?,message=?'},revision=revision+1 WHERE task_id=? AND pro_id=? AND withdrawn_at IS NULL AND revision=? AND EXISTS(SELECT 1 FROM tasks WHERE id=? AND status='open' AND hidden=0 AND pro_id IS NULL) AND EXISTS(SELECT 1 FROM users WHERE id=? AND account_state='active')`).bind(...(method==='DELETE'?[new Date().toISOString()]:[price(input.price),textField(input.message,2000,5)]),id,actor.id,revision,id,actor.id);
            const eventId=crypto.randomUUID(),kind=method==='DELETE'?'bid_withdrawn':'bid_updated';
            const [changed]=await db.batch([update,db.prepare("INSERT INTO messages(id,task_id,thread_pro_id,sender_id,body,created_at,kind) SELECT ?,?,?,?,?,?,? WHERE changes()>0").bind(eventId,id,actor.id,actor.id,kind,new Date().toISOString(),kind),notificationStatement(db,task.customerId,id,kind,eventId,{sql:'EXISTS(SELECT 1 FROM messages WHERE id=?)',bindings:[eventId]})]);
            if(!changed.meta.changes)throw new ApiError('EDIT_CONFLICT',409);return json({ok:true});
        }
        if (!action && method === "GET") {
            let bids: Bid[] = []; let messages: Message[] = [];
            if (user) {
                const query = `SELECT b.id,b.revision,b.withdrawn_at AS withdrawnAt,b.pro_id AS proId,u.name AS proName,b.price,b.message,b.created_at AS createdAt FROM bids b JOIN users u ON u.id=b.pro_id WHERE b.task_id=?${task.customerId === user.id ? "" : " AND b.pro_id=?"} ORDER BY b.created_at`;
                bids = (await db.prepare(query).bind(...(task.customerId === user.id ? [id] : [id, user.id])).all<Bid>()).results;
            }
            if (task.proId && participant(task, user)) messages = (await db.prepare("SELECT * FROM (SELECT m.id,m.sender_id AS senderId,u.name AS senderName,m.body,m.created_at AS createdAt FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.task_id=? AND COALESCE(m.thread_pro_id,?)=? AND COALESCE(m.kind,'text')='text' ORDER BY m.created_at DESC,m.id DESC LIMIT 300) ORDER BY createdAt,id").bind(id,task.proId,task.proId).all<Message>()).results;
            const review = user ? await db.prepare("SELECT r.id,u.name AS authorName,r.rating,r.comment,r.created_at AS createdAt,t.category AS taskTitle FROM reviews r JOIN users u ON u.id=r.author_id JOIN tasks t ON t.id=r.task_id WHERE r.task_id=? AND r.hidden=0").bind(id).first<Review>() : null;
            const checkin = participant(task, user) ? await db.prepare("SELECT lat,lng,created_at AS createdAt FROM checkins WHERE task_id=?").bind(id).first() : null;
            return json({ task, bids, messages, review, checkin });
        }
        if (action === "checkin" && method === "DELETE") {
            const actor = requireUser(user);
            if (task.proId !== actor.id) throw new ApiError("FORBIDDEN", 403);
            await db.prepare("DELETE FROM checkins WHERE task_id=? AND pro_id=?").bind(id, actor.id).run();
            return json({ ok: true });
        }
        if (action === "location-consent" && method === "PATCH") {
            const actor = requireUser(user);
            if (task.customerId !== actor.id) throw new ApiError("FORBIDDEN", 403);
            const input = await readBody(request);
            if (typeof input.shareApproximateLocation !== "boolean") throw new ApiError("INVALID_INPUT");
            const result = await db.prepare("UPDATE tasks SET share_location=? WHERE id=? AND customer_id=? AND status='completed'").bind(input.shareApproximateLocation ? 1 : 0, id, actor.id).run();
            if (!result.meta.changes) throw new ApiError("INVALID_STATE", 409);
            return json({ ok: true });
        }
        if (method !== "POST") throw new ApiError("NOT_FOUND", 404);
        const actor = requireUser(user); const input = await readBody(request); const now = new Date().toISOString();
        if (action === "bids") {
            const expectedTaskRevision=numberField(input.expectedTaskRevision,0,1e9);if(!Number.isInteger(expectedTaskRevision))throw new ApiError('INVALID_INPUT');
            if(task.revision!==expectedTaskRevision)throw new ApiError('EDIT_CONFLICT',409);
            if (task.customerId === actor.id) throw new ApiError("OWN_TASK", 403);
            const pro = await db.prepare("SELECT id FROM profiles WHERE id=? AND hidden=0").bind(actor.id).first();
            if (!pro) throw new ApiError("PROFILE_REQUIRED", 403);
            const message = textField(input.message, 2000, 5); const amount = price(input.price); const bidId = crypto.randomUUID();
            // One statement owns the quota decision and write. No read-then-increment race.
            const bidInsert = db.prepare(`INSERT INTO bids(id,task_id,pro_id,price,message,created_at,created_day)
                SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM tasks WHERE id=? AND revision=? AND status='open' AND hidden=0 AND customer_id<>? AND (invited_pro_id IS NULL OR invited_pro_id=?))
                AND EXISTS(SELECT 1 FROM profiles WHERE id=? AND hidden=0)
                AND (SELECT COUNT(*) FROM bids WHERE pro_id=? AND created_day=?) < COALESCE((SELECT daily_bid_limit FROM entitlements WHERE user_id=? AND expires_at>?),10)
                ON CONFLICT(task_id,pro_id) DO NOTHING`).bind(bidId, id, actor.id, amount, message, now, now.slice(0, 10), id, expectedTaskRevision,actor.id, actor.id, actor.id, actor.id, now.slice(0, 10), actor.id, now);
            const [result]=await db.batch([bidInsert,notificationStatement(db,task.customerId,id,"bid",bidId,{sql:"EXISTS(SELECT 1 FROM bids WHERE id=?)",bindings:[bidId]})]);
            const existing = await db.prepare("SELECT id,withdrawn_at AS withdrawnAt FROM bids WHERE task_id=? AND pro_id=?").bind(id, actor.id).first<{ id: string;withdrawnAt:string|null }>();
            if(existing?.withdrawnAt)throw new ApiError("BID_WITHDRAWN",409);
            if (existing) return json({ id: existing.id, ...(await bidUsage(db, actor.id)) }, result.meta.changes ? 201 : 200);
            if((await loadTask(db,id,user)).revision!==expectedTaskRevision)throw new ApiError("EDIT_CONFLICT",409);
            if ((await loadTask(db, id, user)).status !== "open") throw new ApiError("INVALID_STATE", 409);
            if (!await db.prepare("SELECT id FROM profiles WHERE id=? AND hidden=0").bind(actor.id).first()) throw new ApiError("PROFILE_REQUIRED", 403);
            throw new ApiError("BID_LIMIT_REACHED", 429);
        }
        if (action === "select") {
            if (task.customerId !== actor.id) throw new ApiError("FORBIDDEN", 403);
            const bidId = textField(input.bidId, 100);
            const expectedBidRevision=numberField(input.expectedBidRevision,0,1e9);if(!Number.isInteger(expectedBidRevision))throw new ApiError("INVALID_INPUT");
            const update = db.prepare("UPDATE tasks SET pro_id=(SELECT pro_id FROM bids WHERE id=? AND task_id=?),status='assigned' WHERE id=? AND customer_id=? AND status='open' AND hidden=0 AND NOT EXISTS(SELECT 1 FROM task_photos photo WHERE photo.task_id=tasks.id AND photo.deletion_state='pending') AND (reservation_expires_at IS NULL OR reservation_expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) AND EXISTS(SELECT 1 FROM bids b JOIN profiles p ON p.id=b.pro_id WHERE b.id=? AND b.task_id=? AND b.revision=? AND b.withdrawn_at IS NULL AND p.hidden=0 AND (tasks.invited_pro_id IS NULL OR tasks.invited_pro_id=b.pro_id))").bind(bidId, id, id, actor.id, bidId, id,expectedBidRevision);
            const [result]=await db.batch([update,...taskEventStatements(db,id,actor.id,"task_assigned",now)]);
            if (!result.meta.changes) throw new ApiError("INVALID_STATE", 409);
            return json({ task: await loadTask(db, id, user) });
        }
        if (action === "replace") {
            if(task.customerId!==actor.id)throw new ApiError("FORBIDDEN",403);
            const clientId=textField(input.clientId,100,8), reason=textField(input.reason,2000,5);
            const requestHash=await hash(JSON.stringify(["replace",id,reason]));
            const existing=await db.prepare("SELECT id,request_hash AS requestHash FROM tasks WHERE customer_id=? AND client_id=?").bind(actor.id,clientId).first<{id:string;requestHash:string}>();
            if(existing){if(existing.requestHash!==requestHash)throw new ApiError("IDEMPOTENCY_CONFLICT",409);return json({task:await loadTask(db,existing.id,user)});}
            const replacementId=crypto.randomUUID();
            const writes=[db.prepare(`INSERT INTO tasks(id,customer_id,title,description,category,lat,lng,area,budget,status,created_at,client_id,request_hash,replaces_task_id,preferred_time)
                SELECT ?,customer_id,title,description,category,lat,lng,area,budget,'open',?,?,?,?,preferred_time FROM tasks
                WHERE id=? AND customer_id=? AND hidden=0 AND replacement_task_id IS NULL AND status IN ('open','assigned','completion_requested','cancelled')
                AND (SELECT COUNT(*) FROM tasks WHERE customer_id=? AND created_at>=?)<20
                ON CONFLICT DO NOTHING`).bind(replacementId,now,clientId,requestHash,id,id,actor.id,actor.id,`${now.slice(0,10)}T00:00:00.000Z`),
                db.prepare("UPDATE tasks SET status='cancelled',replacement_task_id=?,replacement_reason=? WHERE id=? AND EXISTS(SELECT 1 FROM tasks WHERE id=? AND replaces_task_id=?)").bind(replacementId,reason,id,replacementId,id)];
            const peers=(await db.prepare("SELECT pro_id AS id FROM bids WHERE task_id=? UNION SELECT invited_pro_id FROM tasks WHERE id=? AND invited_pro_id IS NOT NULL").bind(id,id).all<{id:string}>()).results;
            for(const peer of peers){const eventId=crypto.randomUUID();writes.push(db.prepare("INSERT INTO messages(id,task_id,thread_pro_id,sender_id,body,created_at,kind) SELECT ?,?,?,?,?,?,'task_replaced' WHERE EXISTS(SELECT 1 FROM tasks WHERE id=? AND replaces_task_id=?)").bind(eventId,id,peer.id,actor.id,"task_replaced",now,replacementId,id),notificationStatement(db,peer.id,id,"task_replaced",eventId,{sql:"EXISTS(SELECT 1 FROM messages WHERE id=?)",bindings:[eventId]}));}
            const [result]=await db.batch(writes);
            if(!result.meta.changes){const retry=await db.prepare("SELECT id,request_hash AS requestHash FROM tasks WHERE customer_id=? AND client_id=?").bind(actor.id,clientId).first<{id:string;requestHash:string}>();if(retry){if(retry.requestHash!==requestHash)throw new ApiError("IDEMPOTENCY_CONFLICT",409);return json({task:await loadTask(db,retry.id,user)});}throw new ApiError(task.replacementTaskId?"ALREADY_REPLACED":"INVALID_STATE",409);}
            return json({task:await loadTask(db,replacementId,user)},201);
        }
        if(action === "cancel" || action === "decline"){
            if(action==="decline" ? task.invitedProId!==actor.id : task.customerId!==actor.id)throw new ApiError("FORBIDDEN",403);
            if(task.status==="cancelled")return json({task});
            const allowed=action==="decline"?"'open'":"'open','assigned','completion_requested'";
            const writes=[db.prepare(`UPDATE tasks SET status='cancelled' WHERE id=? AND hidden=0 AND status IN (${allowed}) AND ${action==="decline"?"invited_pro_id":"customer_id"}=?`).bind(id,actor.id)];
            const peers=action==="decline"?[{id:task.customerId,proId:actor.id}]:(await db.prepare("SELECT pro_id AS id,pro_id AS proId FROM bids WHERE task_id=? UNION SELECT invited_pro_id,invited_pro_id FROM tasks WHERE id=? AND invited_pro_id IS NOT NULL").bind(id,id).all<{id:string;proId:string}>()).results;
            let firstEvent:string|null=null;
            for(const peer of peers){const eventId=crypto.randomUUID();writes.push(db.prepare(`INSERT INTO messages(id,task_id,thread_pro_id,sender_id,body,created_at,kind) SELECT ?,?,?,?,?,?,'task_cancelled' WHERE ${firstEvent?"EXISTS(SELECT 1 FROM messages WHERE id=?)":"changes()>0"}`).bind(eventId,id,peer.proId,actor.id,"task_cancelled",now,...(firstEvent?[firstEvent]:[])),notificationStatement(db,peer.id,id,"task_cancelled",eventId,{sql:"EXISTS(SELECT 1 FROM messages WHERE id=?)",bindings:[eventId]}));firstEvent??=eventId;}
            const [result]=await db.batch(writes);if(!result.meta.changes)throw new ApiError("INVALID_STATE",409);
            return json({task:await loadTask(db,id,user)});
        }
        if (action === "complete" || action === "confirm" || action === "dispute") {
            if (!participant(task, actor)) throw new ApiError("FORBIDDEN", 403);
            let transition: D1PreparedStatement;
            if (action === "complete") {
                if (task.proId !== actor.id) throw new ApiError("FORBIDDEN", 403);
                transition = db.prepare("UPDATE tasks SET status='completion_requested' WHERE id=? AND pro_id=? AND status='assigned' AND hidden=0").bind(id, actor.id);
            } else if (action === "confirm") {
                if (task.customerId !== actor.id) throw new ApiError("FORBIDDEN", 403);
                if (input.shareApproximateLocation !== undefined && typeof input.shareApproximateLocation !== "boolean") throw new ApiError("INVALID_INPUT");
                transition = db.prepare("UPDATE tasks SET status='completed',completed_at=?,share_location=? WHERE id=? AND customer_id=? AND status='completion_requested' AND hidden=0").bind(now, input.shareApproximateLocation === true ? 1 : 0, id, actor.id);
            } else if (action === "dispute") {
                const reason = textField(input.reason, 2000, 5);
                transition = db.prepare("UPDATE tasks SET status='disputed',dispute_reason=? WHERE id=? AND (customer_id=? OR pro_id=?) AND status IN ('assigned','completion_requested') AND hidden=0").bind(reason, id, actor.id, actor.id);
            } else { throw new ApiError("INVALID_STATE",409); }
            const kind=action==="complete"?"completion_requested":action==="confirm"?"task_completed":"task_disputed";
            const [result]=await db.batch([transition,...taskEventStatements(db,id,actor.id,kind,now)]);
            if (!result.meta.changes) throw new ApiError("INVALID_STATE", 409);
            return json({ task: await loadTask(db, id, user) });
        }
        if (action === "review") {
            if (task.customerId !== actor.id) throw new ApiError("FORBIDDEN", 403);
            const rating = numberField(input.rating, 1, 5); if (!Number.isInteger(rating)) throw new ApiError("INVALID_INPUT");
            const comment = textField(input.comment, 2000, 5); const reviewId = crypto.randomUUID();
            const result = await db.prepare(`INSERT INTO reviews(id,task_id,author_id,pro_id,rating,comment,created_at)
                SELECT ?,id,customer_id,pro_id,?,?,? FROM tasks WHERE id=? AND customer_id=? AND status='completed' AND hidden=0 AND pro_id IS NOT NULL AND pro_id<>customer_id
                ON CONFLICT(task_id) DO NOTHING`).bind(reviewId, rating, comment, now, id, actor.id).run();
            if (!result.meta.changes) throw new ApiError(task.status !== "completed" ? "INVALID_STATE" : "REVIEW_EXISTS", 409);
            return json({ id: reviewId }, 201);
        }
        if (action === "messages") {
            if (!participant(task, actor) || !task.proId) throw new ApiError("FORBIDDEN", 403);
            const delegated=new Request(request.url,{method:"POST",headers:request.headers,body:JSON.stringify({...input,clientId:textField(input.clientId,100)})});
            return (await handleChats(delegated,env,user,`chats/${id}/${task.proId}/messages`))!;
        }
        if (action === "checkin") {
            if (task.proId !== actor.id) throw new ApiError("FORBIDDEN", 403);
            if (input.consent !== true) throw new ApiError("CONSENT_REQUIRED");
            const { lat, lng } = approximateLocation(input.lat, input.lng);
            const result = await db.prepare("INSERT INTO checkins(task_id,pro_id,lat,lng,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM tasks WHERE id=? AND pro_id=? AND hidden=0 AND status IN ('assigned','completion_requested')) ON CONFLICT(task_id) DO NOTHING").bind(id, actor.id, lat, lng, now, id, actor.id).run();
            if (!result.meta.changes) throw new ApiError("INVALID_STATE", 409);
            return json({ checkin: { lat, lng, createdAt: now } }, 201);
        }
        throw new ApiError("NOT_FOUND", 404);
    }
    if (path === "reports" && method === "POST") {
        const actor = requireUser(user); const input = await readBody(request);
        const targetType = textField(input.targetType, 20); const targetId = textField(input.targetId, 100); const reason = textField(input.reason, 2000, 5);
        const tables: Record<string, string> = { profile: "profiles", task: "tasks", review: "reviews" }; const table = tables[targetType];
        if (!table) throw new ApiError("INVALID_INPUT");
        if (targetType === "task") await loadTask(db, targetId, actor);
        else if (targetType === "review") {
            const review = await db.prepare("SELECT r.id FROM reviews r JOIN tasks t ON t.id=r.task_id WHERE r.id=? AND (t.invited_pro_id IS NULL OR t.customer_id=? OR t.invited_pro_id=?)").bind(targetId, actor.id, actor.id).first();
            if (!review) throw new ApiError("NOT_FOUND", 404);
        } else if (!await db.prepare(`SELECT id FROM ${table} WHERE id=?`).bind(targetId).first()) throw new ApiError("NOT_FOUND", 404);
        const id = crypto.randomUUID(); const now = new Date().toISOString();
        const result = await db.prepare("INSERT INTO reports(id,reporter_id,target_type,target_id,reason,created_at) SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM reports WHERE reporter_id=? AND created_at>=?)<20").bind(id, actor.id, targetType, targetId, reason, now, actor.id, `${now.slice(0, 10)}T00:00:00.000Z`).run();
        if (!result.meta.changes) throw new ApiError("RATE_LIMITED", 429);
        return json({ id }, 201);
    }
    if (path.startsWith("admin/")) {
        const actor = requireUser(user);
        if (!await isAdminSession(request, env, actor)) throw new ApiError("FORBIDDEN", 403);
        if(path === "admin/pilot" && method === "GET") {
            const metrics=await db.prepare(`SELECT
                (SELECT COUNT(*) FROM profiles WHERE hidden=0) AS professionals,
                (SELECT COUNT(*) FROM tasks WHERE hidden=0) AS requests,
                (SELECT COUNT(*) FROM tasks WHERE hidden=0 AND status='completed') AS completed,
                (SELECT COUNT(*) FROM tasks WHERE hidden=0 AND status='open' AND (reservation_expires_at IS NULL OR reservation_expires_at>?)) AS waiting,
                (SELECT ROUND(AVG((julianday((SELECT MIN(b.created_at) FROM bids b WHERE b.task_id=t.id))-julianday(t.created_at))*1440),1) FROM tasks t WHERE t.hidden=0 AND EXISTS(SELECT 1 FROM bids b WHERE b.task_id=t.id)) AS firstReplyMinutes,
                (SELECT COUNT(*) FROM tasks t WHERE t.hidden=0 AND EXISTS(SELECT 1 FROM quote_acceptances a WHERE a.task_id=t.id)) AS agreed`).bind(new Date().toISOString()).first();
            return json({metrics});
        }
        if (path === "admin/users" && method === "GET") {
            const page = url.searchParams.has("page") ? numberField(Number(textField(url.searchParams.get("page"), 10)), 1, 10000) : 1;
            if (!Number.isInteger(page)) throw new ApiError("INVALID_INPUT");
            const role = url.searchParams.get("role") || "all";
            if (!["all", "customer", "pro"].includes(role)) throw new ApiError("INVALID_INPUT");
            const where = ["1=1"], values: (string | number)[] = [];
            if (role !== "all") { where.push("u.role=?"); values.push(role); }
            const query = url.searchParams.get("q")?.trim();
            if (query) {
                const like = `%${textField(query, 100).replace(/[\\%_]/g, "\\$&")}%`;
                where.push("(u.name LIKE ? ESCAPE '\\' OR u.id LIKE ? ESCAPE '\\' OR EXISTS(SELECT 1 FROM oauth_accounts a WHERE a.user_id=u.id AND a.provider='google' AND a.email_verified=1 AND a.email LIKE ? ESCAPE '\\'))");
                values.push(like, like, like);
            }
            const total = await db.prepare(`SELECT COUNT(*) AS count FROM users u WHERE ${where.join(" AND ")}`).bind(...values).first<{ count: number }>();
            const rows = await db.prepare(`SELECT ${adminAccountColumns} FROM users u WHERE ${where.join(" AND ")} ORDER BY u.created_at DESC,u.id LIMIT 30 OFFSET ?`).bind(...values, (page - 1) * 30).all<Omit<AdminAccount, "providers"> & { providerList: string }>();
            return json({ users: rows.results.map(adminAccount), total: total!.count, page, pageSize: 30 });
        }
        const adminUserMatch = path.match(/^admin\/users\/([^/]+)$/);
        if (adminUserMatch && method === "GET") {
            const id = textField(adminUserMatch[1], 100);
            const account = await db.prepare(`SELECT ${adminAccountColumns} FROM users u WHERE u.id=?`).bind(id).first<Omit<AdminAccount, "providers"> & { providerList: string }>();
            if (!account) throw new ApiError("NOT_FOUND", 404);
            const profile = await db.prepare(`SELECT ${profileColumns},p.hidden FROM profiles p JOIN users u ON u.id=p.id WHERE p.id=?`).bind(id).first<Profile>();
            return json({ user: adminAccount(account), profile: profile ? profileResult(profile) : null });
        }
        if (path === "admin/disputes" && method === "GET") {
            const disputes = await db.prepare(`SELECT ${taskColumns},t.dispute_reason AS disputeReason FROM tasks t WHERE t.status='disputed' ORDER BY t.created_at DESC,t.id LIMIT 100`).all<Task & { disputeReason: string | null }>();
            return json({ disputes: disputes.results });
        }
        const disputeMatch = path.match(/^admin\/disputes\/([^/]+)$/);
        if (disputeMatch && method === "PATCH") {
            const input = await readBody(request);
            if (input.resolution !== "resume" && input.resolution !== "cancel") throw new ApiError("INVALID_INPUT");
            const status = input.resolution === "resume" ? "assigned" : "cancelled";
            const id = disputeMatch[1];
            const result = await db.prepare("UPDATE tasks SET status=?,dispute_reason=NULL WHERE id=? AND status='disputed' AND pro_id IS NOT NULL").bind(status, id).run();
            if (!result.meta.changes) throw new ApiError("INVALID_STATE", 409);
            console.info(JSON.stringify({ operation: "resolve_dispute", requestId, actorId: actor.id, taskId: id, resolution: input.resolution }));
            return json({ id, status });
        }
        if (path === "admin/reports" && method === "GET") {
            const status=url.searchParams.get('status')??'open';
            if(!['open','actioned','dismissed','all'].includes(status))throw new ApiError('INVALID_INPUT');
            const page=await pagination(url,actor.id,[{column:'created_at',key:'createdAt',direction:'DESC',type:'string'},{column:'id',key:'id',direction:'DESC',type:'string'}],100);
            const where=[...(status==='all'?[]:['status=?']),...(page.predicate?[page.predicate]:[])];
            const rows=await db.prepare(`SELECT id,reporter_id AS reporterId,target_type AS targetType,target_id AS targetId,reason,status,created_at AS createdAt FROM reports ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY ${page.orderBy} LIMIT ?`).bind(...(status==='all'?[]:[status]),...page.bindings,page.limit+1).all();
            const {items,...metadata}=page.finish(rows.results);return json({reports:items,...metadata});
        }
        const reportMatch = path.match(/^admin\/reports\/([^/]+)$/);
        if (reportMatch && method === "PATCH") {
            const input = await readBody(request); if (input.resolution !== "dismiss" && input.resolution !== "hide") throw new ApiError("INVALID_INPUT");
            const report = await db.prepare("SELECT target_type AS targetType,target_id AS targetId,status FROM reports WHERE id=?").bind(reportMatch[1]).first<{ targetType: string; targetId: string;status:string }>();
            if (!report) throw new ApiError("NOT_FOUND", 404);if(report.status!=='open')throw new ApiError('INVALID_STATE',409);
            const statements = [db.prepare("UPDATE reports SET status=? WHERE id=? AND status='open'").bind(input.resolution === "hide" ? "actioned" : "dismissed", reportMatch[1])];
            if (input.resolution === "hide") {
                const table = ({ profile: "profiles", task: "tasks", review: "reviews" } as Record<string, string>)[report.targetType];
                if (!table) throw new ApiError("INVALID_INPUT");
                statements.push(db.prepare(`UPDATE ${table} SET hidden=1${table==="tasks"?",status=CASE WHEN status IN ('open','assigned','completion_requested','disputed') THEN 'cancelled' ELSE status END":""} WHERE id=? AND changes()>0`).bind(report.targetId));
            }
            const [changed]=await db.batch(statements);if(!changed.meta.changes)throw new ApiError('INVALID_STATE',409);return json({ ok: true });
        }
    }
    throw new ApiError("NOT_FOUND", 404);
}
export async function handleApi(request: Request, env: Cloudflare.Env, development = false, recordFunnel=true): Promise<Response> {
    const requestId = crypto.randomUUID();
    let response:Response;
    try { response = await dispatch(request, env, development, requestId); }
    catch (error) {
        const failure=error instanceof Error&&error.message.includes('ACCOUNT_NOT_ACTIVE')?new ApiError('ACCOUNT_NOT_ACTIVE',409):error;
        const known = failure instanceof ApiError; const code = known ? failure.code : "INTERNAL_ERROR"; const status = known ? failure.status : 500;
        if (status >= 500) {
            const segments=new URL(request.url).pathname.split("/").filter(Boolean);
            const allowed=new Set(["api","auth","me","profiles","profile","tasks","bids","messages","select","complete","confirm","dispute","cancel","replace","decline","review","checkin","reports","admin","chats","attachments","quotes","accept","visits","notifications","photos","locations","task-photos","pilot","subscriptions","read"]);
            const operation=segments.map(part=>allowed.has(part)?part:":id").join("/");
            const name=error instanceof Error?(/^D1_ERROR\b/.test(error.message)?"D1_ERROR":/^R2_ERROR\b/.test(error.message)?"R2_ERROR":error.name):"UnknownError";
            const errorClass=["TypeError","RangeError","SyntaxError","D1_ERROR","R2_ERROR"].includes(name)?name:"InternalError";
            console.error(JSON.stringify({operation,method:request.method,requestId,status,code,errorClass}));
        }
        response=json({ error: { code }, requestId }, status, { "X-Request-Id": requestId });
    }
    response.headers.set('X-Request-Id',requestId);
    response.headers.set('X-Blizko-Response-At',new Date().toISOString());
    // Direct consumers/tests await recording. Production routes defer it until after response.
    if(recordFunnel)await recordAnalyticsSafely(request,response,env);
    return response;
}
