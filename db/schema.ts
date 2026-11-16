import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, real, index, uniqueIndex, check } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
    id: text("id").primaryKey(), name: text("name").notNull(), role: text("role").notNull().default("customer"),
    avatarUrl: text("avatar_url"), createdAt: text("created_at").notNull(),
});
export const accounts = sqliteTable("oauth_accounts", {
    id: text("id").primaryKey(), userId: text("user_id").notNull().references(() => users.id), provider: text("provider").notNull(), subject: text("subject").notNull(),
    email: text("email"), emailVerified: integer("email_verified").notNull().default(0),
}, t => [uniqueIndex("account_provider_subject").on(t.provider, t.subject), index("account_user").on(t.userId)]);
export const sessions = sqliteTable("sessions", {
    tokenHash: text("token_hash").primaryKey(), userId: text("user_id").notNull().references(() => users.id), expiresAt: text("expires_at").notNull(),
    authProvider: text("auth_provider"), verifiedEmail: text("verified_email"),
}, t => [index("session_expiry").on(t.expiresAt)]);
export const oauthStates = sqliteTable("oauth_states", {
    stateHash: text("state_hash").primaryKey(), browserHash: text("browser_hash").notNull(), provider: text("provider").notNull(), verifier: text("verifier").notNull(), expiresAt: text("expires_at").notNull(),
    returnTo: text("return_to").notNull().default("/"),
});
export const profiles = sqliteTable("profiles", {
    id: text("id").primaryKey().references(() => users.id), category: text("category").notNull(), bio: text("bio").notNull(),
    priceFrom: real("price_from").notNull(), lat: real("lat").notNull(), lng: real("lng").notNull(), area: text("area").notNull(),
    available: integer("available").notNull().default(1), hidden: integer("hidden").notNull().default(0),
}, t => [index("profile_search").on(t.hidden, t.category, t.lat, t.lng), check("profile_price", sql`${t.priceFrom} >= 0`)]);
export const neighborhoodVisits = sqliteTable("neighborhood_visits", {
    id: text("id").primaryKey(), proId: text("pro_id").notNull().references(() => users.id), category: text("category").notNull(), area: text("area").notNull(),
    startsAt: text("starts_at").notNull(), endsAt: text("ends_at").notNull(), capacity: integer("capacity").notNull(), individualPrice: real("individual_price").notNull(), sharedPrice: real("shared_price").notNull(),
    lat: real("lat").notNull(), lng: real("lng").notNull(), status: text("status").notNull().default("open"), createdAt: text("created_at").notNull(),
}, t => [index("visits_upcoming").on(t.status,t.startsAt),index("visits_pro").on(t.proId,t.startsAt)]);
export const tasks = sqliteTable("tasks", {
    visitId: text("visit_id").references(() => neighborhoodVisits.id), acceptedQuoteId: text("accepted_quote_id"),
    id: text("id").primaryKey(), customerId: text("customer_id").notNull().references(() => users.id), proId: text("pro_id").references(() => users.id), invitedProId: text("invited_pro_id").references(() => users.id),
    title: text("title").notNull(), description: text("description").notNull(), category: text("category").notNull(),
    lat: real("lat").notNull(), lng: real("lng").notNull(), area: text("area").notNull(), budget: real("budget"),
    status: text("status").notNull().default("open"), createdAt: text("created_at").notNull(), hidden: integer("hidden").notNull().default(0), disputeReason: text("dispute_reason"), completedAt: text("completed_at"), shareLocation: integer("share_location").notNull().default(0),
}, t => [index("task_search").on(t.hidden, t.status, t.category), index("task_customer").on(t.customerId), index("task_pro").on(t.proId), index("task_invited_pro").on(t.invitedProId, t.status),index("task_visit").on(t.visitId,t.status)]);
export const bids = sqliteTable("bids", {
    id: text("id").primaryKey(), taskId: text("task_id").notNull().references(() => tasks.id), proId: text("pro_id").notNull().references(() => users.id),
    price: real("price"), message: text("message").notNull(), createdAt: text("created_at").notNull(), createdDay: text("created_day").notNull(),
}, t => [uniqueIndex("one_bid_per_pro_task").on(t.taskId, t.proId), index("daily_bid_count").on(t.proId, t.createdDay)]);
export const reviews = sqliteTable("reviews", {
    id: text("id").primaryKey(), taskId: text("task_id").notNull().references(() => tasks.id), authorId: text("author_id").notNull().references(() => users.id),
    proId: text("pro_id").notNull().references(() => users.id), rating: integer("rating").notNull(), comment: text("comment").notNull(), createdAt: text("created_at").notNull(), hidden: integer("hidden").notNull().default(0),
}, t => [uniqueIndex("one_review_per_task").on(t.taskId), index("review_pro").on(t.proId), check("review_rating", sql`${t.rating} BETWEEN 1 AND 5`), check("review_not_self", sql`${t.authorId} <> ${t.proId}`)]);
export const messages = sqliteTable("messages", {
    threadProId: text("thread_pro_id").references(() => users.id), clientId: text("client_id"),
    id: text("id").primaryKey(), taskId: text("task_id").notNull().references(() => tasks.id), senderId: text("sender_id").notNull().references(() => users.id), body: text("body").notNull(), createdAt: text("created_at").notNull(),
}, t => [index("message_task").on(t.taskId, t.createdAt), index("message_thread").on(t.taskId,t.threadProId,t.createdAt), uniqueIndex("message_retry").on(t.senderId,t.clientId)]);
export const checkins = sqliteTable("checkins", {
    taskId: text("task_id").primaryKey().references(() => tasks.id), proId: text("pro_id").notNull().references(() => users.id), lat: real("lat").notNull(), lng: real("lng").notNull(), createdAt: text("created_at").notNull(),
});
export const reports = sqliteTable("reports", {
    id: text("id").primaryKey(), reporterId: text("reporter_id").notNull().references(() => users.id), targetType: text("target_type").notNull(), targetId: text("target_id").notNull(), reason: text("reason").notNull(), status: text("status").notNull().default("open"), createdAt: text("created_at").notNull(),
});
export const entitlements = sqliteTable("entitlements", {
    userId: text("user_id").primaryKey().references(() => users.id), dailyBidLimit: integer("daily_bid_limit").notNull().default(10), promoted: integer("promoted").notNull().default(0), expiresAt: text("expires_at").notNull(),
});

export const chatReads = sqliteTable("chat_reads", {
    id: text("id").primaryKey(), taskId: text("task_id").notNull().references(() => tasks.id), proId: text("pro_id").notNull().references(() => users.id), userId: text("user_id").notNull().references(() => users.id), lastReadAt: text("last_read_at").notNull(), lastReadId: text("last_read_id").notNull(),
},t=>[uniqueIndex("chat_read_owner").on(t.taskId,t.proId,t.userId)]);
export const attachments = sqliteTable("attachments", {
    id:text("id").primaryKey(),taskId:text("task_id").notNull().references(()=>tasks.id),proId:text("pro_id").notNull().references(()=>users.id),uploaderId:text("uploader_id").notNull().references(()=>users.id),messageId:text("message_id").references(()=>messages.id),objectKey:text("object_key").notNull(),name:text("name").notNull(),mime:text("mime").notNull(),size:integer("size").notNull(),createdAt:text("created_at").notNull(),
},t=>[index("attachment_message").on(t.messageId),index("attachment_uploads").on(t.uploaderId,t.createdAt)]);
export const chatQuotes = sqliteTable("chat_quotes", {
    id:text("id").primaryKey(),taskId:text("task_id").notNull().references(()=>tasks.id),proId:text("pro_id").notNull().references(()=>users.id),labor:integer("labor").notNull(),materials:integer("materials").notNull(),travel:integer("travel").notNull(),soloTravelFee:real("solo_travel_fee"),scope:text("scope").notNull(),appointmentAt:text("appointment_at").notNull(),createdAt:text("created_at").notNull(),
},t=>[index("quote_thread").on(t.taskId,t.proId,t.createdAt)]);
