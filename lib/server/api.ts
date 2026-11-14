import type { Bid, Message, Profile, Review, Task, User } from "./contracts.ts";
import { ApiError, approximateLocation, assertSameOrigin, categoryField, cookie, database, hash, isLocalDevelopment, json, numberField, readBody, readCookie, textField } from "./core.ts";
import { createSession, currentUser, providers, upsertIdentity } from "./auth.ts";

const taskColumns = "t.id,t.customer_id AS customerId,t.pro_id AS proId,t.title,t.description,t.category,t.lat,t.lng,t.area,t.budget,t.status,t.created_at AS createdAt";
const profileColumns = `p.id,p.id AS userId,u.name,p.category,p.bio,p.price_from AS priceFrom,p.lat,p.lng,p.area,p.available,u.avatar_url AS avatarUrl,
    COALESCE((SELECT AVG(rating) FROM reviews WHERE pro_id=p.id AND hidden=0),0) AS rating,
    (SELECT COUNT(*) FROM reviews WHERE pro_id=p.id AND hidden=0) AS reviewCount,
    (SELECT COUNT(*) FROM tasks WHERE pro_id=p.id AND status='completed' AND hidden=0) AS completedCount,
    COALESCE((SELECT promoted FROM entitlements WHERE user_id=p.id AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')),0) AS promoted`;
function requireUser(user: User | null): User { if (!user) throw new ApiError("AUTH_REQUIRED", 401); return user; }
function profileResult(profile: Profile): Profile { return { ...profile, available: Boolean(profile.available), promoted: Boolean(profile.promoted), rating: Math.round(profile.rating * 10) / 10 }; }
function participant(task: Task, user: User | null) { return Boolean(user && (task.customerId === user.id || task.proId === user.id)); }
async function loadTask(db: D1Database, id: string): Promise<Task> {
    const task = await db.prepare(`SELECT ${taskColumns} FROM tasks t WHERE t.id=? AND t.hidden=0`).bind(id).first<Task>();
    if (!task) throw new ApiError("NOT_FOUND", 404);
    return task;
}
function price(value: unknown): number | null { return value === undefined || value === null ? null : numberField(value, 0, 10_000_000); }
function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number) {
    const radians = Math.PI / 180;
    const a = Math.sin((lat2 - lat1) * radians / 2) ** 2 + Math.cos(lat1 * radians) * Math.cos(lat2 * radians) * Math.sin((lng2 - lng1) * radians / 2) ** 2;
    return Math.round(6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a))) * 10) / 10;
}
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
    if (path === "auth/providers" && method === "GET") return json({ providers: providers(env, request, development), demoAvailable: isLocalDevelopment(request, development), chatgptAvailable: env.SITES_AUTH_ENABLED === "true" || isLocalDevelopment(request, development) });
    const db = database(env);
    if (path === "auth/demo" && method === "POST") {
        if (!isLocalDevelopment(request, development)) throw new ApiError("NOT_FOUND", 404);
        const input = await readBody(request); const role = input.role;
        if (role !== "customer" && role !== "pro") throw new ApiError("INVALID_INPUT");
        const user = await upsertIdentity(db, "local-demo", role, role === "customer" ? "Demo customer" : "Demo professional", null);
        await db.prepare("UPDATE users SET role=? WHERE id=?").bind(role, user.id).run();
        return json({ user: { ...user, role } }, 200, { "Set-Cookie": await createSession(request, db, user.id) });
    }
    if (path === "auth/logout" && method === "POST") {
        await readBody(request);
        const token = readCookie(request, "blizko_session");
        if (token) await db.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await hash(token)).run();
        return json({ ok: true }, 200, { "Set-Cookie": cookie(request, "blizko_session", "", 0) });
    }
    const user = await currentUser(request, env, development);
    if (path === "me" && method === "GET") return json({ user, ...(user ? await bidUsage(db, user.id) : { bidsToday: 0, dailyBidLimit: 10 }), isAdmin: Boolean(user && env.ADMIN_USER_IDS?.split(",").map(s => s.trim()).includes(user.id)), resetsAt: `${new Date(Date.now() + 86400_000).toISOString().slice(0, 10)}T00:00:00.000Z` });
    if (path === "profiles" && method === "GET") {
        const where = ["p.hidden=0"]; const bindings: (string | number)[] = [];
        if (url.searchParams.get("category")) { where.push("p.category=?"); bindings.push(categoryField(url.searchParams.get("category"))); }
        if (url.searchParams.get("q")) { where.push("(u.name LIKE ? ESCAPE '\\' OR p.bio LIKE ? ESCAPE '\\' OR p.area LIKE ? ESCAPE '\\')"); const query = `%${textField(url.searchParams.get("q"), 100).replace(/[\\%_]/g, "\\$&")}%`; bindings.push(query, query, query); }
        if (url.searchParams.get("available") === "true") where.push("p.available=1");
        let location: { lat: number; lng: number } | null = null;
        if (url.searchParams.has("lat") && url.searchParams.has("lng")) {
            location = approximateLocation(Number(url.searchParams.get("lat")), Number(url.searchParams.get("lng")));
            where.push("p.lat BETWEEN ? AND ? AND p.lng BETWEEN ? AND ?"); bindings.push(location.lat - 2, location.lat + 2, location.lng - 4, location.lng + 4);
        }
        const result = await db.prepare(`SELECT ${profileColumns} FROM profiles p JOIN users u ON u.id=p.id WHERE ${where.join(" AND ")} ORDER BY rating DESC,reviewCount DESC,p.id LIMIT 200`).bind(...bindings).all<Profile>();
        const profiles = result.results.map(p => ({ ...profileResult(p), ...(location ? { distanceKm: distanceKm(location.lat, location.lng, p.lat, p.lng) } : {}) }));
        if (url.searchParams.get("sort") === "distance" && location) profiles.sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0) || b.rating - a.rating);
        return json({ profiles });
    }
    const profileMatch = path.match(/^profiles\/([^/]+)$/);
    if (profileMatch && method === "GET") {
        const id = profileMatch[1];
        const profile = await db.prepare(`SELECT ${profileColumns} FROM profiles p JOIN users u ON u.id=p.id WHERE p.id=? AND p.hidden=0`).bind(id).first<Profile>();
        if (!profile) throw new ApiError("NOT_FOUND", 404);
        const reviews = await db.prepare("SELECT r.id,u.name AS authorName,r.rating,r.comment,r.created_at AS createdAt,t.category AS taskTitle FROM reviews r JOIN users u ON u.id=r.author_id JOIN tasks t ON t.id=r.task_id WHERE r.pro_id=? AND r.hidden=0 ORDER BY r.created_at DESC LIMIT 100").bind(id).all<Review>();
        const works = await db.prepare("SELECT t.id,c.lat,c.lng,t.category AS taskTitle,t.category,t.completed_at AS completedAt FROM tasks t JOIN checkins c ON c.task_id=t.id WHERE t.pro_id=? AND t.status='completed' AND t.hidden=0 AND t.share_location=1 ORDER BY t.completed_at DESC LIMIT 100").bind(id).all();
        return json({ profile: profileResult(profile), reviews: reviews.results, works: works.results.map(work => ({ ...work, hasCheckin: true, customerConfirmed: true })) });
    }
    if (path === "profile" && method === "PATCH") {
        const actor = requireUser(user); const input = await readBody(request);
        const name = textField(input.name, 100); const category = categoryField(input.category); const bio = textField(input.bio, 2000, 10);
        const priceFrom = numberField(input.priceFrom, 0, 10_000_000); const { lat, lng } = approximateLocation(input.lat, input.lng); const area = textField(input.area, 120);
        if (typeof input.available !== "boolean") throw new ApiError("INVALID_INPUT");
        await db.batch([
            db.prepare("UPDATE users SET name=?,role='pro' WHERE id=?").bind(name, actor.id),
            db.prepare("INSERT INTO profiles(id,category,bio,price_from,lat,lng,area,available) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET category=excluded.category,bio=excluded.bio,price_from=excluded.price_from,lat=excluded.lat,lng=excluded.lng,area=excluded.area,available=excluded.available").bind(actor.id, category, bio, priceFrom, lat, lng, area, input.available ? 1 : 0),
        ]);
        return json({ id: actor.id, user: { ...actor, name, role: "pro" } });
    }
    if (path === "tasks" && method === "GET") {
        const where = ["t.hidden=0"]; const values: string[] = [];
        if (url.searchParams.get("mine") === "true") { const actor = requireUser(user); where.push("(t.customer_id=? OR t.pro_id=? OR EXISTS(SELECT 1 FROM bids WHERE task_id=t.id AND pro_id=?))"); values.push(actor.id, actor.id, actor.id); }
        else where.push("t.status='open'");
        if (url.searchParams.get("category")) { where.push("t.category=?"); values.push(categoryField(url.searchParams.get("category"))); }
        const result = await db.prepare(`SELECT ${taskColumns} FROM tasks t WHERE ${where.join(" AND ")} ORDER BY t.created_at DESC LIMIT 100`).bind(...values).all<Task>();
        return json({ tasks: result.results });
    }
    if (path === "tasks" && method === "POST") {
        const actor = requireUser(user); const input = await readBody(request); const id = crypto.randomUUID(); const now = new Date().toISOString();
        const title = textField(input.title, 140, 5); const description = textField(input.description, 4000, 10); const category = categoryField(input.category);
        const { lat, lng } = approximateLocation(input.lat, input.lng); const area = textField(input.area, 120); const budget = price(input.budget);
        const result = await db.prepare(`INSERT INTO tasks(id,customer_id,title,description,category,lat,lng,area,budget,status,created_at)
            SELECT ?,?,?,?,?,?,?,?,?,'open',? WHERE (SELECT COUNT(*) FROM tasks WHERE customer_id=? AND created_at>=?)<20`).bind(id, actor.id, title, description, category, lat, lng, area, budget, now, actor.id, `${now.slice(0, 10)}T00:00:00.000Z`).run();
        if (!result.meta.changes) throw new ApiError("TASK_LIMIT_REACHED", 429);
        return json({ task: await loadTask(db, id) }, 201);
    }
    const taskMatch = path.match(/^tasks\/([^/]+)(?:\/([^/]+))?$/);
    if (taskMatch) {
        const id = taskMatch[1]; const action = taskMatch[2]; const task = await loadTask(db, id);
        if (!action && method === "GET") {
            let bids: Bid[] = []; let messages: Message[] = [];
            if (user) {
                const query = `SELECT b.id,b.pro_id AS proId,u.name AS proName,b.price,b.message,b.created_at AS createdAt FROM bids b JOIN users u ON u.id=b.pro_id WHERE b.task_id=?${task.customerId === user.id ? "" : " AND b.pro_id=?"} ORDER BY b.created_at`;
                bids = (await db.prepare(query).bind(...(task.customerId === user.id ? [id] : [id, user.id])).all<Bid>()).results;
            }
            if (participant(task, user)) messages = (await db.prepare("SELECT * FROM (SELECT m.id,m.sender_id AS senderId,u.name AS senderName,m.body,m.created_at AS createdAt FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.task_id=? ORDER BY m.created_at DESC,m.id DESC LIMIT 300) ORDER BY createdAt,id").bind(id).all<Message>()).results;
            const review = await db.prepare("SELECT r.id,u.name AS authorName,r.rating,r.comment,r.created_at AS createdAt,t.category AS taskTitle FROM reviews r JOIN users u ON u.id=r.author_id JOIN tasks t ON t.id=r.task_id WHERE r.task_id=? AND r.hidden=0").bind(id).first<Review>();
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
            if (task.customerId === actor.id) throw new ApiError("OWN_TASK", 403);
            const pro = await db.prepare("SELECT id FROM profiles WHERE id=? AND hidden=0").bind(actor.id).first();
            if (!pro) throw new ApiError("PROFILE_REQUIRED", 403);
            const message = textField(input.message, 2000, 5); const amount = price(input.price); const bidId = crypto.randomUUID();
            // One statement owns the quota decision and write. No read-then-increment race.
            const result = await db.prepare(`INSERT INTO bids(id,task_id,pro_id,price,message,created_at,created_day)
                SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM tasks WHERE id=? AND status='open' AND hidden=0 AND customer_id<>?)
                AND EXISTS(SELECT 1 FROM profiles WHERE id=? AND hidden=0)
                AND (SELECT COUNT(*) FROM bids WHERE pro_id=? AND created_day=?) < COALESCE((SELECT daily_bid_limit FROM entitlements WHERE user_id=? AND expires_at>?),10)
                ON CONFLICT(task_id,pro_id) DO NOTHING`).bind(bidId, id, actor.id, amount, message, now, now.slice(0, 10), id, actor.id, actor.id, actor.id, now.slice(0, 10), actor.id, now).run();
            const existing = await db.prepare("SELECT id FROM bids WHERE task_id=? AND pro_id=?").bind(id, actor.id).first<{ id: string }>();
            if (existing) return json({ id: existing.id, ...(await bidUsage(db, actor.id)) }, result.meta.changes ? 201 : 200);
            if ((await loadTask(db, id)).status !== "open") throw new ApiError("INVALID_STATE", 409);
            if (!await db.prepare("SELECT id FROM profiles WHERE id=? AND hidden=0").bind(actor.id).first()) throw new ApiError("PROFILE_REQUIRED", 403);
            throw new ApiError("BID_LIMIT_REACHED", 429);
        }
        if (action === "select") {
            if (task.customerId !== actor.id) throw new ApiError("FORBIDDEN", 403);
            const bidId = textField(input.bidId, 100);
            const result = await db.prepare("UPDATE tasks SET pro_id=(SELECT pro_id FROM bids WHERE id=? AND task_id=?),status='assigned' WHERE id=? AND customer_id=? AND status='open' AND hidden=0 AND EXISTS(SELECT 1 FROM bids b JOIN profiles p ON p.id=b.pro_id WHERE b.id=? AND b.task_id=? AND p.hidden=0)").bind(bidId, id, id, actor.id, bidId, id).run();
            if (!result.meta.changes) throw new ApiError("INVALID_STATE", 409);
            return json({ task: await loadTask(db, id) });
        }
        if (action === "complete" || action === "confirm" || action === "dispute" || action === "cancel") {
            if (!participant(task, actor)) throw new ApiError("FORBIDDEN", 403);
            let result: D1Result;
            if (action === "complete") {
                if (task.proId !== actor.id) throw new ApiError("FORBIDDEN", 403);
                result = await db.prepare("UPDATE tasks SET status='completion_requested' WHERE id=? AND pro_id=? AND status='assigned' AND hidden=0").bind(id, actor.id).run();
            } else if (action === "confirm") {
                if (task.customerId !== actor.id) throw new ApiError("FORBIDDEN", 403);
                if (input.shareApproximateLocation !== undefined && typeof input.shareApproximateLocation !== "boolean") throw new ApiError("INVALID_INPUT");
                result = await db.prepare("UPDATE tasks SET status='completed',completed_at=?,share_location=? WHERE id=? AND customer_id=? AND status='completion_requested' AND hidden=0").bind(now, input.shareApproximateLocation === true ? 1 : 0, id, actor.id).run();
            } else if (action === "dispute") {
                const reason = textField(input.reason, 2000, 5);
                result = await db.prepare("UPDATE tasks SET status='disputed',dispute_reason=? WHERE id=? AND (customer_id=? OR pro_id=?) AND status IN ('assigned','completion_requested') AND hidden=0").bind(reason, id, actor.id, actor.id).run();
            } else {
                if (task.customerId !== actor.id) throw new ApiError("FORBIDDEN", 403);
                result = await db.prepare("UPDATE tasks SET status='cancelled' WHERE id=? AND customer_id=? AND status='open' AND hidden=0").bind(id, actor.id).run();
            }
            if (!result.meta.changes) throw new ApiError("INVALID_STATE", 409);
            return json({ task: await loadTask(db, id) });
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
            const body = textField(input.body, 4000); const messageId = crypto.randomUUID();
            const result = await db.prepare(`INSERT INTO messages(id,task_id,sender_id,body,created_at)
                SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM messages WHERE sender_id=? AND created_at>?)<60`).bind(messageId, id, actor.id, body, now, actor.id, new Date(Date.now() - 60_000).toISOString()).run();
            if (!result.meta.changes) throw new ApiError("RATE_LIMITED", 429);
            return json({ message: { id: messageId, senderId: actor.id, senderName: actor.name, body, createdAt: now } }, 201);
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
        if (!await db.prepare(`SELECT id FROM ${table} WHERE id=?`).bind(targetId).first()) throw new ApiError("NOT_FOUND", 404);
        const id = crypto.randomUUID(); const now = new Date().toISOString();
        const result = await db.prepare("INSERT INTO reports(id,reporter_id,target_type,target_id,reason,created_at) SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM reports WHERE reporter_id=? AND created_at>=?)<20").bind(id, actor.id, targetType, targetId, reason, now, actor.id, `${now.slice(0, 10)}T00:00:00.000Z`).run();
        if (!result.meta.changes) throw new ApiError("RATE_LIMITED", 429);
        return json({ id }, 201);
    }
    if (path.startsWith("admin/")) {
        const actor = requireUser(user);
        if (!env.ADMIN_USER_IDS?.split(",").map(s => s.trim()).includes(actor.id)) throw new ApiError("FORBIDDEN", 403);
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
        if (path === "admin/reports" && method === "GET") return json({ reports: (await db.prepare("SELECT id,reporter_id AS reporterId,target_type AS targetType,target_id AS targetId,reason,status,created_at AS createdAt FROM reports ORDER BY created_at DESC LIMIT 100").all()).results });
        const reportMatch = path.match(/^admin\/reports\/([^/]+)$/);
        if (reportMatch && method === "PATCH") {
            const input = await readBody(request); if (input.resolution !== "dismiss" && input.resolution !== "hide") throw new ApiError("INVALID_INPUT");
            const report = await db.prepare("SELECT target_type AS targetType,target_id AS targetId FROM reports WHERE id=? AND status='open'").bind(reportMatch[1]).first<{ targetType: string; targetId: string }>();
            if (!report) throw new ApiError("NOT_FOUND", 404);
            const statements = [db.prepare("UPDATE reports SET status=? WHERE id=? AND status='open'").bind(input.resolution === "hide" ? "actioned" : "dismissed", reportMatch[1])];
            if (input.resolution === "hide") {
                const table = ({ profile: "profiles", task: "tasks", review: "reviews" } as Record<string, string>)[report.targetType];
                if (!table) throw new ApiError("INVALID_INPUT");
                statements.push(db.prepare(`UPDATE ${table} SET hidden=1 WHERE id=?`).bind(report.targetId));
            }
            await db.batch(statements); return json({ ok: true });
        }
    }
    throw new ApiError("NOT_FOUND", 404);
}
export async function handleApi(request: Request, env: Cloudflare.Env, development = false): Promise<Response> {
    const requestId = crypto.randomUUID();
    try { const response = await dispatch(request, env, development, requestId); response.headers.set("X-Request-Id", requestId); return response; }
    catch (error) {
        const known = error instanceof ApiError; const code = known ? error.code : "INTERNAL_ERROR"; const status = known ? error.status : 500;
        if (status >= 500) console.error(JSON.stringify({ operation: "api", requestId, status, code }));
        return json({ error: { code }, requestId }, status, { "X-Request-Id": requestId });
    }
}
