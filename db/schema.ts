import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, real, index, uniqueIndex, check } from "drizzle-orm/sqlite-core";

export const analyticsJourneys=sqliteTable('analytics_journeys',{
    id:text('id').primaryKey(),tokenHash:text('token_hash').notNull(),policyVersion:text('policy_version').notNull(),consentText:text('consent_text').notNull(),
    language:text('language').notNull(),deviceClass:text('device_class').notNull(),release:text('release').notNull(),createdAt:text('created_at').notNull(),lastSeenAt:text('last_seen_at').notNull(),expiresAt:text('expires_at').notNull(),closedAt:text('closed_at'),deleteAfter:text('delete_after').notNull(),
},t=>[index('analytics_journey_created').on(t.createdAt),index('analytics_journey_retention').on(t.deleteAfter)]);
export const analyticsEvents=sqliteTable('analytics_events',{
    eventId:text('event_id').primaryKey(),journeyId:text('journey_id').notNull().references(()=>analyticsJourneys.id,{onDelete:'cascade'}),sequence:integer('sequence').notNull(),schemaVersion:integer('schema_version').notNull().default(1),event:text('event').notNull(),outcome:text('outcome').notNull(),reason:text('reason'),durationMs:integer('duration_ms'),actionId:text('action_id'),category:text('category'),resultBucket:text('result_bucket'),source:text('source').notNull(),occurredAt:text('occurred_at').notNull(),receivedAt:text('received_at').notNull(),payloadHash:text('payload_hash').notNull(),requestId:text('request_id'),
},t=>[uniqueIndex('analytics_sequence').on(t.journeyId,t.sequence),uniqueIndex('analytics_conversion').on(t.journeyId,t.actionId,t.event).where(sql`${t.source}='server' AND ${t.outcome}='succeeded' AND ${t.actionId} IS NOT NULL`),index('analytics_event_received').on(t.receivedAt,t.eventId),index('analytics_journey_received').on(t.journeyId,t.receivedAt),check('analytics_sequence_positive',sql`${t.sequence}>0`)]);

export const users = sqliteTable("users", {
    accountState:text("account_state").notNull().default("active"),deletedAt:text("deleted_at"),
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
    availabilityUpdatedAt:text("availability_updated_at"),serviceRadiusKm:integer("service_radius_km").notNull().default(30),
    id: text("id").primaryKey().references(() => users.id), category: text("category").notNull(), bio: text("bio").notNull(),
    priceFrom: real("price_from").notNull(), lat: real("lat").notNull(), lng: real("lng").notNull(), area: text("area").notNull(),
    available: integer("available").notNull().default(1), hidden: integer("hidden").notNull().default(0),
}, t => [index("profile_search").on(t.hidden, t.category, t.lat, t.lng), index("profile_map").on(t.hidden,t.lat,t.lng), check("profile_price", sql`${t.priceFrom} >= 0`)]);
export const neighborhoodVisits = sqliteTable("neighborhood_visits", {
    clientId: text("client_id"), requestHash: text("request_hash"),
    id: text("id").primaryKey(), proId: text("pro_id").notNull().references(() => users.id), category: text("category").notNull(), area: text("area").notNull(),
    startsAt: text("starts_at").notNull(), endsAt: text("ends_at").notNull(), capacity: integer("capacity").notNull(), individualPrice: real("individual_price").notNull(), sharedPrice: real("shared_price").notNull(),
    lat: real("lat").notNull(), lng: real("lng").notNull(), status: text("status").notNull().default("open"), createdAt: text("created_at").notNull(),
}, t => [index("visits_upcoming").on(t.status,t.startsAt),index("visits_pro").on(t.proId,t.startsAt),uniqueIndex("visit_retry").on(t.proId,t.clientId)]);
export const tasks = sqliteTable("tasks", {
    revision:integer("revision").notNull().default(0),
    clientId:text("client_id"),requestHash:text("request_hash"),reservationExpiresAt:text("reservation_expires_at"),replacementTaskId:text("replacement_task_id"),replacesTaskId:text("replaces_task_id"),replacementReason:text("replacement_reason"),preferredTime:text("preferred_time"),
    visitId: text("visit_id").references(() => neighborhoodVisits.id), acceptedQuoteId: text("accepted_quote_id"),
    id: text("id").primaryKey(), customerId: text("customer_id").notNull().references(() => users.id), proId: text("pro_id").references(() => users.id), invitedProId: text("invited_pro_id").references(() => users.id),
    title: text("title").notNull(), description: text("description").notNull(), category: text("category").notNull(),
    lat: real("lat").notNull(), lng: real("lng").notNull(), area: text("area").notNull(), budget: real("budget"),
    status: text("status").notNull().default("open"), createdAt: text("created_at").notNull(), hidden: integer("hidden").notNull().default(0), disputeReason: text("dispute_reason"), completedAt: text("completed_at"), shareLocation: integer("share_location").notNull().default(0),
}, t => [index("task_search").on(t.hidden, t.status, t.category), index("task_customer").on(t.customerId),index("task_feed_page").on(t.hidden,t.createdAt,t.id),index("task_customer_page").on(t.customerId,t.createdAt,t.id), index("task_pro").on(t.proId),index("task_pro_completed").on(t.proId,t.status,t.hidden), index("task_invited_pro").on(t.invitedProId, t.status),index("task_visit").on(t.visitId,t.status),uniqueIndex("task_retry").on(t.customerId,t.clientId),uniqueIndex("task_replacement").on(t.replacesTaskId)]);
export const bids = sqliteTable("bids", {
    revision:integer("revision").notNull().default(0),withdrawnAt:text("withdrawn_at"),
    id: text("id").primaryKey(), taskId: text("task_id").notNull().references(() => tasks.id), proId: text("pro_id").notNull().references(() => users.id),
    price: real("price"), message: text("message").notNull(), createdAt: text("created_at").notNull(), createdDay: text("created_day").notNull(),
}, t => [uniqueIndex("one_bid_per_pro_task").on(t.taskId, t.proId), index("daily_bid_count").on(t.proId, t.createdDay)]);
export const reviews = sqliteTable("reviews", {
    id: text("id").primaryKey(), taskId: text("task_id").notNull().references(() => tasks.id), authorId: text("author_id").notNull().references(() => users.id),
    proId: text("pro_id").notNull().references(() => users.id), rating: integer("rating").notNull(), comment: text("comment").notNull(), createdAt: text("created_at").notNull(), hidden: integer("hidden").notNull().default(0),
}, t => [uniqueIndex("one_review_per_task").on(t.taskId), index("review_pro").on(t.proId),index("review_page").on(t.proId,t.hidden,t.createdAt,t.id), check("review_rating", sql`${t.rating} BETWEEN 1 AND 5`), check("review_not_self", sql`${t.authorId} <> ${t.proId}`)]);
export const messages = sqliteTable("messages", {
    kind:text("kind").notNull().default("text"),quoteId:text("quote_id"),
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
    clientId:text("client_id"),requestHash:text("request_hash"),
    id:text("id").primaryKey(),taskId:text("task_id").notNull().references(()=>tasks.id),proId:text("pro_id").notNull().references(()=>users.id),uploaderId:text("uploader_id").notNull().references(()=>users.id),messageId:text("message_id").references(()=>messages.id),objectKey:text("object_key").notNull(),name:text("name").notNull(),mime:text("mime").notNull(),size:integer("size").notNull(),createdAt:text("created_at").notNull(),
},t=>[index("attachment_message").on(t.messageId),index("attachment_uploads").on(t.uploaderId,t.createdAt),uniqueIndex("attachment_retry").on(t.uploaderId,t.clientId)]);
export const chatQuotes = sqliteTable("chat_quotes", {
    clientId:text("client_id"),requestHash:text("request_hash"),
    id:text("id").primaryKey(),taskId:text("task_id").notNull().references(()=>tasks.id),proId:text("pro_id").notNull().references(()=>users.id),labor:integer("labor").notNull(),materials:integer("materials").notNull(),travel:integer("travel").notNull(),soloTravelFee:real("solo_travel_fee"),scope:text("scope").notNull(),appointmentAt:text("appointment_at").notNull(),createdAt:text("created_at").notNull(),
},t=>[index("quote_thread").on(t.taskId,t.proId,t.createdAt),uniqueIndex("quote_retry").on(t.proId,t.clientId)]);

export const quoteAcceptances = sqliteTable("quote_acceptances", {
    id:text("id").primaryKey(),customerId:text("customer_id").notNull().references(()=>users.id),clientId:text("client_id").notNull(),taskId:text("task_id").notNull().references(()=>tasks.id),quoteId:text("quote_id").notNull().references(()=>chatQuotes.id),expectedQuoteId:text("expected_quote_id"),createdAt:text("created_at").notNull(),
},t=>[uniqueIndex("acceptance_retry").on(t.customerId,t.clientId),index("acceptance_task").on(t.taskId,t.createdAt)]);
export const pushSubscriptions = sqliteTable("push_subscriptions", {
    deviceHash:text("device_hash"),
    lang:text("lang").notNull().default("en"),
    id:text("id").primaryKey(),userId:text("user_id").notNull().references(()=>users.id),endpoint:text("endpoint").notNull().unique(),p256dh:text("p256dh").notNull(),auth:text("auth").notNull(),createdAt:text("created_at").notNull(),lastUsedAt:text("last_used_at"),
},t=>[index("push_user").on(t.userId)]);
export const notificationOutbox = sqliteTable("notification_outbox", {
    id:text("id").primaryKey(),userId:text("user_id").notNull().references(()=>users.id),taskId:text("task_id").references(()=>tasks.id),kind:text("kind").notNull(),createdAt:text("created_at").notNull(),deliveredAt:text("delivered_at"),attempts:integer("attempts").notNull().default(0),nextAttemptAt:text("next_attempt_at"),readAt:text("read_at"),leaseUntil:text("lease_until"),
},t=>[index("notification_pending").on(t.deliveredAt,t.nextAttemptAt),index("notification_user").on(t.userId,t.createdAt)]);
export const taskPhotos = sqliteTable("task_photos", {
    deletionState:text("deletion_state").notNull().default("active"),
    id:text("id").primaryKey(),taskId:text("task_id").notNull().references(()=>tasks.id),uploaderId:text("uploader_id").notNull().references(()=>users.id),objectKey:text("object_key").notNull(),name:text("name").notNull(),mime:text("mime").notNull(),size:integer("size").notNull(),createdAt:text("created_at").notNull(),clientId:text("client_id"),requestHash:text("request_hash"),
},t=>[uniqueIndex("task_photo_retry").on(t.uploaderId,t.clientId),index("task_photo_task").on(t.taskId)]);

export const userDrafts=sqliteTable("user_drafts",{
    id:text("id").primaryKey(),userId:text("user_id").notNull().references(()=>users.id),deviceHash:text("device_hash").notNull(),context:text("context").notNull(),payload:text("payload").notNull(),revision:integer("revision").notNull(),updatedAt:text("updated_at").notNull(),
},t=>[index("draft_owner_device").on(t.userId,t.deviceHash),index("draft_expiry").on(t.updatedAt)]);

export const publicProfiles=sqliteTable("public_profiles",{
    publicationConsentId:text("publication_consent_id"),
    photoKey:text("photo_key"),photoUploadedAt:text("photo_uploaded_at"),
    proId:text("pro_id").primaryKey().references(()=>profiles.id),published:integer("published").notNull().default(0),
    name:text("name").notNull(),bio:text("bio").notNull(),city:text("city").notNull(),cityKey:text("city_key").notNull(),
    yearsExperience:integer("years_experience"),photoUrl:text("photo_url"),updatedAt:text("updated_at").notNull(),
},t=>[index("public_profile_city").on(t.published,t.cityKey)]);

export const consentReceipts=sqliteTable("consent_receipts",{
    id:text("id").primaryKey(),userId:text("user_id").notNull().references(()=>users.id),purpose:text("purpose").notNull(),version:text("version").notNull(),consentText:text("consent_text").notNull(),scope:text("scope").notNull(),createdAt:text("created_at").notNull(),expiresAt:text("expires_at").notNull(),revokedAt:text("revoked_at"),
},t=>[index("consent_owner").on(t.userId,t.purpose)]);
export const profileImports=sqliteTable("profile_imports",{
    id:text("id").primaryKey(),userId:text("user_id").notNull().references(()=>users.id),sourceUrl:text("source_url"),sourceKind:text("source_kind").notNull(),permissionRef:text("permission_ref").notNull(),payload:text("payload").notNull(),status:text("status").notNull().default("draft"),createdAt:text("created_at").notNull(),expiresAt:text("expires_at").notNull(),consentId:text("consent_id").notNull().references(()=>consentReceipts.id),
},t=>[index("import_owner").on(t.userId,t.createdAt)]);
export const privacyRequests=sqliteTable("privacy_requests",{
    id:text("id").primaryKey(),userId:text("user_id").notNull().references(()=>users.id),kind:text("kind").notNull(),status:text("status").notNull().default("pending"),createdAt:text("created_at").notNull(),resolvedAt:text("resolved_at"),
},t=>[index("privacy_request_owner").on(t.userId,t.createdAt)]);
export const emailSubscriptions=sqliteTable("email_subscriptions",{
    id:text("id").primaryKey(),email:text("email").notNull().unique(),status:text("status").notNull(),confirmationHash:text("confirmation_hash"),confirmationExpiresAt:text("confirmation_expires_at"),unsubscribeHash:text("unsubscribe_hash").notNull(),unsubscribeCiphertext:text("unsubscribe_ciphertext"),requestedAt:text("requested_at").notNull(),confirmedAt:text("confirmed_at"),unsubscribedAt:text("unsubscribed_at"),policyVersion:text("policy_version").notNull(),consentText:text("consent_text").notNull(),advertisingConsent:integer("advertising_consent").notNull(),processingConsent:integer("processing_consent").notNull(),
});
export const emailCampaigns=sqliteTable("email_campaigns",{
    id:text("id").primaryKey(),subject:text("subject").notNull(),body:text("body").notNull(),status:text("status").notNull().default("draft"),createdAt:text("created_at").notNull(),
});
export const emailOutbox=sqliteTable("email_outbox",{
    id:text("id").primaryKey(),subscriptionId:text("subscription_id").notNull().references(()=>emailSubscriptions.id),kind:text("kind").notNull(),campaignId:text("campaign_id").references(()=>emailCampaigns.id),subject:text("subject").notNull(),body:text("body").notNull(),createdAt:text("created_at").notNull(),sentAt:text("sent_at"),status:text("status").notNull().default("queued"),attempts:integer("attempts").notNull().default(0),leaseUntil:text("lease_until"),
},t=>[index("email_queue").on(t.status,t.createdAt),uniqueIndex("email_campaign_recipient").on(t.subscriptionId,t.campaignId)]);

export const emailConsentEvents=sqliteTable("email_consent_events",{
    id:text("id").primaryKey(),subscriptionId:text("subscription_id").notNull().references(()=>emailSubscriptions.id),kind:text("kind").notNull(),policyVersion:text("policy_version").notNull(),consentText:text("consent_text").notNull(),createdAt:text("created_at").notNull(),
},t=>[index("email_consent_history").on(t.subscriptionId,t.createdAt)]);

export const favorites=sqliteTable("favorites",{
    userId:text("user_id").notNull().references(()=>users.id),proId:text("pro_id").notNull().references(()=>profiles.id),createdAt:text("created_at").notNull(),
},t=>[uniqueIndex("favorite_owner_pro").on(t.userId,t.proId),index("favorite_page").on(t.userId,t.createdAt,t.proId)]);
export const accountDeletions=sqliteTable("account_deletions",{
    id:text("id").primaryKey(),userId:text("user_id").notNull().unique().references(()=>users.id),status:text("status").notNull().default("pending"),reason:text("reason"),requestedAt:text("requested_at").notNull(),updatedAt:text("updated_at").notNull(),completedAt:text("completed_at"),retentionNote:text("retention_note").notNull().default(""),
},t=>[index("deletion_pending").on(t.status,t.updatedAt)]);
export const accountDeletionObjects=sqliteTable("account_deletion_objects",{
    id:text("id").primaryKey(),key:text("key").notNull().unique(),requestId:text("request_id").notNull().references(()=>accountDeletions.id),status:text("status").notNull().default("queued"),attempts:integer("attempts").notNull().default(0),leaseUntil:text("lease_until"),lastError:text("last_error"),
},t=>[index("deletion_object_pending").on(t.requestId,t.status,t.leaseUntil)]);
export const deletedIdentities=sqliteTable("deleted_identities",{
    provider:text("provider").notNull(),subjectHash:text("subject_hash").notNull(),createdAt:text("created_at").notNull(),
},t=>[uniqueIndex("deleted_provider_subject").on(t.provider,t.subjectHash)]);
export const accountUploads=sqliteTable("account_uploads",{
 id:text("id").primaryKey(),userId:text("user_id").notNull().references(()=>users.id),objectKey:text("object_key").notNull(),status:text("status").notNull().default("writing"),startedAt:text("started_at").notNull(),
},t=>[index("account_upload_owner").on(t.userId,t.status)]);

export const portfolioPhotos=sqliteTable("portfolio_photos",{
 cleanupRevision:integer("cleanup_revision").notNull().default(0),
 id:text("id").primaryKey(),proId:text("pro_id").notNull().references(()=>users.id),clientId:text("client_id").notNull(),objectKey:text("object_key").notNull(),mime:text("mime").notNull(),size:integer("size").notNull(),status:text("status").notNull().default("uploading"),consentId:text("consent_id").references(()=>consentReceipts.id),createdAt:text("created_at").notNull(),
},t=>[uniqueIndex("portfolio_retry").on(t.proId,t.clientId),index("portfolio_owner").on(t.proId,t.status)]);

export const mobileAuthRequests=sqliteTable("mobile_auth_requests",{
 id:text("id").primaryKey(),provider:text("provider").notNull(),codeChallenge:text("code_challenge").notNull(),redirectUri:text("redirect_uri").notNull(),state:text("state").notNull(),userId:text("user_id").references(()=>users.id),codeHash:text("code_hash").unique(),codeExpiresAt:text("code_expires_at"),consumedAt:text("consumed_at"),createdAt:text("created_at").notNull(),expiresAt:text("expires_at").notNull(),
},t=>[index("mobile_request_expiry").on(t.expiresAt)]);
export const mobileSessions=sqliteTable("mobile_sessions",{
 id:text("id").primaryKey(),userId:text("user_id").notNull().references(()=>users.id),familyId:text("family_id").notNull(),accessHash:text("access_hash").notNull().unique(),refreshHash:text("refresh_hash").notNull().unique(),expiresAt:text("expires_at").notNull(),refreshExpiresAt:text("refresh_expires_at").notNull(),revokedAt:text("revoked_at"),createdAt:text("created_at").notNull(),
},t=>[index("mobile_session_user").on(t.userId),index("mobile_session_family").on(t.familyId),index("mobile_session_expiry").on(t.refreshExpiresAt)]);
