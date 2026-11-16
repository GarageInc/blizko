# API and storage

The Vinext route `app/api/[...path]/route.ts` passes the actual request to `handleApi` with the D1 binding. It does not use localStorage or seed production data. Shared response fields are in `lib/server/contracts.ts`. JSON errors are `{error:{code},requestId}`; the UI translates `code`. Responses use `Cache-Control: no-store`.

Anonymous illustrative profiles/reviews/work points are generated only in the client after a successful empty catalog response. They never appear in API responses, database rows, real ratings or neighborhood counts. `Profile.demonstration` is a client presentation flag, not a server-granted identity or entitlement. Example IDs cannot resolve to real profile details or invitation targets. The client does not request full details for these IDs or offer contact/invitation actions. Demo locations and review text remain visibly illustrative after sign-in. The confirmed-work filter excludes examples. A per-tab random seed keeps the generated presentation stable through reloads without storing personal data; blocked session storage does not block browsing.

Mutation bodies are JSON objects, including `{}` for actions without fields. Same-origin checks reject foreign Origin and cross-site Fetch Metadata. Session cookies are HttpOnly, SameSite=Lax, and Secure on HTTPS. Missing authentication gives 401; ownership failures 403; invalid state 409; daily limits 429. Inputs have type/length/range validation and request bodies are capped at 16 KiB.

## Routes

| Method and path | Body/query | Response |
| --- | --- | --- |
| GET `/api/me` | — | `{user,bidsToday,dailyBidLimit,resetsAt,isAdmin}` |
| GET `/api/auth/providers` | — | `{providers,demoAvailable,chatgptAvailable}` |
| POST `/api/auth/demo` | `{role:"customer"\|"pro"}`; development + loopback only | `{user}` and session cookie |
| POST `/api/auth/logout` | `{}` | `{ok:true}` and expired session cookie |
| GET `/api/profiles` | `profileId`, `category`, `q`, `available=true`, `verified=true`, `lat`, `lng`, `radiusKm`, `sort=distance\|rating` | `{profiles}`; anonymous guest projection, at most 200 after filters/ranking |
| GET `/api/profiles/:id` | authenticated | `{profile,reviews,works}`; guests receive 401 |
| GET `/api/profile` | authenticated owner | `{profile}`; own profile or null, including hidden profiles independently of search limits |
| GET `/api/profile/neighborhood` | authenticated owner; saved location/category | `{neighborhood:{nearbyPros,openTasks,radiusKm:30,category}\|null}` |
| PATCH `/api/profile` | `{name,category,bio,priceFrom,lat,lng,area,available}` | `{id,user}`; creates/updates own profile, role becomes pro |
| GET `/api/tasks` | `category`, `mine=true`, `nearby=true` | `{tasks}`; at most 100; default public open tasks plus permitted invitations; mine includes authored, assigned, invited and bid-on tasks |
| POST `/api/tasks` | `{clientId,title,description,category,lat,lng,area,budget?,invitedProId?,visitId?,preferredTime?}` | `{task}`, 201 |
| GET `/api/tasks/:id` | — | `{task,bids,messages,review,checkin}` |
| POST `/api/tasks/:id/bids` | `{message,price?}` | `{id,bidsToday,dailyBidLimit}`; 201 or 200 for existing bid |
| POST `/api/tasks/:id/select` | `{bidId}` | `{task}`; customer only |
| POST `/api/tasks/:id/complete` | `{}` | `{task}`; selected professional requests confirmation |
| POST `/api/tasks/:id/confirm` | `{shareApproximateLocation?:boolean}` | `{task}`; customer confirms, location sharing defaults false |
| POST `/api/tasks/:id/dispute` | `{reason}` | `{task}`; either participant |
| POST `/api/tasks/:id/cancel` | `{}` | `{task}`; customer can cancel open/assigned/completion_requested task |
| POST `/api/tasks/:id/review` | `{rating,comment}` | `{id}`, 201 |
| POST `/api/tasks/:id/messages` | `{body,clientId}` | `{message}`, 201; selected participants, shared chat state/retry checks |
| POST `/api/tasks/:id/checkin` | `{lat,lng,consent:true}` | `{checkin}`, 201; selected professional only |
| DELETE `/api/tasks/:id/checkin` | — | `{ok:true}`; professional withdraws checkin and its public visibility |
| PATCH `/api/tasks/:id/location-consent` | `{shareApproximateLocation:boolean}` | `{ok:true}`; customer changes consent on a completed task |
| POST `/api/reports` | `{targetType:"profile"\|"task"\|"review",targetId,reason}` | `{id}`, 201 |
| GET `/api/admin/users` | verified allowed Google session; `role=all\|customer\|pro`, `q`, `page` | `{users,total,page,pageSize:30}`; real accounts, including hidden profiles |
| GET `/api/admin/users/:id` | verified allowed Google session | `{user,profile}`; account metadata and full professional profile including hidden, or 404 |
| GET `/api/admin/disputes` | verified allowed Google session | `{disputes}`; task fields plus `disputeReason`, at most 100 |
| PATCH `/api/admin/disputes/:id` | `{resolution:"resume"\|"cancel"}` | `{id,status}`; `disputed → assigned` or `disputed → cancelled` |
| GET `/api/admin/reports` | verified allowed Google session | `{reports}` |
| PATCH `/api/admin/reports/:id` | `{resolution:"dismiss"\|"hide"}` | `{ok:true}` |

Category IDs: `plumbing`, `electrical`, `handyman`. The pilot intentionally supports these three. Amounts are plain numbers in the pilot's displayed currency; currency conversion is not performed. Negative/non-finite values are rejected. Rating is an integer 1–5.

## Guest discovery and geographic search

Guest discovery keeps opaque profile IDs, category, price, availability, aggregate rating/review/completion counts, promotion and rounded coordinates. It returns `anonymous:true`, blank `name`, `bio`, `area`, `userId` and `avatarUrl:null`; identity fields are excluded in the SQL projection, not merely hidden with CSS. Signed-in results have `anonymous:false`. The opaque public profile ID is for map selection and login continuation, not a name/contact field. Full profile details, individual reviews and work history require authentication. Public task detail returns no individual review to guests, preventing a secondary author-name leak.

Guest `q` uses a fixed RU/EN/DE service-alias vocabulary. It never searches personal names, biographies or free-form areas, so query success cannot reveal whether a private name/contact exists. Authenticated text search may also match those fields. Category, availability and `verified=true` (at least one customer-confirmed completed job) work in both modes.

`lat` and `lng` must be supplied together. `radiusKm` defaults to 30 and accepts 1–100. SQL applies geographic bounds, exact spherical radius and requested distance/rating order before `LIMIT 200`; antimeridian wrapping and polar bounds are supported. Returned distance is rounded to 0.1 km. Search uses the [SQLite math functions supported by D1](https://developers.cloudflare.com/d1/sql-api/sql-statements/). A `profileId` filter addresses one opaque profile directly; it has no implicit geographic bound when coordinates are omitted, so shared profile links work outside the first catalog page. Only an explicit latitude/longitude pair adds a radius constraint.

`GET /api/profile` is the authoritative source for editing one's own profile. It is independent of public filters/limits and returns the owner's hidden profile with `hidden:true`; edits still cannot unhide moderation. A signed-in user without a professional profile receives `{profile:null}`.

## Invitations

A task may specify `invitedProId`, identifying a visible professional other than its customer. The returned task includes `invitedProId` (null for a public task). Invitee validity is checked inside task creation as well as at validation, so concurrent moderation cannot create an invitation to a newly hidden profile. Invalid self-invitations return `INVALID_INVITATION`; missing/hidden targets return `INVITATION_UNAVAILABLE`.

Invitations are private to the customer and invited professional in all normal task views. Guests and unrelated signed-in users receive 404 for their detail/action URLs and cannot discover them through either feed or reports. The invitee sees the invitation in the open feed and in `mine=true`. Only the invitee can bid, and selection also verifies that the chosen bid belongs to that invitee. These conditions are rechecked by the write statements. Invitations use the normal assignment, completion, customer-confirmation, review and daily-quota rules; no automatic assignment or completion is introduced.

Individual invitation-linked reviews/work points are visible in a professional's profile only to invitation participants, even when approximate-location sharing was allowed. Aggregate ratings/counts may include these jobs without revealing task titles or participant identities. Authorized operators retain the existing explicit admin reports/disputes access; public task endpoints do not grant admin bypasses.

## State, atomicity and privacy

`open → assigned → completion_requested → completed`; `open → cancelled`; assigned/completion_requested can become `disputed`. Selection and state transitions use conditional SQL updates. Two selection requests cannot both assign different professionals. Allowlisted operators can resolve a disputed task by resuming the assignment or cancelling it. A conditional UPDATE permits only one resolution, and the dispute reason is cleared after resolution. An operator cannot mark work completed: a resumed task must still go through the professional’s completion request and the customer’s confirmation. Successful resolution logs only request ID, actor ID, task ID and resolution, never the dispute text. There is no automatic payout or arbitration; an operator must discuss the issue with participants before choosing a resolution.

Ten new bids per UTC day are free. A single conditional INSERT checks the day count and inserts the bid; requests cannot interleave a separate check and increment. One bid per professional/task is enforced by a unique index. Repeated submission returns the existing ID without consuming quota or changing text. Bids cannot be deleted to reclaim quota. Expiring server-managed entitlements may increase the limit or mark promotion; no public endpoint issues entitlements and no payment is simulated.

A review INSERT selects from the completed task owned by the author and its assigned professional. Database constraints prohibit self-reviews and a second review for the task. Public ratings count visible reviews only; promotion never changes organic order.

Only the customer sees every bid; each professional sees their own bid. Messages and private checkins are returned only to the customer and selected professional. Conversations return the newest 300 messages in chronological order; older-message pagination is not yet exposed. All stored locations are rounded to 0.01 degree. Exact addresses and raw GPS coordinates are not collected or persisted. A checkin requires explicit professional consent. Public works additionally require customer location-sharing consent on confirmation; default is private. Public work `taskTitle` is the category ID, not customer free text. A public work has `hasCheckin:true` and `customerConfirmed:true`; neither means independent verification or live location. No actual checkin/photo proof is fabricated.

Task creation and reports are capped at 20/user/UTC day. Messaging is capped at 60/user/minute. Profile moderation persists across profile edits. Every admin endpoint requires the current session's verified Google email to match `ADMIN_GOOGLE_EMAIL`, with matching verified provider-account evidence. `ADMIN_USER_IDS` is ignored. Directory projections include basic identity, creation date, provider names, verified Google email and profile existence/visibility; never OAuth subjects or session secrets. Search escapes SQL wildcards and is parameterized. Admin detail is explicitly allowed to include hidden professional profiles, independently of public discovery limits.

## Professional work area

`GET /api/profile/neighborhood` uses the authenticated owner's saved location and category. No profile returns `neighborhood:null`; guests receive 401. The exact spherical 30 km circle counts visible colleagues of the same category, excluding the owner, independently of the 200-profile catalog cap. Availability is not required. Open demand includes visible open tasks of that category, excludes the professional's own requests, and includes invitations only when addressed to that professional. No private names or task titles are returned. Counts describe inventory, not activity or a promise of orders.

`GET /api/tasks?nearby=true` requires authentication and filters to the same circle before the 100-task feed cap. Category, status, invitation and ownership rules still apply. Without a saved work point, the list is empty. The professional's feed enables this filter by default after their own profile loads; it can be switched off. My tasks remain visible regardless of distance. Browsing another map area never changes the professional's saved work point.

## Schema and migrations

`db/schema.ts` is the Drizzle schema. Run `npm run db:generate` after schema changes and review `drizzle/*.sql`. Generated migrations contain schema only, no invented users/jobs/reviews. Sites packaging copies the migration directory for hosting. Apply each migration exactly once using the deployment's migration mechanism.

For a fresh local database after a build, the generated Wrangler config can be used:

```sh
npx wrangler d1 execute DB --local --config dist/server/wrangler.json --file drizzle/0000_mute_hercules.sql
npx wrangler d1 execute DB --local --config dist/server/wrangler.json --file drizzle/0001_tidy_rattler.sql
npx wrangler d1 execute DB --local --config dist/server/wrangler.json --file drizzle/0002_slow_alex_wilder.sql
npx wrangler d1 execute DB --local --config dist/server/wrangler.json --file drizzle/0003_worthless_maggott.sql
npx wrangler d1 execute DB --local --config dist/server/wrangler.json --file drizzle/0004_glamorous_xorn.sql
```

These commands are first-time setup, not rerunnable migration tracking. Use the same local state directory as the development server; the default is `.wrangler/state`. Production database identity and migration application belong to the hosting control plane. Never use `--remote` against an unverified database.

## Validation

`npm test` runs the production SQL against SQLite with the generated migrations. It checks anonymous field/search privacy, geographic filtering/ranking before limits, exact-ID and own-profile reads, invitation visibility/write races, task/review ownership, session gating, cross-origin requests, quota under simultaneous requests, private messages, consent/rounding, moderation, and browser-bound one-use OAuth state with a mocked provider exchange. It does not claim a live OAuth provider test or a production deployment test. `npm run typecheck` and `npm run build` check the full app.

Optional actual Worker/D1 integration smoke: with an already-running, migrated local development server, run `node tests/server-http.mjs http://localhost:5173` (replace the local port). It exercises guest teaser privacy/geographic search, authenticated full-profile access, own-profile reads, private invitation feeds, cookie sessions, profile/task/bid creation, assignment, ownership, private messaging, checkin consent, completion, review uniqueness, public work visibility, consent withdrawal and logout through HTTP. It intentionally creates one clearly labelled local QA task/review and, if absent, a local QA professional profile; it refuses remote hosts. This smoke passed against the running local Worker during implementation.

## Private conversations, files and agreed quotes

`GET /api/chats` returns up to 100 recent actual bid/assignment threads and unread counts. Each thread is identified by `taskId/proId`, scoped to the customer and that bidder. An open bid permits discussion before selection; competing threads become read-only after selection. Cancelled tasks are read-only. The selected conversation remains available after completion for receipts. Hidden tasks are inaccessible. The legacy task detail includes only messages from its selected thread.

`GET /api/chats/:taskId/:proId?before=messageId` returns `{task,peer,canWrite,canQuote,canAccept,messages,hasMore,quotes,acceptedQuoteId}`. Messages are returned in chronological pages of 100; `before` must belong to this exact thread. Quotes are the latest 50 plus the currently accepted quote. `POST .../read {messageId}` advances the reader's `(timestamp,id)` cursor without marking newer messages as seen. Inbox polling is visible/online only; Web Push is available by explicit opt-in; polling is not an online-presence claim.

`POST .../messages {body,attachmentIds,clientId}` accepts up to 4000 characters and four private files; at least text or a file is required. A stable per-send client UUID makes uncertain network retries idempotent. The same UUID cannot be reused in another conversation. File ownership/claim and message insertion are one D1 batch; uploads cannot be claimed twice or by another sender/thread. Messages are limited to 60 per sender per minute.

`POST .../attachments` takes a binary body, declared MIME in `Content-Type`, and URI-encoded `X-File-Name`. JPEG, PNG, WebP and PDF signatures are checked; SVG/HTML are rejected. Limit 8 MiB/file, 40 uploads/hour and 80 MiB/day per account. `GET /api/attachments/:id` checks thread membership each time and serves `private, no-store`, `nosniff` and restrictive CSP. Unsent uploads are accessible only to their uploader, expire for message attachment after 24 hours, and up to ten abandoned objects are removed on that uploader's subsequent upload. The hourly authenticated maintenance job also removes up to 100 abandoned uploads globally, even if their uploader never returns. Cleanup is bounded and depends on the maintenance runner succeeding. Account deletion/export is future work. Files live in the private `BUCKET` R2 binding; object keys and public bucket URLs are never returned. Photos preserve their original metadata; users should avoid including unnecessary sensitive information. Limits bound per-account use; they do not guarantee unlimited free hosting.

`POST .../quotes {clientId,labor,materials,travel,scope,appointmentAt}` creates an immutable quote from that thread's pro. Ruble amounts are nonnegative integers; appointment requires a timezone and must be future, within 90 days. On a shared visit the time must fall in its published window and travel cannot exceed its published individual travel price. `POST .../quotes/:quoteId/accept {clientId,expectedQuoteId}` is customer-only: it selects that actual bidder on an open task or explicitly accepts a revised quote for the already selected pro. Other proposals never alter the current agreement. No money is charged, collected or automatically repriced.

## Shared neighborhood visits

`GET /api/visits` accepts `category`, `lat/lng/radiusKm`, `visitId` for a shared link, and authenticated `mine=true`. Guests see anonymous pro IDs, dates, approximate points, fees, and actual occupancy; personal freeform fields are withheld. `POST /api/visits {clientId,startsAt,endsAt,capacity,individualPrice,sharedPrice}` publishes from the owner's visible saved professional profile. Capacity is 2–6, start at least 15 minutes away and within 90 days, window no longer than 12 hours. At most ten upcoming active windows per pro. `PATCH /api/visits/:id {status:"cancelled"}` stops new requests and preserves existing private tasks.

`POST /api/tasks` also accepts `visitId` with `invitedProId`. An atomic INSERT checks matching pro/category, future open window, visible profile, approximate 30 km radius, capacity and one noncancelled request per customer/window. Hidden tasks continue occupying their reservation until cancelled. Each customer retains a separate private task, conversation, agreement and review. A request reserves a place; it is not a confirmed job. Published shared travel price is an offer for at least two confirmed households, not an automatic discount. Actual accepted travel price is fixed by each customer's quote and never increased automatically if a neighbor cancels.


## Pilot reliability update

Creation of tasks, shared visits and quotes requires a stable caller `clientId`. The same key with identical validated parameters returns the original resource; a different intent returns `IDEMPOTENCY_CONFLICT` (409). Quote acceptance requires `expectedQuoteId` (null for an initial agreement), compares the current agreement atomically and records immutable `quote_acceptances`. A delayed retry of an already completed acceptance returns success without reverting later agreements. A new stale acceptance returns `QUOTE_CHANGED` (409). Quote creation, acceptance and cancellation produce typed message events, update inbox activity/unread and enqueue recipient notifications in the same D1 batch. Clients retain the operation key and immutable payload on network/5xx uncertainty; validation/state conflicts allow editing with a new key.

`POST /api/tasks/:id/cancel {}` permits the owning customer to cancel open, assigned or completion-requested work; completed work remains protected. `POST .../decline {}` permits the invited pro to reject an open invitation. `POST .../replace {clientId,reason}` cancels an eligible original and creates one new public task, linked by `replacementTaskId/replacesTaskId`, preserving the old conversation and agreement. This intentionally does not copy private photographs into the new public request. Open shared-visit reservations expire after 24 hours or at visit start, whichever comes first; expired reservations do not occupy capacity even before cleanup. Hiding an open reserved task releases it through explicit cancellation.

Profile PATCH accepts optional `serviceRadiusKm` (integer 1–100, defaults/preserves 30). Nearby task discovery and neighbourhood counters use the saved service radius. `availabilityUpdatedAt` is set by profile save; the accepting-tasks flag expires after seven days. It remains a self-reported status, not proof of current presence or identity.

`GET /api/tasks/:id/photos` returns `{photos,canUpload}`; authenticated customer/selected pro can read, and matching visible pros can read open public tasks before bidding. Invitation photos stay scoped to its customer/invitee. `POST` takes JPEG/PNG/WebP binary, URI-encoded `X-File-Name` and stable `X-Client-Id`; maximum six photos/task, 8 MiB/file and 80 MiB/day of retained task-photo uploads per account. `GET /api/task-photos/:id` repeats authorization and serves no-store/nosniff; owner can DELETE while open. Client task-photo uploads accept camera inputs up to 25 MiB, decode supported HEIC/HEIF locally, and re-encode to JPEG at up to 1600 pixels (40 MP decoded input limit, 8 MiB output) to remove camera metadata. If native HEIC decoding is unavailable, the UI asks for JPEG export. Raw API callers remain responsible for the metadata they submit. Chat attachments support `X-Client-Id` retry identity and content/intent checks; the current UI always supplies it.

`GET /api/notifications` returns the current user's events/unread plus push configuration and subscription count. `POST /notifications/read {ids:[...]}` or `{taskId}` marks only that user's records. POST `/notifications/subscriptions` stores a browser PushSubscription plus `lang`; DELETE removes this user's matching endpoint. Only explicit supported HTTPS push-service hosts are accepted, preventing a user-controlled fetch proxy. Opt-in is through a user gesture. Payloads use RFC 8291/8292 via pinned WebCrypto Web Push, contain only a generic update and same-origin task link, and never contain message text, addresses, quotes or receipts. Worker `waitUntil` attempts two queued events after successful writes; bounded retries use persistent leases/backoff. Expired endpoints are removed. The hourly maintenance runner retries delivery. Delivery remains at-least-once; notification tags deduplicate repeated displays. Revoked permissions and OS/browser restrictions can prevent delivery.

POST `/api/maintenance` requires the separate Bearer `MAINTENANCE_TOKEN`. It bulk-removes expired unclaimed chat uploads, cancels expired open reservations, removes read notification metadata older than 90 days and attempts bounded delivery. `.github/workflows/maintenance.yml` runs hourly/manual with the matching repository secret. It uses included GitHub Actions minutes (approximately 720 one-minute jobs/month if every scheduled run starts), has a one-minute job limit and no LLM or paid notification vendor. Availability depends on GitHub schedules, account quotas and platform limits; inspect workflow failures. User content is never printed by the job.

GET `/api/locations?q=city&lang=ru|en|de` searches city names through the fixed Photon/OpenStreetMap upstream, limits results to five, rounds points and caches 200 recent city queries in process for one hour. The form submits explicitly, not on each keystroke. No exact address should be entered. The public upstream has no availability guarantee; map selection/manual coordinates remain available.

Google-owner-only `GET /api/admin/pilot` reports actual professionals, requests, agreements, completions, waiting tasks and average first-reply minutes. Illustrative profiles are never counted.


## Private device drafts and logout

Authenticated `GET /api/drafts/:context` restores `{draft,revision,updatedAt}`. `POST` accepts `{draft:object|null,expectedRevision}` and returns the next revision. Contexts are `chat:<taskId>:<proId>`, `task:new`, `profile:own` and `task:<taskId>`; the current UI autosaves chat text, quote fields, prepared send identities and already uploaded attachment metadata. An HttpOnly device cookie scopes drafts to one user and browser device. No private text is stored in localStorage or the service-worker cache. Limits: 12,000 JSON characters per draft, 100 contexts per device, cleanup after seven days by maintenance. Null drafts retain a revision tombstone; stale writes return `DRAFT_CHANGED` (409). API responses are no-store/noindex. Draft data is user-authored; a context is not authorization to read the corresponding task or thread.

Chat saves are debounced, flushed best-effort when the page is hidden and restored before composition. Network failure is visible; a revision conflict stops overwriting another tab. Last unsaved keystrokes and unuploaded photo bytes cannot be guaranteed after OS termination. A task-photo queue survives ordinary card closure within the app session, retaining prepared bytes and client upload IDs for retry. Logout/account switch clears that queue.

`POST /api/auth/logout` atomically revokes the current session, current-device push subscriptions and current-device drafts. Legacy unbound subscriptions are revoked as well; without a valid device cookie all account subscriptions are revoked conservatively. Browser push unsubscription is best effort after server logout. Other devices with bound subscriptions remain signed in. Sites sign-out still completes through its dedicated sign-out route.

## Opt-in public discovery

`GET /api/profile/publication` returns the owner's separate public fields and publication state. `PATCH` accepts `{published:boolean,name,bio,city,yearsExperience:number|null,photoUrl:string|null}`. A minimal `{published:false}` withdraws immediately without requiring other valid fields. All existing profiles start unpublished; updating the ordinary profile never opts anyone in. Name, description and city are independently chosen public fields; the public projection never selects the private profile biography, area, coordinates, OAuth avatar, email or review author. Prices, category, availability and aggregate ratings/completion counts are queried live from the underlying records. Private review comments remain private; no review text is copied to public pages.

`POST /api/profile/publication/photo` accepts a binary JPEG/PNG/WebP (8 MiB maximum, signature checked) with URI-encoded `X-File-Name`. The browser uses the existing local pixel conversion to remove source metadata. As with task photos, raw API callers are responsible for their metadata. One replacement per minute is claimed atomically in D1; R2 objects are private, and the previous object is removed after replacement. The returned `/media/masters/:id/photo` path only serves while the corresponding profile is published and not hidden. Withdrawing a profile immediately disables this image endpoint. A partially failed photo/form save remains unpublished and is retryable. Search engines may retain previously crawled content after withdrawal.

Public `/masters`, `/masters/:id`, and `/masters/services/:category/:city` are server rendered with no-store. Empty city/category combinations and withdrawn or moderated profiles return 404. The root empty catalog is noindex. City keys are NFKC-normalized, whitespace-collapsed and lowercased in Russian; no exact address is required. Pagination is 24 per page with stable secondary ordering and individual canonical URLs. These pages use only application-submitted, opted-in profiles; client-generated examples are not inserted into D1 or exported.

`/feeds/yandex/{plumbing|electrical|handyman}.yml` regenerates from D1 on each request. A profile is included only if published, visible, accepting orders within the seven-day availability window, has a positive starting price, a photo and an explicitly supplied experience value (zero is valid). A feed contains up to 1000 eligible offers; exceeding capacity returns 503 instead of silently truncating. The three category partitions and city-set hashes are stable. No credential is needed to read a feed. Feed conversion defaults to zero (unknown), and identity verification is false; a completed task is not identity verification. Feed display names include the profile number to avoid ambiguous duplicate names. XML is escaped and control characters are removed.

`/sitemap.xml` is a live sitemap index. `/sitemaps/pages.xml` contains the useful static pages and nonempty public city collections; `/sitemaps/masters/:cursor.xml` exposes live public profiles in keyset shards of 1000 URLs. No synthetic lastmod is supplied. Sitemap and feed responses are no-store/noindex; they remain crawlable. Their payloads, public pages and image authorization change from current database state without a redeploy or a scheduled export. Crawlers decide when to fetch and update their own results.
