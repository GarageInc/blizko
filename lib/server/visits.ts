import type { Category, User } from "./contracts.ts";
import { ApiError, approximateLocation, assertSameOrigin, categoryField, database, hash, json, numberField, readBody, textField } from "./core.ts";

export interface Visit {
    id: string;
    proId: string;
    proName: string;
    anonymous: boolean;
    category: Category;
    area: string;
    lat: number;
    lng: number;
    startsAt: string;
    endsAt: string;
    capacity: number;
    individualPrice: number;
    sharedPrice: number;
    status: "open" | "cancelled";
    reservedCount: number;
    confirmedCount: number;
    remainingPlaces: number;
    createdAt: string;
    distanceKm?: number;
}

const columns = `v.id,v.pro_id AS proId,v.category,v.lat,v.lng,v.starts_at AS startsAt,v.ends_at AS endsAt,
    v.capacity,v.individual_price AS individualPrice,v.shared_price AS sharedPrice,v.status,v.created_at AS createdAt,
    (SELECT COUNT(*) FROM tasks t WHERE t.visit_id=v.id AND t.status!='cancelled' AND (t.status!='open' OR (t.hidden=0 AND COALESCE(t.reservation_expires_at,v.starts_at)>strftime('%Y-%m-%dT%H:%M:%fZ','now')))) AS reservedCount,
    (SELECT COUNT(*) FROM tasks t WHERE t.visit_id=v.id AND t.status IN ('assigned','completion_requested','completed','disputed')) AS confirmedCount`;

function dateField(value: unknown): string {
    const input = textField(value, 40);
    // Require an explicit timezone, avoiding server-local interpretation of user input.
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(input)) throw new ApiError("INVALID_VISIT_TIME");
    const [year, month, day] = input.slice(0, 10).split("-").map(Number);
    const calendarDate = new Date(Date.UTC(year, month - 1, day));
    if (calendarDate.getUTCFullYear() !== year || calendarDate.getUTCMonth() !== month - 1 || calendarDate.getUTCDate() !== day || Number(input.slice(11, 13)) > 23) throw new ApiError("INVALID_VISIT_TIME");
    const valueMs = Date.parse(input);
    if (!Number.isFinite(valueMs)) throw new ApiError("INVALID_VISIT_TIME");
    return new Date(valueMs).toISOString();
}

export function validateVisit(input: Record<string, unknown>, now = Date.now()) {
    const startsAt = dateField(input.startsAt), endsAt = dateField(input.endsAt);
    const start = Date.parse(startsAt), end = Date.parse(endsAt);
    if (start < now + 15 * 60_000 || start > now + 90 * 86400_000 || end <= start || end - start > 12 * 3600_000) throw new ApiError("INVALID_VISIT_TIME");
    const capacity = numberField(input.capacity, 2, 6);
    if (!Number.isInteger(capacity)) throw new ApiError("INVALID_INPUT");
    const individualPrice = numberField(input.individualPrice, 0, 10_000_000);
    const sharedPrice = numberField(input.sharedPrice, 0, individualPrice);
    return { startsAt, endsAt, capacity, individualPrice, sharedPrice };
}

function result(row: Omit<Visit, "anonymous" | "remainingPlaces">, anonymous: boolean): Visit {
    return { ...row, anonymous, remainingPlaces: Math.max(0, row.capacity - row.reservedCount),
        ...(row.distanceKm === undefined ? {} : { distanceKm: Math.round(row.distanceKm * 10) / 10 }) };
}

/** Called after the main router resolves the session; errors are logged at that boundary. */
export async function handleVisits(request: Request, env: Cloudflare.Env, user: User | null, path: string): Promise<Response | null> {
    if (path !== "visits" && !/^visits\/[^/]+$/.test(path)) return null;
    const db = database(env), url = new URL(request.url), method = request.method;
    if (method !== "GET") assertSameOrigin(request);
    if (path === "visits" && method === "GET") {
        const mine = url.searchParams.get("mine") === "true";
        if (mine && !user) throw new ApiError("AUTH_REQUIRED", 401);
        const visitId = url.searchParams.get("visitId");
        const where: string[] = [], values: (string | number)[] = [];
        if (mine) { where.push("v.pro_id=?"); values.push(user!.id); }
        else where.push("p.hidden=0");
        if (visitId) { where.push("v.id=?"); values.push(textField(visitId, 100)); }
        else if (!mine) { where.push("v.status='open' AND v.starts_at>?"); values.push(new Date().toISOString()); }
        if (url.searchParams.has("category")) { where.push("v.category=?"); values.push(categoryField(url.searchParams.get("category"))); }
        const lat = url.searchParams.get("lat"), lng = url.searchParams.get("lng");
        if ((lat === null) !== (lng === null)) throw new ApiError("INVALID_INPUT");
        const distanceValues: number[] = [], radiusValues: number[] = [];
        let distance = "", radius = "";
        if (lat !== null && lng !== null) {
            const point = approximateLocation(Number(textField(lat, 30)), Number(textField(lng, 30)));
            const radiusKm = url.searchParams.has("radiusKm") ? numberField(Number(textField(url.searchParams.get("radiusKm"), 20)), 1, 100) : 30;
            distance = ",6371*acos(min(1,max(-1,sin(radians(?))*sin(radians(v.lat))+cos(radians(?))*cos(radians(v.lat))*cos(radians(v.lng-?))))) AS distanceKm";
            distanceValues.push(point.lat, point.lat, point.lng);
            radius = "WHERE distanceKm<=?";
            radiusValues.push(radiusKm);
        }
        const identity = user ? "u.name AS proName,v.area" : "'' AS proName,'' AS area";
        const rows = await db.prepare(`SELECT * FROM (SELECT ${columns},${identity}${distance}
            FROM neighborhood_visits v JOIN profiles p ON p.id=v.pro_id JOIN users u ON u.id=v.pro_id
            ${where.length ? `WHERE ${where.join(" AND ")}` : ""}) ${radius}
            ORDER BY ${mine ? "startsAt DESC" : "startsAt ASC"},id LIMIT 100`).bind(...distanceValues, ...values, ...radiusValues).all<Omit<Visit, "anonymous" | "remainingPlaces">>();
        return json({ visits: rows.results.map(row => result(row, !user)) });
    }
    if (!user) throw new ApiError("AUTH_REQUIRED", 401);
    if (path === "visits" && method === "POST") {
        const input=await readBody(request),clientId=textField(input.clientId,100,8);
        const requestHash=await hash(JSON.stringify([input.startsAt,input.endsAt,input.capacity,input.individualPrice,input.sharedPrice]));
        const retry=await db.prepare("SELECT id,request_hash AS requestHash FROM neighborhood_visits WHERE pro_id=? AND client_id=?").bind(user.id,clientId).first<{id:string;requestHash:string}>();
        if(retry){if(retry.requestHash!==requestHash)throw new ApiError("IDEMPOTENCY_CONFLICT",409);return json({id:retry.id});}
        const fields = validateVisit(input);
        const id = crypto.randomUUID(), now = new Date().toISOString();
        // The profile snapshot, moderation check and ten-upcoming-visit limit share one write.
        const inserted = await db.prepare(`INSERT INTO neighborhood_visits
            (id,pro_id,category,area,lat,lng,starts_at,ends_at,capacity,individual_price,shared_price,status,created_at,client_id,request_hash)
            SELECT ?,p.id,p.category,p.area,p.lat,p.lng,?,?,?,?,?,'open',?,?,? FROM profiles p
            WHERE p.id=? AND p.hidden=0 AND length(trim(p.area))>0
            AND (SELECT COUNT(*) FROM neighborhood_visits WHERE pro_id=p.id AND status='open' AND starts_at>?)<10 ON CONFLICT(pro_id,client_id) DO NOTHING`)
            .bind(id, fields.startsAt, fields.endsAt, fields.capacity, fields.individualPrice, fields.sharedPrice, now, clientId,requestHash,user.id, now).run();
        if (!inserted.meta.changes) {
            const retry=await db.prepare("SELECT id,request_hash AS requestHash FROM neighborhood_visits WHERE pro_id=? AND client_id=?").bind(user.id,clientId).first<{id:string;requestHash:string}>();
            if(retry){if(retry.requestHash!==requestHash)throw new ApiError("IDEMPOTENCY_CONFLICT",409);return json({id:retry.id});}
            const profile = await db.prepare("SELECT hidden,area FROM profiles WHERE id=?").bind(user.id).first<{ hidden: number; area: string }>();
            if (!profile || profile.hidden || !profile.area.trim()) throw new ApiError("PROFILE_REQUIRED", 403);
            throw new ApiError("VISIT_LIMIT", 429);
        }
        return json({ id }, 201);
    }
    if (path.startsWith("visits/") && method === "PATCH") {
        const input = await readBody(request);
        if (input.status !== "cancelled") throw new ApiError("INVALID_INPUT");
        const id = textField(decodeURIComponent(path.slice(7)), 100);
        const row = await db.prepare("SELECT pro_id AS proId,status FROM neighborhood_visits WHERE id=?").bind(id).first<{ proId: string; status: string }>();
        if (!row) throw new ApiError("NOT_FOUND", 404);
        if (row.proId !== user.id) throw new ApiError("FORBIDDEN", 403);
        await db.prepare("UPDATE neighborhood_visits SET status='cancelled' WHERE id=? AND pro_id=? AND status='open'").bind(id, user.id).run();
        // Existing private tasks are agreements between their participants, never silently cancelled here.
        return json({ id, status: "cancelled" });
    }
    throw new ApiError("METHOD_NOT_ALLOWED", 405);
}
