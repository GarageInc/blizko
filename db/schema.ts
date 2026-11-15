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
export const tasks = sqliteTable("tasks", {
    id: text("id").primaryKey(), customerId: text("customer_id").notNull().references(() => users.id), proId: text("pro_id").references(() => users.id), invitedProId: text("invited_pro_id").references(() => users.id),
    title: text("title").notNull(), description: text("description").notNull(), category: text("category").notNull(),
    lat: real("lat").notNull(), lng: real("lng").notNull(), area: text("area").notNull(), budget: real("budget"),
    status: text("status").notNull().default("open"), createdAt: text("created_at").notNull(), hidden: integer("hidden").notNull().default(0), disputeReason: text("dispute_reason"), completedAt: text("completed_at"), shareLocation: integer("share_location").notNull().default(0),
}, t => [index("task_search").on(t.hidden, t.status, t.category), index("task_customer").on(t.customerId), index("task_pro").on(t.proId), index("task_invited_pro").on(t.invitedProId, t.status)]);
export const bids = sqliteTable("bids", {
    id: text("id").primaryKey(), taskId: text("task_id").notNull().references(() => tasks.id), proId: text("pro_id").notNull().references(() => users.id),
    price: real("price"), message: text("message").notNull(), createdAt: text("created_at").notNull(), createdDay: text("created_day").notNull(),
}, t => [uniqueIndex("one_bid_per_pro_task").on(t.taskId, t.proId), index("daily_bid_count").on(t.proId, t.createdDay)]);
export const reviews = sqliteTable("reviews", {
    id: text("id").primaryKey(), taskId: text("task_id").notNull().references(() => tasks.id), authorId: text("author_id").notNull().references(() => users.id),
    proId: text("pro_id").notNull().references(() => users.id), rating: integer("rating").notNull(), comment: text("comment").notNull(), createdAt: text("created_at").notNull(), hidden: integer("hidden").notNull().default(0),
}, t => [uniqueIndex("one_review_per_task").on(t.taskId), index("review_pro").on(t.proId), check("review_rating", sql`${t.rating} BETWEEN 1 AND 5`), check("review_not_self", sql`${t.authorId} <> ${t.proId}`)]);
export const messages = sqliteTable("messages", {
    id: text("id").primaryKey(), taskId: text("task_id").notNull().references(() => tasks.id), senderId: text("sender_id").notNull().references(() => users.id), body: text("body").notNull(), createdAt: text("created_at").notNull(),
}, t => [index("message_task").on(t.taskId, t.createdAt)]);
export const checkins = sqliteTable("checkins", {
    taskId: text("task_id").primaryKey().references(() => tasks.id), proId: text("pro_id").notNull().references(() => users.id), lat: real("lat").notNull(), lng: real("lng").notNull(), createdAt: text("created_at").notNull(),
});
export const reports = sqliteTable("reports", {
    id: text("id").primaryKey(), reporterId: text("reporter_id").notNull().references(() => users.id), targetType: text("target_type").notNull(), targetId: text("target_id").notNull(), reason: text("reason").notNull(), status: text("status").notNull().default("open"), createdAt: text("created_at").notNull(),
});
export const entitlements = sqliteTable("entitlements", {
    userId: text("user_id").primaryKey().references(() => users.id), dailyBidLimit: integer("daily_bid_limit").notNull().default(10), promoted: integer("promoted").notNull().default(0), expiresAt: text("expires_at").notNull(),
});
